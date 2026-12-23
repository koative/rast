import { memo, type CSSProperties } from 'react'
import { Check, Trash2, X } from 'lucide-react'
import { formatBytes } from '../engine/format-bytes'
import { currentPick, pickBytes } from '../state/pick'
import { removeImage, removeImages, selectImage, setView, tick, useSession } from '../state/session'
import { useSettings } from '../state/settings'
import type { ImageEntry } from '../state/types'
import { FolderBar } from './Bar'
import { byFolder } from './folders'
import { stopsTo } from './pull'
import { Say } from './Say'
import { useProgress } from './useProgress'
import { smaller } from './words'
import './Sheet.css'

/** Four halvings, a sixteenth of the original, is the lowest a thread hangs here. */
const REACH = 4

/** The tick a Shift-click reaches from. */
let last: string | null = null

/** Ticks or unticks an image; with `reach` everything between the last one and this is ticked. */
function toggle(id: string, reach: boolean) {
  const { order, images, ticked } = useSession.getState()
  const shown = byFolder(order, images).flatMap((g) => g.ids)
  const from = reach && last !== null ? shown.indexOf(last) : -1
  const to = shown.indexOf(id)
  if (from >= 0) tick([...ticked, ...shown.slice(Math.min(from, to), Math.max(from, to) + 1)])
  else tick(ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id])
  last = id
}

/** Many images: every photo with its own thread, hanging as low as that photo could go. */
export function Sheet() {
  const images = useSession((s) => s.images)
  const order = useSession((s) => s.order)
  const ticked = useSession((s) => s.ticked)
  const some = ticked.length > 0
  const ids = some ? ticked : order
  const { measured, readable, before, after } = useProgress(ids)
  const groups = byFolder(order, images)
  const what = some ? `${ticked.length} of ${order.length} selected` : `${readable} images`
  return (
    <main className="sheet" aria-label="All images" data-some={some}>
      <Say live lines={[measured < readable ? `${some ? `${what}, ` : ''}${measured} of ${readable} done.` : `${what}, ${formatBytes(before)}. Now ${formatBytes(after)}, ${smaller(before, after)}.`]} />
      {groups.map(({ folder, ids: inside }) => {
        const every = inside.every((id) => ticked.includes(id))
        return (
        <section key={folder || '(loose)'}>
          {folder !== '' && (
            <h2>
              <span className="cap">
                {folder}/ <small className="num">{inside.length}</small>
              </span>
              <button type="button" className="cap" onClick={() => tick(every ? ticked.filter((id) => !inside.includes(id)) : [...ticked, ...inside])}>
                {every ? 'Select none' : `Select all ${inside.length}`}
              </button>
            </h2>
          )}
          <ul>
            {inside.map((id) => (
              <Tile key={id} image={images[id]} ticked={ticked.includes(id)} />
            ))}
          </ul>
        </section>
        )
      })}
      <FolderBar ids={ids}>
        {some && (
          <div className="tools">
            <button type="button" className="cap" title="Esc" onClick={() => tick([])}>
              Select none
            </button>
            <button type="button" className="cap" onClick={() => removeImages(ticked)}>
              <Trash2 /> Remove {ticked.length}
            </button>
          </div>
        )}
      </FolderBar>
    </main>
  )
}

const Tile = memo(function Tile({ image, ticked }: { image: ImageEntry; ticked: boolean }) {
  const settings = useSettings()
  const key = currentPick(image, settings)
  const bytes = pickBytes(image, key)
  const missed = key !== null && image.variants[key]?.met === false
  const height = bytes === null ? 0 : Math.min(1, stopsTo(image.bytes, bytes) / REACH)
  return (
    <li data-ticked={ticked}>
      <button
        type="button"
        className="tile"
        title={image.relativePath}
        aria-label={`Open ${image.name}, ${image.error ?? `${formatBytes(image.bytes)}${bytes === null ? '' : `, now ${formatBytes(bytes)}`}`}`}
        onClick={(e) => {
          if (e.shiftKey || e.metaKey || e.ctrlKey) return toggle(image.id, e.shiftKey)
          selectImage(image.id)
          setView('stage')
        }}
      >
        {image.thumbUrl && <img src={image.thumbUrl} alt="" loading="lazy" decoding="async" />}
        {image.status === 'error' ? (
          <span className="tile-error">{image.error}</span>
        ) : (
          <span className="tile-thread" data-missed={missed} style={{ '--at': height } as CSSProperties}>
            <b className="num">{bytes === null ? '…' : formatBytes(bytes)}</b>
          </span>
        )}
        <span className="tile-name">
          <span>{image.name}</span>
          <small className="num">{bytes === null ? formatBytes(image.bytes) : smaller(image.bytes, bytes)}</small>
        </span>
      </button>
      <button
        type="button"
        role="checkbox"
        aria-checked={ticked}
        className="tile-tick"
        aria-label={`Select ${image.name}`}
        title="Select it. Shift-click takes everything in between."
        onClick={(e) => toggle(image.id, e.shiftKey)}
      >
        <Check aria-hidden="true" />
      </button>
      <button type="button" className="tile-remove cap" aria-label={`Remove ${image.name}`} onClick={() => removeImage(image.id)}>
        <X />
      </button>
    </li>
  )
})
