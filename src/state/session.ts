import { create } from 'zustand'
import { NAME } from '../brand'
import {
  FORMATS,
  getFormat,
  getLook,
  outputPath,
  outputSize,
  plannedSpecs,
  renamed,
  variantKey,
  type FormatId,
  type Goal,
  type LookId,
  type VariantSpec,
} from '../engine/formats'
import type { IngestResult } from '../engine/ingest'
import type { SourceType } from '../engine/sniff'
import { CodecPool, type EncodeResult, type JobSource } from '../engine/pool'
import { canSaveToDirectory, downloadBlob, downloadZip, pickDirectory, saveToDirectory, type ExportEntry } from '../engine/export'
import { picturePage } from '../engine/picture'
import { planExport, snippetFor } from './export-plan'
import { autoPick, formatVariant, goalKey, tunedVariant } from './pick'
import {
  clearSaved,
  deleteImage,
  deleteVariants,
  loadSaved,
  saveImage,
  saveMeta,
  saveVariant,
  type SavedImage,
  type SavedMeta,
  type SavedProbe,
  type SavedSession,
  type SavedVariant,
} from './persist'
import { PRESETS, type PresetId } from './presets'
import { resizeSetting, useSettings, type SettingsState } from './settings'
import { filesOf, rungQualities, type Ladder } from './ladder'
import { ORIGINAL, type ImageEntry, type Variant, type View } from './types'

interface SessionState {
  images: Record<string, ImageEntry>
  order: string[]
  selectedId: string | null
  view: View
  /** Images ticked in the grid: what is chosen there goes for these alone. */
  ticked: string[]
  notice: { id: number; text: string; undo?: () => void } | null
  busy: { encoding: number; queued: number }
  /** The running export and how many of the files it still had to encode are done; null when idle. */
  exporting: { done: number; total: number } | null
  /** Extra files of the photo on screen; null while none is open. */
  ladder: Ladder | null
  /** False until the saved session (if any) has been read back, so the empty state never flashes. */
  restored: boolean
}

export const useSession = create<SessionState>()(() => ({
  images: {},
  order: [],
  selectedId: null,
  view: 'stage',
  ticked: [],
  notice: null,
  busy: { encoding: 0, queued: 0 },
  exporting: null,
  ladder: null,
  restored: false,
}))

/* Job priorities: higher runs first. The selected image jumps ahead of the batch, the current look ahead of the others. */
const PRIORITY = { diff: 90, tuned: 60, export: 40, probe: 30, selectedBoost: 20, ladder: 15, current: 10, other: 5 } as const

const pool = new CodecPool()
pool.onActivity = (encoding, queued) => useSession.setState({ busy: { encoding, queued } })

/** Live encode jobs by `${imageId}|${variantKey}`, and live probes by image id. */
const jobs = new Map<string, AbortController>()
const probes = new Map<string, AbortController>()
/** Heat maps by the encoded file they describe; revoked with its variant. */
const diffs = new Map<Blob, Promise<string | null>>()
let nextNoticeId = 1

function patchImage(id: string, update: (image: ImageEntry) => ImageEntry) {
  useSession.setState((s) => {
    const image = s.images[id]
    return image ? { images: { ...s.images, [id]: update(image) } } : {}
  })
}

function patchVariant(id: string, key: string, update: Partial<Variant>) {
  patchImage(id, (image) => {
    const variant = image.variants[key]
    return variant ? { ...image, variants: { ...image.variants, [key]: { ...variant, ...update } } } : image
  })
}

function revokeVariant(v: Variant) {
  if (v.viewUrl) URL.revokeObjectURL(v.viewUrl)
  if (!v.blob) return
  diffs.get(v.blob)?.then((url) => url && URL.revokeObjectURL(url))
  diffs.delete(v.blob)
}

export function notify(text: string, undo?: () => void) {
  useSession.setState({ notice: { id: nextNoticeId++, text, undo } })
}

let storageWarned = false

/** The previous version still holds the saved session in another tab; it is safe, but out of reach until that closes. */
const isBlocked = (error: unknown) => error instanceof DOMException && error.name === 'BlockedError'

/** Saving is best effort: the session keeps working in memory, and the user hears once if it can't be kept. */
function persist(task: Promise<void>) {
  task.catch((error: unknown) => {
    console.warn(`${NAME}: saving the session failed`, error)
    if (storageWarned) return
    storageWarned = true
    const full = error instanceof DOMException && error.name === 'QuotaExceededError'
    notify(
      isBlocked(error)
        ? (error as DOMException).message
        : full
          ? 'Browser storage is full: some images or results will not survive a reload'
          : 'This browser cannot keep your images across reloads',
    )
  })
}

function savedImage(image: ImageEntry, probe: SavedProbe | null): SavedImage {
  return {
    id: image.id,
    name: image.name,
    relativePath: image.relativePath,
    folder: image.folder,
    file: image.file,
    sourceType: image.sourceType,
    status: image.status,
    error: image.error,
    probe,
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return 'Unknown error'
}

/** Asked each time a worker is free, so selecting an image or changing the look reorders what is still queued. */
function priorityOf(imageId: string, goal: Goal): number {
  const other = goal.kind === 'look' && goal.look !== useSettings.getState().look
  const base = goal.kind === 'quality' ? PRIORITY.tuned : other ? PRIORITY.other : PRIORITY.current
  return base + (useSession.getState().selectedId === imageId ? PRIORITY.selectedBoost : 0)
}

function pixelsOf(image: ImageEntry): JobSource {
  return { imageId: image.id, source: image.file, resize: resizeSetting() }
}

/** Pixels an image takes up in a worker; null until it has been read. */
function areaOf(image: ImageEntry): number | null {
  const { width, height } = useSession.getState().images[image.id] ?? image
  return width === null ? null : width * height!
}

const measured = ({ blob, bytes, quality, score, met, ms, previewBlob }: EncodeResult) =>
  ({ status: 'done', quality, score, met, bytes, ms, blob, previewBlob, viewUrl: URL.createObjectURL(previewBlob ?? blob), error: null }) as const

function savedVariant(imageId: string, v: Variant): SavedVariant {
  const { key, spec, quality, score, met, bytes, ms, blob, previewBlob } = v
  return { id: `${imageId}|${key}`, imageId, key, spec, status: v.status === 'done' ? 'done' : 'queued', quality, score, met, bytes, ms, blob, previewBlob }
}

function runEncode(image: ImageEntry, variant: Variant) {
  const { key, spec } = variant
  const jobKey = `${image.id}|${key}`
  jobs.get(jobKey)?.abort()
  const job = new AbortController()
  jobs.set(jobKey, job)
  // Stored as queued right away so a reload mid-encode re-runs the user's tuning instead of losing it.
  if (spec.goal.kind === 'quality') persist(saveVariant(savedVariant(image.id, variant)))
  pool
    .encode(pixelsOf(image), spec, {
      priority: () => priorityOf(image.id, spec.goal),
      area: () => areaOf(image),
      signal: job.signal,
      onStart: () => patchVariant(image.id, key, { status: 'encoding' }),
    })
    .then((result) => {
      if (jobs.get(jobKey) !== job) return
      // The image or this result may have been removed while it encoded; never resurrect it in storage.
      if (!useSession.getState().images[image.id]?.variants[key]) return
      const done = { ...variant, ...measured(result) }
      patchVariant(image.id, key, done)
      persist(saveVariant(savedVariant(image.id, done)))
    })
    .catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') return
      if (jobs.get(jobKey) !== job) return
      patchVariant(image.id, key, { status: 'error', error: describeError(error) })
    })
    .finally(() => {
      if (jobs.get(jobKey) === job) jobs.delete(jobKey)
    })
}

function newVariant(spec: VariantSpec): Variant {
  return {
    key: variantKey(spec),
    spec,
    status: 'queued',
    quality: spec.goal.kind === 'quality' ? spec.goal.quality : null,
    score: null,
    met: false,
    bytes: null,
    ms: null,
    blob: null,
    previewBlob: null,
    viewUrl: null,
    error: null,
  }
}

/**
 * A pick at the goal of the moment means "this format": it follows the settings to the next goal. A file of another
 * look was chosen on the thread by hand and stays, unless a byte limit takes the looks away.
 */
function carriedPin({ pinned, variants }: ImageEntry, before: SettingsState): string | null {
  const now = useSettings.getState()
  const spec = pinned === null ? undefined : variants[pinned]?.spec
  if (spec?.goal.kind !== 'look' && spec?.goal.kind !== 'fit') return pinned
  if (now.maxBytes === null && spec.goal.kind === 'look' && pinned !== goalKey(spec.format, before)) return pinned
  return goalKey(spec.format, now)
}

/**
 * Brings an image in line with the settings: drops results nobody asks for any more, queues the missing ones, and
 * keeps the user's own qualities. When its output size changed, everything is measured again.
 */
function replan(id: string, before = useSettings.getState()) {
  const image = useSession.getState().images[id]
  if (!image || image.status === 'error') return
  const { enabled, maxBytes, maxEdge } = useSettings.getState()
  const size = image.sourceWidth === null ? null : outputSize(image.sourceWidth, image.sourceHeight!, resizeSetting())
  const resized = maxEdge !== before.maxEdge && (size === null || size.width !== image.width || size.height !== image.height)
  const tuned = enabled.flatMap((format) => tunedVariant(image, format)?.spec ?? [])
  const variants: Record<string, Variant> = {}
  for (const spec of [...plannedSpecs(enabled, maxBytes), ...tuned]) {
    const key = variantKey(spec)
    variants[key] = (!resized && image.variants[key]) || newVariant(spec)
  }
  dropResults(id, Object.values(image.variants).filter((v) => variants[v.key] !== v))
  const pin = carriedPin(image, before)
  const pinned = pin === ORIGINAL || (pin !== null && variants[pin]) ? pin : null
  patchImage(id, (img) => ({ ...img, ...(resized && { status: 'probing', ...size }), variants, pinned }))
  if (resized) {
    persist(saveImage(savedImage(useSession.getState().images[id], null)))
    startProbe(image)
  }
  for (const v of Object.values(variants)) if (v.status === 'queued' && !jobs.has(`${id}|${v.key}`)) runEncode(image, v)
}

/** Stops, frees and forgets results; the caller takes them out of the image. */
function dropResults(id: string, dropped: readonly Variant[]) {
  if (dropped.length === 0) return
  for (const v of dropped) {
    jobs.get(`${id}|${v.key}`)?.abort()
    jobs.delete(`${id}|${v.key}`)
    revokeVariant(v)
  }
  persist(deleteVariants(id, dropped.map((v) => v.key)))
}

/** Takes new settings and brings every image in line with them. */
function changeSettings(update: Partial<SettingsState>) {
  const before = useSettings.getState()
  useSettings.setState(update)
  const { exportContent, enabled } = useSettings.getState()
  // An export of a format that was just switched off would be empty.
  if (exportContent !== 'picks' && !enabled.includes(exportContent)) useSettings.setState({ exportContent: 'picks' })
  for (const id of useSession.getState().order) replan(id, before)
}

/** The visual target to pick at. Every look is already computed, so this only moves the picks. */
export function setLook(look: LookId) {
  changeSettings({ look })
}

export function setLimits(limits: Partial<Pick<SettingsState, 'maxBytes' | 'maxEdge'>>) {
  changeSettings(limits)
}

export function applyPreset(id: PresetId) {
  const { enabled, look, maxEdge, maxBytes, widths } = PRESETS.find((p) => p.id === id)!
  changeSettings({ enabled, look, maxEdge, maxBytes, widths })
}

/** Apply the enabled-format set: queue missing results, drop those of formats switched off. */
export function applyEnabledFormats(enabled: FormatId[]) {
  changeSettings({ enabled: FORMATS.map((f) => f.id).filter((id) => enabled.includes(id)) })
}

/** Sources every browser can show in an <img> straight away; the rest wait for the probe's decoded PNG. */
const NATIVE_DISPLAY: Partial<Record<SourceType, true>> = { jpeg: true, png: true, gif: true, webp: true, avif: true, bmp: true }

export async function addFiles({ files, skipped }: IngestResult) {
  // New images join the saved session once it is back: before that they would be replaced by it.
  await restoreSession()
  if (skipped.length > 0) {
    notify(`${skipped.length} ${skipped.length === 1 ? 'file' : 'files'} skipped: not a supported image`)
  }
  if (files.length === 0) {
    if (skipped.length === 0) notify('No images found')
    return
  }
  const entries: ImageEntry[] = files.map(({ file, relativePath, sourceType }) => {
    const slash = relativePath.lastIndexOf('/')
    return {
      // Unique across tabs: they share one saved session. (randomUUID is missing when a phone opens the dev server by IP.)
      id: crypto.getRandomValues(new Uint32Array(4)).join('-'),
      name: relativePath.slice(slash + 1),
      relativePath,
      folder: slash === -1 ? '' : relativePath.slice(0, slash),
      file,
      bytes: file.size,
      sourceType,
      status: 'probing',
      width: null,
      height: null,
      sourceWidth: null,
      sourceHeight: null,
      hasAlpha: false,
      originalUrl: NATIVE_DISPLAY[sourceType] ? URL.createObjectURL(file) : null,
      thumbUrl: null,
      patch: null,
      error: null,
      variants: {},
      pinned: null,
    }
  })
  useSession.setState((s) => ({
    images: { ...s.images, ...Object.fromEntries(entries.map((e) => [e.id, e])) },
    order: [...s.order, ...entries.map((e) => e.id)],
    selectedId: entries[0].id,
    view: entries.length > 1 ? 'grid' : 'stage',
  }))
  for (const entry of entries) {
    persist(saveImage(savedImage(entry, null)))
    startProbe(entry)
    replan(entry.id)
  }
}

/** Reads dimensions, alpha, thumbnail and the detail patch; an unreadable source becomes an error row. */
function startProbe(entry: ImageEntry) {
  probes.get(entry.id)?.abort()
  const job = new AbortController()
  probes.set(entry.id, job)
  pool
    .probe(pixelsOf(entry), { priority: () => PRIORITY.probe, signal: job.signal })
    .then((probe) => {
      if (probes.get(entry.id) !== job) return
      patchImage(entry.id, (image) => {
        // A thumbnail means the image was read before, at another size: what stands for the original changes with it.
        const keep = probe.displayBlob || image.thumbUrl ? null : image.originalUrl
        if (!keep && image.originalUrl) URL.revokeObjectURL(image.originalUrl)
        if (image.thumbUrl) URL.revokeObjectURL(image.thumbUrl)
        return {
          ...image,
          status: 'ready',
          width: probe.width,
          height: probe.height,
          sourceWidth: probe.sourceWidth,
          sourceHeight: probe.sourceHeight,
          hasAlpha: probe.hasAlpha,
          originalUrl: keep ?? URL.createObjectURL(probe.displayBlob ?? image.file),
          thumbUrl: URL.createObjectURL(probe.thumbBlob),
          patch: probe.patch,
        }
      })
      persist(saveImage(savedImage(useSession.getState().images[entry.id], probe)))
    })
    .catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') return
      if (probes.get(entry.id) !== job) return
      // An unreadable source has no results to wait for: drop its queued variants with the jobs.
      cancelJobs(entry.id)
      patchImage(entry.id, (image) => {
        for (const v of Object.values(image.variants)) revokeVariant(v)
        return { ...image, status: 'error', error: describeError(error), variants: {} }
      })
      persist(saveImage(savedImage(useSession.getState().images[entry.id], null)))
      persist(deleteVariants(entry.id))
    })
}

function cancelJobs(imageId: string) {
  probes.get(imageId)?.abort()
  probes.delete(imageId)
  for (const [jobKey, job] of jobs) {
    if (!jobKey.startsWith(`${imageId}|`)) continue
    job.abort()
    jobs.delete(jobKey)
  }
}

function releaseImage(image: ImageEntry) {
  cancelJobs(image.id)
  for (const url of [image.originalUrl, image.thumbUrl]) if (url) URL.revokeObjectURL(url)
  for (const v of Object.values(image.variants)) revokeVariant(v)
}

export function removeImage(id: string) {
  const { images, order, selectedId, ticked } = useSession.getState()
  const image = images[id]
  if (!image) return
  releaseImage(image)
  const index = order.indexOf(id)
  const nextOrder = order.filter((x) => x !== id)
  const rest = { ...images }
  delete rest[id]
  useSession.setState({
    images: rest,
    order: nextOrder,
    ticked: ticked.filter((x) => x !== id),
    selectedId: selectedId === id ? (nextOrder[Math.min(index, nextOrder.length - 1)] ?? null) : selectedId,
  })
  persist(deleteImage(id))
}

/** Empties the session and the saved copy of it. */
export function clearAll() {
  for (const image of Object.values(useSession.getState().images)) releaseImage(image)
  useSession.setState({ images: {}, order: [], selectedId: null, view: 'stage', ticked: [] })
  persist(clearSaved())
}

export function selectImage(id: string) {
  if (useSession.getState().images[id]) useSession.setState({ selectedId: id })
}

export function moveSelection(delta: number) {
  const { order, selectedId } = useSession.getState()
  if (order.length === 0) return
  const index = selectedId === null ? -1 : order.indexOf(selectedId)
  selectImage(order[Math.max(0, Math.min(order.length - 1, index + delta))])
}

/** Ticks exactly these images, kept in the order they are shown. */
export function tick(ids: readonly string[]) {
  useSession.setState((s) => ({ ticked: s.order.filter((id) => ids.includes(id)) }))
}

export function setView(view: View) {
  useSession.setState({ view })
}

/** Sign off a result (or the original) for export. */
export function pin(id: string, key: string) {
  patchImage(id, (image) => ({ ...image, pinned: key }))
}

/**
 * Re-encode one format of one image at the user's own quality and sign it off. When the current goal already
 * landed on that quality, that result is the same file and is picked instead.
 */
export function tune(id: string, format: FormatId, quality: number) {
  const image = useSession.getState().images[id]
  if (!image || image.status === 'error') return
  const spec: VariantSpec = { format, goal: { kind: 'quality', quality } }
  const variant = newVariant(spec)
  const solved = image.variants[goalKey(format, useSettings.getState())]
  if (solved?.status === 'done' && solved.quality === quality) {
    dropTuned(id, format)
    pin(id, solved.key)
    return
  }
  if (image.variants[variant.key]) {
    pin(id, variant.key)
    return
  }
  const { ladder } = useSession.getState()
  const rung = ladder?.imageId === id && ladder.format === format ? ladder.rungs.find((v) => v.key === variant.key) : undefined
  dropTuned(id, format)
  patchImage(id, (img) => ({ ...img, pinned: variant.key, variants: { ...img.variants, [variant.key]: rung ?? variant } }))
  if (!rung) return runEncode(image, variant)
  useSession.setState((s) => ({ ladder: s.ladder && { ...s.ladder, rungs: s.ladder.rungs.filter((v) => v !== rung) } }))
  persist(saveVariant(savedVariant(id, rung)))
}

function dropTuned(id: string, format: FormatId) {
  const tuned = tunedVariant(useSession.getState().images[id], format)
  if (!tuned) return
  const { ladder } = useSession.getState()
  if (tuned.status === 'done' && ladder?.imageId === id && ladder.format === format) {
    // Still a place on the open thread: only the choice is gone.
    useSession.setState({ ladder: { ...ladder, rungs: [...ladder.rungs, tuned] } })
    persist(deleteVariants(id, [tuned.key]))
  } else dropResults(id, [tuned])
  patchImage(id, (image) => {
    const variants = { ...image.variants }
    delete variants[tuned.key]
    return { ...image, variants }
  })
}

/** Forget a tuned result and sign off the format's result for the current goal instead. */
export function resetTune(id: string, format: FormatId) {
  if (!useSession.getState().images[id]) return
  dropTuned(id, format)
  patchImage(id, (img) => ({ ...img, pinned: formatVariant(img, format, useSettings.getState())?.key ?? null }))
}

/** Makes the extra files for the photo on screen, once its own results are in; returns what closes it again. */
export function openLadder(imageId: string, format: FormatId): () => void {
  const image = useSession.getState().images[imageId]
  const job = new AbortController()
  const own: Ladder = { imageId, format, rungs: [] }
  useSession.setState({ ladder: own })
  for (const quality of rungQualities(filesOf(image, format).filter((v) => v.spec.goal.kind !== 'quality'))) {
    const rung = newVariant({ format, goal: { kind: 'quality', quality } })
    if (image.variants[rung.key]) continue
    pool.encode(pixelsOf(image), rung.spec, { priority: () => PRIORITY.ladder, area: () => areaOf(image), signal: job.signal }).then(
      (result) => {
        const { ladder } = useSession.getState()
        // The user may have asked for this very quality meanwhile.
        if (job.signal.aborted || !ladder || useSession.getState().images[imageId]?.variants[rung.key]) return
        useSession.setState({ ladder: { ...ladder, rungs: [...ladder.rungs, { ...rung, ...measured(result) }] } })
      },
      (error: unknown) => {
        if (!job.signal.aborted) console.warn(`${NAME}: could not make an extra size`, error)
      },
    )
  }
  return () => {
    job.abort()
    for (const rung of useSession.getState().ladder?.rungs ?? []) revokeVariant(rung)
    useSession.setState({ ladder: null })
  }
}

/** Leaves the thread of one image on a file of it, by key; ORIGINAL when it was pulled all the way up. */
export function restOn(id: string, key: string) {
  const { images, ladder } = useSession.getState()
  if (key === ORIGINAL || images[id]?.variants[key]) return pin(id, key)
  const rung = ladder?.imageId === id ? ladder.rungs.find((v) => v.key === key) : undefined
  if (rung) tune(id, rung.spec.format, rung.quality!)
}

const countOf = (ids: readonly string[]) => `${ids.length} ${ids.length === 1 ? 'image' : 'images'}`

/** Runs a change of many picks at once; the returned function takes the picks, and the look, back. */
function undoable(ids: readonly string[], change: () => void): () => void {
  const { images } = useSession.getState()
  const { look } = useSettings.getState()
  const before = ids.map((id) => ({ id, pinned: images[id].pinned, spec: images[id].variants[images[id].pinned ?? '']?.spec }))
  change()
  return () => {
    if (useSettings.getState().look !== look) setLook(look)
    for (const { id, pinned, spec } of before) {
      // A format holds one quality set by hand, so the earlier one may have to be made again.
      if (spec?.goal.kind === 'quality') tune(id, spec.format, spec.goal.quality)
      else patchImage(id, (image) => ({ ...image, pinned }))
    }
  }
}

/**
 * The smallest file that reaches a look, for each of the images. For all of them that is the look of the session;
 * for some, their files are picked by hand.
 */
export function pickSmallest(ids: readonly string[] = useSession.getState().order, look: LookId = useSettings.getState().look) {
  const all = ids.length === useSession.getState().order.length
  const undo = undoable(ids, () => {
    if (all) setLook(look)
    const settings = useSettings.getState()
    for (const id of ids) patchImage(id, (image) => ({ ...image, pinned: settings.look === look ? null : autoPick(image, { ...settings, look }) }))
  })
  notify(`Smallest ${useSettings.getState().maxBytes === null ? `${getLook(look).label} file` : 'format'} for ${countOf(ids)}`, undo)
}

function specLabel({ format, goal }: VariantSpec): string {
  const { label } = getFormat(format)
  if (goal.kind === 'quality') return `${label} q${goal.quality}`
  return goal.kind === 'look' ? `${label} ${getLook(goal.look).label}` : label
}

/**
 * Sign off one format and goal for every readable image, or for some of them: a look, byte limit or lossless result each image has
 * anyway, or the user's own quality, encoded where it does not exist yet. A format that cannot keep transparency
 * skips images that have it, and images still being read (transparency not known yet); both hold their current pick.
 */
export function applyToAll(spec: VariantSpec, ids: readonly string[] = useSession.getState().order) {
  const { images, order } = useSession.getState()
  const def = getFormat(spec.format)
  const readable = ids.filter((id) => images[id].status !== 'error')
  const kept = readable.filter((id) => !def.supportsAlpha && images[id].hasAlpha)
  const unread = readable.filter((id) => !def.supportsAlpha && images[id].status === 'probing' && !images[id].hasAlpha)
  const applied = readable.filter((id) => !kept.includes(id) && !unread.includes(id))
  const { goal } = spec
  const undo = undoable(readable, () => {
    // A look for everything is the look of the session: new images follow it, and so do those that keep their pick.
    if (goal.kind === 'look' && ids.length === order.length) setLook(goal.look)
    for (const id of applied) {
      if (goal.kind === 'quality') tune(id, spec.format, goal.quality)
      else pin(id, variantKey(spec))
    }
  })
  notify(
    `${specLabel(spec)} for ${countOf(applied)}` +
      (kept.length > 0 ? ` · ${kept.length} with transparency kept their pick` : '') +
      (unread.length > 0 ? ` · ${unread.length} still loading, apply again once ready` : ''),
    undo,
  )
}

/** Object URL of the heat map of a finished result, made on first request; null when there is none to make. */
export function requestDiff(imageId: string, key: string): Promise<string | null> {
  const image = useSession.getState().images[imageId]
  const blob = image?.variants[key]?.blob
  if (!blob) return Promise.resolve(null)
  let diff = diffs.get(blob)
  if (!diff) {
    diff = pool.diff(pixelsOf(image), blob, { priority: () => PRIORITY.diff, area: () => areaOf(image) }).then(
      // The result may have been dropped meanwhile; nobody would revoke the URL then.
      (result) => (diffs.has(blob) ? URL.createObjectURL(result.blob) : null),
      (error: unknown) => {
        diffs.delete(blob)
        console.warn(`${NAME}: could not compare a result with its original`, error)
        return null
      },
    )
    diffs.set(blob, diff)
  }
  return diff
}

/* ---- Reload survival ---- */

function savedMeta(): SavedMeta {
  const { images, order, selectedId, view } = useSession.getState()
  const pinned: Record<string, string> = {}
  for (const id of order) if (images[id].pinned !== null) pinned[id] = images[id].pinned!
  return { order, selectedId, view, pinned }
}

/* Order, selection, view and sign-offs are written after changes settle (they change on every click). */
let metaTimer: ReturnType<typeof setTimeout> | undefined
let lastMeta = ''
useSession.subscribe((state, previous) => {
  if (!state.restored) return
  if (state.order === previous.order && state.selectedId === previous.selectedId && state.view === previous.view && state.images === previous.images) return
  clearTimeout(metaTimer)
  metaTimer = setTimeout(() => {
    const meta = savedMeta()
    const text = JSON.stringify(meta)
    if (text === lastMeta) return
    lastMeta = text
    persist(saveMeta(meta))
  }, 250)
})

let restoring: Promise<void> | undefined

/** Brings back the last session from this browser's storage, once; results that never finished are queued again. */
export function restoreSession(): Promise<void> {
  return (restoring ??= readSavedSession())
}

async function readSavedSession() {
  let saved: SavedSession | null = null
  try {
    saved = await loadSaved()
  } catch (error) {
    console.warn(`${NAME}: could not read the saved session`, error)
    if (isBlocked(error)) {
      storageWarned = true
      notify((error as DOMException).message)
    }
  }
  if (!saved) {
    useSession.setState({ restored: true })
    return
  }
  const images: Record<string, ImageEntry> = {}
  for (const s of saved.images) {
    const probe = s.probe
    const sourceWidth = probe?.sourceWidth ?? probe?.width ?? null
    const sourceHeight = probe?.sourceHeight ?? probe?.height ?? null
    // The size setting may have changed without its new results reaching storage: then measure again.
    const size = probe && outputSize(sourceWidth!, sourceHeight!, resizeSetting())
    const current = s.status === 'ready' && size?.width === probe?.width && size?.height === probe?.height
    const variants: Record<string, Variant> = {}
    for (const v of saved.variants) {
      if (v.imageId !== s.id) continue
      const done = current && v.status === 'done' && v.blob !== null
      variants[v.key] = {
        ...newVariant(v.spec),
        ...(done && {
          status: 'done',
          quality: v.quality,
          score: v.score,
          met: v.met,
          bytes: v.bytes,
          ms: v.ms,
          blob: v.blob,
          previewBlob: v.previewBlob,
          viewUrl: URL.createObjectURL(v.previewBlob ?? v.blob!),
        }),
      }
    }
    const pinned = saved.meta.pinned[s.id] ?? null
    // A pick from before results were solved for a look ('avif@55') is that same quality, chosen by the user.
    const [, format, quality] = /^(.+)@(\d+)$/.exec(pinned ?? '') ?? []
    if (pinned && quality && !variants[pinned]) {
      variants[pinned] = newVariant({ format: format as FormatId, goal: { kind: 'quality', quality: Number(quality) } })
    }
    images[s.id] = {
      id: s.id,
      name: s.name,
      relativePath: s.relativePath,
      folder: s.folder,
      file: s.file,
      bytes: s.file.size,
      sourceType: s.sourceType,
      status: s.status === 'ready' && !current ? 'probing' : s.status,
      width: size?.width ?? null,
      height: size?.height ?? null,
      sourceWidth,
      sourceHeight,
      hasAlpha: probe?.hasAlpha ?? false,
      originalUrl: probe || NATIVE_DISPLAY[s.sourceType] ? URL.createObjectURL(probe?.displayBlob ?? s.file) : null,
      thumbUrl: probe ? URL.createObjectURL(probe.thumbBlob) : null,
      patch: probe?.patch ?? null,
      error: s.error,
      variants,
      pinned,
    }
  }
  lastMeta = JSON.stringify(saved.meta)
  useSession.setState({
    images,
    order: saved.meta.order,
    selectedId: saved.meta.selectedId,
    view: saved.meta.view,
    restored: true,
  })
  const count = saved.meta.order.length
  notify(`Restored ${count} ${count === 1 ? 'image' : 'images'} from your last session`)
  for (const id of saved.meta.order) {
    const image = images[id]
    if (image.status === 'probing') startProbe(image)
    replan(id)
  }
}

export function downloadVariant(id: string, key: string) {
  const { images, order } = useSession.getState()
  const image = images[id]
  if (!image) return
  // The name the copied HTML uses.
  const name = renamed(image.name, useSettings.getState().names, order.indexOf(id) + 1, order.length)
  if (key === ORIGINAL) {
    downloadBlob(image.file, name)
    return
  }
  const v = image.variants[key]
  if (v?.blob) downloadBlob(v.blob, outputPath(name, v.spec))
}

/** Ready-to-paste <picture> markup naming the files an export writes right now; '' until the image has a result. */
export function pictureSnippet(imageId: string): string {
  const { images, order } = useSession.getState()
  if (!images[imageId]) return ''
  return snippetFor(images[imageId], planExport(order.map((id) => images[id]), useSettings.getState()).files)
}

/** Downloads or saves the files of all images, or of some. */
export async function runExport(only?: readonly string[]) {
  if (useSession.getState().exporting) return
  const settings = useSettings.getState()
  const { images: byId, order } = useSession.getState()
  const images = order.map((id) => byId[id])
  const { files, pending, failed } = planExport(images, settings, only)
  if (files.length === 0) {
    notify(pending > 0 ? 'Nothing to export yet: results are still encoding' : 'Nothing to export')
    return
  }
  const missing = files.filter((f) => f.encode !== null)
  let done = 0
  const total = missing.length
  useSession.setState({ exporting: { done, total } })
  try {
    const toFolder = settings.exportDestination === 'folder' && canSaveToDirectory
    const folder = toFolder ? await pickDirectory() : null
    if (toFolder && !folder) return
    await Promise.all(
      missing.map(async (file) => {
        const { spec, resize } = file.encode!
        const from = { imageId: file.imageId, source: byId[file.imageId].file, resize }
        try {
          file.blob = (await pool.encode(from, spec, { priority: () => PRIORITY.export, area: () => areaOf(byId[file.imageId]) })).blob
        } catch (error) {
          console.warn(`${NAME}: could not encode ${file.path}`, error)
        }
        useSession.setState({ exporting: { done: ++done, total } })
      }),
    )
    const written = files.filter((f) => f.blob !== null)
    const entries = written.map(({ path, blob, lastModified }): ExportEntry => ({ path, blob: blob!, lastModified }))
    if (settings.widths.length > 0) {
      const snippets = images.map((image) => snippetFor(image, written)).filter((snippet) => snippet !== '')
      entries.push({ path: 'picture.html', blob: new Blob([picturePage(snippets)], { type: 'text/html' }) })
    }
    const note = skippedNote(pending, failed + files.length - written.length)
    if (folder) {
      const own = await saveToDirectory(folder, entries, images.map((image) => image.file))
      const where = own === null ? '' : ` in a new “${own}” folder, so your originals stay`
      notify(`Saved ${entries.length} ${entries.length === 1 ? 'file' : 'files'}${where}${note}`)
    } else {
      await downloadZip(entries, zipName(images))
      notify(`Exported ${entries.length} ${entries.length === 1 ? 'file' : 'files'}${note}`)
    }
  } catch (error) {
    notify(`Export failed: ${describeError(error)}`)
  } finally {
    useSession.setState({ exporting: null })
  }
}

function skippedNote(pending: number, failed: number): string {
  const parts = []
  if (pending > 0) parts.push(`${pending} still encoding`)
  if (failed > 0) parts.push(`${failed} failed`)
  return parts.length > 0 ? ` · ${parts.join(', ')} not included` : ''
}

function zipName(images: readonly ImageEntry[]): string {
  const folders = new Set(images.map((image) => image.relativePath.split('/')[0]))
  const [first] = images
  const root = folders.size === 1 && first.folder !== '' ? first.relativePath.split('/')[0] : NAME.toLowerCase()
  return `${root}-compressed.zip`
}
