import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Code, CopyCheck, Keyboard, Trash2, X, ZoomIn } from 'lucide-react'
import { formatsFor, getFormat, getLook, LOOKS, type FormatId } from '../engine/formats'
import { formatBytes } from '../engine/format-bytes'
import { filesOf, type Ladder } from '../state/ladder'
import { currentPick, formatVariant, goalKey, pickBytes } from '../state/pick'
import {
  applyToAll,
  downloadPick,
  downloadVariant,
  fileCount,
  notify,
  openLadder,
  pictureSnippet,
  removeImage,
  requestDiff,
  resetTune,
  restOn,
  selectImage,
  setLook,
  setView,
  tune,
  useSession,
} from '../state/session'
import { useSettings, type SettingsState } from '../state/settings'
import { ORIGINAL, type ImageEntry, type Variant } from '../state/types'
import { useViewer } from '../state/viewer'
import { DownloadButton, Finished, FolderBar, LimitNote, Working } from './Bar'
import { formatName } from './format'
import { Menu } from './Menu'
import { touchOnly } from './pickers'
import { Say } from './Say'
import { StareTest } from './StareTest'
import { openThread, STILL, type Moment } from './thread'
import { Tray } from './Tray'
import type { ThreadPhoto } from './pull'
import { ThreadView } from './ThreadView'
import { useProgress } from './useProgress'
import { useSlices } from './useSlices'
import { SAME, shownScore, smaller, stageWords } from './words'
import './Stage.css'

/** Which format the thread of an image runs through: the picked one, else the one with the smallest answer so far. */
function formatInPlay(image: ImageEntry, settings: SettingsState, last?: FormatId): FormatId {
  const picked = image.variants[currentPick(image, settings) ?? '']
  if (picked) return picked.spec.format
  if (last && settings.enabled.includes(last)) return last
  const formats = formatsFor(settings.enabled, image)
  const answers = formats.flatMap((format) => image.variants[goalKey(format, settings)] ?? []).filter((v) => v.status === 'done' && v.met)
  return answers.sort((a, b) => a.bytes! - b.bytes!)[0]?.spec.format ?? formats[0]
}

const waiting = (v: Variant | undefined) => v !== undefined && (v.status === 'queued' || v.status === 'encoding')

function photoOf(image: ImageEntry, format: FormatId, settings: SettingsState, ladder: Ladder | null, heat: string | null): ThreadPhoto {
  const files = filesOf(image, format, ladder)
  const key = goalKey(format, settings)
  const goal = image.variants[key]
  const stop = goal?.status === 'done' && goal.bytes! < image.bytes ? key : null
  const pick = currentPick(image, settings)
  // While a quality the user typed is being made, the thread stays at the catch.
  const rest = pick === null || pick === ORIGINAL ? null : files.some((v) => v.key === pick) ? pick : stop
  const looks = settings.maxBytes === null && getFormat(format).quality !== null
  return {
    id: image.id,
    url: image.originalUrl,
    thumbUrl: image.thumbUrl,
    // Until the image is read any shape will do: nothing is drawn yet.
    width: image.width ?? 3,
    height: image.height ?? 2,
    bytes: image.bytes,
    alpha: image.hasAlpha,
    files: files.map((v) => ({ key: v.key, url: v.viewUrl!, bytes: v.bytes! })),
    stop,
    measuring: image.status !== 'error' && (goal === undefined || waiting(goal)),
    rest,
    marks: LOOKS.map(({ id: look }) => {
      const mark = looks ? `${format}~${look}` : key
      return image.variants[mark]?.status === 'done' ? mark : null
    }),
    heat,
  }
}

/** The photo itself, filling the window: one to work on, or a few side by side with one thread through all of them. */
export function Stage() {
  const { images, order, selectedId, view, ladder } = useSession()
  const settings = useSettings()
  const showOriginal = useViewer((s) => s.showOriginal)
  const [moment, setMoment] = useState(STILL)
  /** Every ready file, and the figures behind them: on request. */
  const [files, setFiles] = useState(false)
  const slices = useSlices()
  const folder = view === 'grid'
  const image = selectedId ? images[selectedId] : undefined

  // An original kept by hand has no format: the thread goes on in the one it was pulled up from.
  const [played, setPlayed] = useState<{ id: string; format: FormatId } | null>(null)
  const format = image ? formatInPlay(image, settings, played?.id === image.id ? played.format : undefined) : settings.enabled[0]
  if (image && image.variants[currentPick(image, settings) ?? ''] && (played?.id !== image.id || played.format !== format)) setPlayed({ id: image.id, format })

  const more = useLadder(image, format, !folder)
  const heat = useHeat(image, folder ? null : image && currentPick(image, settings))
  if (!image) return null

  if (!folder && image.status === 'error') {
    return (
      <main className="stage trouble" aria-label={image.name}>
        <Say live lines={[`Can’t read ${image.name}.`, image.error ?? '']} />
        <button type="button" className="go" onClick={() => removeImage(image.id)}>
          Remove it
        </button>
      </main>
    )
  }

  const shown = order.length <= slices ? order.map((id) => images[id]) : [image]
  const photos = shown.map((i) => (i.id === image.id ? photoOf(i, format, settings, ladder, heat) : photoOf(i, formatInPlay(i, settings), settings, null, null)))
  const sizes = filesOf(image, format, ladder)
  const passing = sizes.find((v) => v.key === moment.at[image.id]) ?? null
  // While the thread swings or falls back by itself only the riding size follows it.
  const file = moment.pulling ? passing : (sizes.find((v) => v.key === photos.find((p) => p.id === image.id)!.rest) ?? null)
  const goal = image.variants[goalKey(format, settings)] ?? null
  const formats = formatsFor(settings.enabled, image)
  const left = formats.filter((f) => waiting(image.variants[goalKey(f, settings)]))
  const look = settings.maxBytes === null ? LOOKS.findIndex((l) => l.id === settings.look) : -1

  const slider = folder
    ? { label: 'How closely people will look, pull down for smaller files', now: Math.max(0, look), max: 2, text: look < 0 ? 'A size limit is set' : LOOKS[look].label }
    : {
        label: `File size of ${image.name}, pull down for smaller`,
        now: file ? sizes.indexOf(file) + 1 : 0,
        max: sizes.length,
        text: file ? `${formatBytes(file.bytes!)}, ${smaller(image.bytes, file.bytes!)}, scores ${shownScore(file.score!)} of 100` : `${formatBytes(image.bytes)}, the original`,
      }

  return (
    <main className="stage" aria-label={folder ? 'All images' : image.name} data-pulling={moment.pulling} data-past={moment.past}>
      <ThreadView
        scene={{ mode: folder ? 'folder' : 'stage', photos, active: image.id, look, showOriginal }}
        slider={slider}
        onRest={(id, key) => restOn(id, key ?? ORIGINAL)}
        onLook={(index) => setLook(LOOKS[index].id)}
        onOpen={(id) => {
          selectImage(id)
          setView('stage')
        }}
        onMoment={setMoment}
      >
        {folder ? (
          <FolderWords photos={shown} moment={moment} />
        ) : (
          <>
            {settings.maxBytes === null ? <LookMarks image={image} format={format} /> : null}
            <Readout image={image} file={passing} goal={goal} figures={files || moment.past} />
            <p className="under cap num" data-ride="below" aria-hidden="true">
              Original, {formatBytes(image.bytes)}
            </p>
            <div className="words">
              <Say live lines={[stageWords({ image, file, goal, look: settings.look, maxBytes: settings.maxBytes, moment, showOriginal, more, left, diff: heat !== null })]} />
              {heat && !moment.pulling && <Legend />}
              <div className="bar">
                <Working done={formats.length - left.length} of={formats.length} />
                <Finished key={image.id} since />
                {settings.maxBytes !== null && <LimitNote maxBytes={settings.maxBytes} />}
                {files && <Tray image={image} />}
                <Compare image={image} kept={image.variants[file?.key ?? ''] ?? null} zoom={moment.zoom} />
                <Save image={image} files={files} onFiles={() => setFiles(!files)} />
              </div>
            </div>
          </>
        )}
      </ThreadView>
      {!folder && <Test image={image} file={file} />}
    </main>
  )
}

/** Opens the extra sizes of the photo on screen once its own answers are in; true while some are still coming. */
function useLadder(image: ImageEntry | undefined, format: FormatId, on: boolean): boolean {
  const own = image ? Object.values(image.variants).filter((v) => v.spec.format === format && v.spec.goal.kind !== 'quality') : []
  const ready = on && image?.status === 'ready' && own.length > 0 && !own.some(waiting)
  const id = image?.id
  const solved = own.map((v) => `${v.key}:${v.quality}`).join()
  const rungs = useSession((s) => (s.ladder?.imageId === id && s.ladder?.format === format ? s.ladder.rungs.length : 0))
  useEffect(() => (ready && id ? openLadder(id, format) : undefined), [ready, id, format, solved])
  return !ready || rungs === 0
}

/** The heat map of the picked result, made on demand. */
function useHeat(image: ImageEntry | undefined, key: string | null | undefined): string | null {
  const diff = useViewer((s) => s.diff)
  const [heat, setHeat] = useState<{ of: Blob; url: string } | null>(null)
  const id = image?.id
  const blob = (key && image?.variants[key]?.blob) || null
  useEffect(() => {
    if (!diff || !id || !key || !blob) return
    let live = true
    void requestDiff(id, key).then((url) => {
      if (live && url) setHeat({ of: blob, url })
    })
    return () => {
      live = false
    }
  }, [diff, id, key, blob])
  return diff && blob !== null && heat?.of === blob ? heat.url : null
}

function FolderWords({ photos, moment }: { photos: ImageEntry[]; moment: Moment }) {
  const settings = useSettings()
  const { measured, readable, before, after } = useProgress()
  const count = photos.length
  const unread = photos.filter((image) => image.status === 'error')
  const all = count === 2 ? 'Both' : `All ${count}`
  const says = moment.pulling
    ? moment.caught === count
      ? settings.look === 'glance' || settings.maxBytes !== null
        ? `${all} caught.`
        : `${all} caught. Pull harder for the next look down.`
      : `${moment.caught} of ${count} caught.`
    : measured < readable
      ? `${measured} of ${readable} done.`
      : `${readable} images, ${formatBytes(before)}. Now ${formatBytes(after)}, ${smaller(before, after)}.`
  return (
    <>
      {photos.map((image) => {
        const file = image.variants[moment.at[image.id] ?? '']
        return (
          <button
            key={image.id}
            type="button"
            className="slice"
            data-photo={image.id}
            data-missed={file?.met === false}
            aria-label={`Open ${image.name}, ${formatBytes(image.bytes)}${file ? ` to ${formatBytes(file.bytes!)}` : ''}`}
            onClick={() => {
              selectImage(image.id)
              setView('stage')
            }}
          >
            <b className="num">{image.status === 'error' ? 'Can’t read' : formatBytes(file?.bytes ?? image.bytes)}</b>
            <i>{image.name}</i>
          </button>
        )
      })}
      <div className="words">
        <Say live lines={[says]} />
        <Say
          className="more"
          lines={unread.length > 0 ? unread.map((image) => `${image.name}: ${image.error}`) : [`Pull to change ${all.toLowerCase()} together. Open one to work on it.`]}
        />
        <FolderBar ids={photos.map((image) => image.id)} />
      </div>
    </>
  )
}

/** The three looks on the left edge, at the height where this photo reaches each of them. */
function LookMarks({ image, format }: { image: ImageEntry; format: FormatId }) {
  const look = useSettings((s) => s.look)
  return (
    <div className="marks" role="group" aria-label="How closely will people look?">
      {LOOKS.map((l) => {
        const v = image.variants[`${format}~${l.id}`]
        if (v?.status !== 'done') return null
        return (
          <button
            key={l.id}
            type="button"
            className="pick"
            data-mark={v.key}
            aria-pressed={l.id === look}
            title={l.means}
            onClick={() => {
              setLook(l.id)
              // Asking for a look also takes back what was pulled by hand.
              if (image.pinned !== null) resetTune(image.id, format)
            }}
          >
            {l.label} <small>{v.met ? SAME[l.id] : `out of reach for ${formatName(format)}`}</small>
          </button>
        )
      })}
    </div>
  )
}

/** Rides the thread: what the file there weighs. With `figures` also its score, and its quality for whoever wants to type one. */
function Readout({ image, file, goal, figures }: { image: ImageEntry; file: Variant | null; goal: Variant | null; figures: boolean }) {
  const making = Object.values(image.variants).find((v) => v.spec.goal.kind === 'quality' && v.key === image.pinned && waiting(v))
  const range = file && getFormat(file.spec.format).quality
  const needs = file && goal?.spec.goal.kind === 'look' && file.score! < getLook(goal.spec.goal.look).score ? getLook(goal.spec.goal.look).score : null
  return (
    <div className="read cap" data-ride="above">
      <strong className="num">{formatBytes(file?.bytes ?? image.bytes)}</strong>
      <span className="num">
        {making
          ? `Making quality ${making.quality}…`
          : file
            ? `${smaller(image.bytes, file.bytes!)}. ${formatName(file.spec.format)}${figures ? `, scores ${shownScore(file.score!)}` : ''}${needs ? `, needs ${needs}` : ''}`
            : 'the original file'}
      </span>
      {figures && file && range && (
        <label>
          Quality{' '}
          <input
            key={file.key}
            type="number"
            inputMode="numeric"
            min={range.min}
            max={range.max}
            defaultValue={file.quality!}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => {
              const quality = Math.round(Number(e.currentTarget.value))
              if (quality >= range.min && quality <= range.max && quality !== file.quality) tune(image.id, file.spec.format, quality)
              else e.currentTarget.value = String(file.quality)
            }}
          />
        </label>
      )}
    </div>
  )
}

/** What the colours over the photo mean, and the way back. */
function Legend() {
  return (
    <p className="legend">
      <span className="cap">
        Same <i aria-hidden="true" /> Most different
      </span>
      <button type="button" className="cap" aria-label="Hide the differences" title="Hide the differences (X)" onClick={() => useViewer.setState({ diff: false })}>
        <X />
      </button>
    </p>
  )
}

/** Is it as good? Every way to check. `kept`: the finished file on screen. */
function Compare({ image, kept, zoom }: { image: ImageEntry; kept: Variant | null; zoom: number }) {
  const more = useRef<HTMLButtonElement>(null)
  const count = useSession((s) => s.order.length)
  const diff = useViewer((s) => s.diff)
  const show = (on: boolean) => useViewer.setState({ showOriginal: on })
  const zoomNext = zoom === 100 ? 'Whole photo' : 'Zoom to 100%'

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pictureSnippet(image.id))
      notify('Copied the <picture> code')
    } catch {
      notify('Your browser blocked the clipboard')
    }
  }
  const item = (icon: ReactNode, label: string, key: string, act: () => void, off = false) => (
    <button
      type="button"
      role="menuitem"
      className="menu-item"
      disabled={off}
      onClick={(e) => {
        e.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover()
        act()
      }}
    >
      {icon} {label} <kbd className="hint">{key}</kbd>
    </button>
  )

  return (
    <div className="tools">
      <button
        type="button"
        className="cap"
        title="Hold, or hold Space"
        aria-label="Hold for original"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          show(true)
        }}
        onPointerUp={() => show(false)}
        onPointerCancel={() => show(false)}
        onKeyDown={(e) => e.key === ' ' && show(true)}
        onBlur={() => show(false)}
      >
        <span className="long">Hold for original</span>
        <span className="short">Original</span>
      </button>
      <button
        type="button"
        className="cap"
        title="Side by side: can you tell which file is the smaller one? (T)"
        disabled={!kept || kept.spec.goal.kind === 'lossless'}
        onClick={() => useViewer.setState({ test: true })}
      >
        Blind test
      </button>
      <button type="button" className="pick" aria-pressed={diff} title="Show where the two differ (X)" disabled={!kept} onClick={() => useViewer.setState({ diff: !diff })}>
        Differences
      </button>
      {image.width !== null && (
        <button type="button" className="cap num long" title={`${zoomNext} (Z). Pinch or double-click to look closer`} aria-label={`${zoom}%. ${zoomNext}`} onClick={() => openThread.current?.zoom()}>
          <ZoomIn /> {zoom}%
        </button>
      )}
      <button ref={more} type="button" className="cap" popoverTarget="more-menu">
        More <ChevronDown className="caret" aria-hidden="true" />
      </button>
      <Menu id="more-menu" anchor={more} label="More" placement="above">
        {item(<ZoomIn />, zoomNext, 'Z', () => openThread.current?.zoom())}
        {item(<Code />, 'Copy HTML', '', () => void copy(), !kept)}
        {count > 1 && item(<CopyCheck />, `Use this format and quality for all ${count}`, '', () => kept && applyToAll(kept.spec), !kept)}
        <div className="menu-sep" />
        {!touchOnly() && item(<Keyboard />, 'Keyboard shortcuts', '?', () => useViewer.setState({ shortcutsOpen: true }))}
        {item(<Trash2 />, 'Remove this image', '⌫', () => removeImage(image.id))}
      </Menu>
    </div>
  )
}

/** The file to take, by name and weight; next to it a JPG for whoever has to hand one in, and the way to every other file. */
function Save({ image, files, onFiles }: { image: ImageEntry; files: boolean; onFiles: () => void }) {
  const settings = useSettings()
  const pick = currentPick(image, settings)
  const bytes = pickBytes(image, pick)
  const set = settings.widths.length > 0
  const type = pick === null || pick === ORIGINAL ? null : image.variants[pick].spec.format
  const jpeg = formatVariant(image, 'jpeg', settings)
  const isJpeg = type === 'jpeg' || (pick === ORIGINAL && image.sourceType === 'jpeg')
  return (
    <div className="tools">
      <button type="button" className="cap" aria-expanded={files} onClick={onFiles}>
        <span className="long">All files</span>
        <span className="short">Files</span>
        <ChevronDown className="caret" aria-hidden="true" />
      </button>
      {bytes !== null && !set && !isJpeg && jpeg?.status === 'done' && (
        <button
          type="button"
          className="cap"
          title={image.hasAlpha ? 'For places that take nothing else. What is see-through becomes white.' : 'For places that take nothing else'}
          aria-label={`Download a JPG, ${formatBytes(jpeg.bytes!)}`}
          onClick={() => downloadVariant(image.id, jpeg.key)}
        >
          <span className="long">Need a JPG?</span>
          <span className="short">JPG</span> <small className="num">{formatBytes(jpeg.bytes!)}</small>
        </button>
      )}
      <DownloadButton title="D" disabled={bytes === null} onClick={() => downloadPick(image.id)}>
        {bytes === null ? 'Download' : set ? `Download set, ${fileCount(image.id)} files` : `Download ${type ? formatName(type) : 'original'}, ${formatBytes(bytes)}`}
      </DownloadButton>
    </div>
  )
}

/** The blind comparison covers the photo while it runs. */
function Test({ image, file }: { image: ImageEntry; file: Variant | null }) {
  const test = useViewer((s) => s.test)
  if (!test || !file?.viewUrl || !image.originalUrl || image.width === null) return null
  return (
    <div className="test">
      <StareTest
        key={file.key}
        originalUrl={image.originalUrl}
        resultUrl={file.viewUrl}
        natural={{ width: image.width, height: image.height! }}
        start={image.patch}
        originalBytes={image.bytes}
        resultBytes={file.bytes!}
        resultName={formatName(file.spec.format)}
        onClose={() => useViewer.setState({ test: false })}
      />
    </div>
  )
}
