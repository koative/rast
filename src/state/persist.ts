import type { VariantSpec } from '../engine/formats'
import type { PatchRect } from '../engine/pool'
import type { SourceType } from '../engine/sniff'
import { storageName } from './settings'
import type { View } from './types'

/**
 * The session survives reloads in this browser's IndexedDB: source files, probe output and finished
 * results are stored as Blobs, so a reload restores instantly without re-encoding. Nothing leaves the device.
 */

export interface SavedProbe {
  width: number
  height: number
  /** Missing in sessions saved before resizing existed: then it is the size above. */
  sourceWidth?: number
  sourceHeight?: number
  hasAlpha: boolean
  displayBlob: Blob | null
  thumbBlob: Blob
  patch: PatchRect
}

export interface SavedImage {
  id: string
  name: string
  relativePath: string
  folder: string
  file: File
  sourceType: SourceType
  status: 'probing' | 'ready' | 'error'
  error: string | null
  probe: SavedProbe | null
}

export interface SavedVariant {
  /** `${imageId}|${key}` */
  id: string
  imageId: string
  key: string
  spec: VariantSpec
  /** 'queued' is stored only for tuned results, so a reload re-runs them; the rest are planned again anyway. */
  status: 'queued' | 'done'
  quality: number | null
  score: number | null
  met: boolean
  bytes: number | null
  ms: number | null
  blob: Blob | null
  previewBlob: Blob | null
}

export interface SavedMeta {
  order: string[]
  selectedId: string | null
  view: View
  pinned: Record<string, string>
  /** Taken away, but not deleted while that can be undone: gone for good when the tab closes. */
  removed?: string[]
}

export interface SavedSession {
  meta: SavedMeta
  images: SavedImage[]
  variants: SavedVariant[]
}

// Storage names predate the renames; changing them would strand sessions already saved in browsers.
const DB_NAME = storageName('rastero')
/** 2: results are solved for a goal and carry a score; version 1 stored them by fixed quality tier. */
const DB_VERSION = 2
const META_KEY = 'session'

let dbPromise: Promise<IDBDatabase> | null = null

/** Settles with an IndexedDB request's result. */
function settle<T>(request: IDBRequest<T>): Promise<T> {
  const { promise, resolve, reject } = Promise.withResolvers<T>()
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
  return promise
}

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = ({ oldVersion }) => {
      const db = request.result
      if (oldVersion < 1) {
        db.createObjectStore('images', { keyPath: 'id' })
        db.createObjectStore('variants', { keyPath: 'id' })
        db.createObjectStore('meta')
      } else {
        // Images, order and picks carry over; version 1 results are encoded again.
        request.transaction!.objectStore('variants').clear()
      }
    }
    const blocked = Promise.withResolvers<never>()
    // Another tab still runs the previous version; waiting for it to close would hold up this one.
    request.onblocked = () => blocked.reject(new DOMException('Your last session is open in another tab. Close that tab and reload to get it back.', 'BlockedError'))
    dbPromise = Promise.race([settle(request), blocked.promise])
    dbPromise.then(
      (db) => (db.onversionchange = () => db.close()),
      () => {},
    )
  }
  return dbPromise
}

let ownership: Promise<boolean> | undefined

/**
 * One tab keeps the session: two would overwrite each other's. The one that has the lock says so to those that ask.
 * Without an answer it is a page on its way out, as after a reload, and the lock comes free in a moment.
 */
function ownsSession(): Promise<boolean> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks as LockManager | undefined
  if (!locks) return Promise.resolve(true)
  return (ownership ??= new Promise((resolve) => {
    let owns: boolean | undefined
    const decide = (answer: boolean) => resolve((owns ??= answer))
    const tabs = new BroadcastChannel(DB_NAME)
    tabs.onmessage = ({ data }) => {
      if (owns && data === 'whose') tabs.postMessage('mine')
      // Even a page that is just being reloaded may answer: let it finish.
      if (owns === undefined && data === 'mine') setTimeout(decide, 300, false)
    }
    locks
      .request(DB_NAME, { signal: AbortSignal.timeout(5000) }, () => {
        decide(true)
        if (!owns) return
        tabs.postMessage('mine')
        // Browsers keep a page that was left for the way back, with its lock: it has to let go, and start over then.
        window.addEventListener('pageshow', ({ persisted }) => persisted && location.reload())
        return new Promise<void>((release) => window.addEventListener('pagehide', () => release(), { once: true }))
      })
      .catch(() => decide(false))
    tabs.postMessage('whose')
  }))
}

/** Runs one read-write transaction and resolves when it commits. */
async function write(stores: string[], run: (tx: IDBTransaction) => void): Promise<void> {
  if (!(await ownsSession())) throw new DOMException('Another tab keeps your images for next time. The ones in this tab are gone when you close it.', 'BlockedError')
  const db = await open()
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const tx = db.transaction(stores, 'readwrite')
  tx.oncomplete = () => resolve()
  tx.onerror = () => reject(tx.error)
  tx.onabort = () => reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'))
  run(tx)
  return promise
}

/** Every key of an image's variants: `${imageId}|` up to the highest code unit. */
function variantRange(imageId: string): IDBKeyRange {
  return IDBKeyRange.bound(`${imageId}|`, `${imageId}|\uffff`)
}

export function saveImage(image: SavedImage): Promise<void> {
  return write(['images'], (tx) => tx.objectStore('images').put(image))
}

export function saveVariant(variant: SavedVariant): Promise<void> {
  return write(['variants'], (tx) => tx.objectStore('variants').put(variant))
}

export function deleteVariants(imageId: string, keys?: readonly string[]): Promise<void> {
  return write(['variants'], (tx) => {
    const store = tx.objectStore('variants')
    if (keys) for (const key of keys) store.delete(`${imageId}|${key}`)
    else store.delete(variantRange(imageId))
  })
}

export function deleteImage(imageId: string): Promise<void> {
  return write(['images', 'variants'], (tx) => {
    tx.objectStore('images').delete(imageId)
    tx.objectStore('variants').delete(variantRange(imageId))
  })
}

export function saveMeta(meta: SavedMeta): Promise<void> {
  return write(['meta'], (tx) => tx.objectStore('meta').put(meta, META_KEY))
}

/** The last session, or null when there is none, or when another tab has it open. */
export async function loadSaved(): Promise<SavedSession | null> {
  if (!(await ownsSession())) return null
  const db = await open()
  const tx = db.transaction(['images', 'variants', 'meta'], 'readonly')
  const [stored, variants, meta] = await Promise.all([
    settle(tx.objectStore('images').getAll()) as Promise<SavedImage[]>,
    settle(tx.objectStore('variants').getAll()) as Promise<SavedVariant[]>,
    settle(tx.objectStore('meta').get(META_KEY)) as Promise<SavedMeta | undefined>,
  ])
  const removed = meta?.removed ?? []
  for (const id of removed) void deleteImage(id)
  const images = stored.filter((i) => !removed.includes(i.id))
  if (images.length === 0) return null
  const known = new Set(images.map((i) => i.id))
  // Order comes from the meta record; images it does not list (written just before a reload) go last.
  const order = (meta?.order ?? []).filter((id) => known.has(id))
  for (const image of images) if (!order.includes(image.id)) order.push(image.id)
  return {
    meta: {
      order,
      selectedId: meta?.selectedId && known.has(meta.selectedId) ? meta.selectedId : order[0],
      view: meta?.view ?? 'stage',
      pinned: meta?.pinned ?? {},
    },
    images,
    variants: variants.filter((v) => known.has(v.imageId)),
  }
}
