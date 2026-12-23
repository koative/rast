import { useEffect, useRef, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { formatsFor, getFormat, getLook, type FormatId } from '../engine/formats'
import { formatBytes } from '../engine/format-bytes'
import { autoPick, currentPick, goalKey, readyFiles, sameFile, undecided } from '../state/pick'
import { pin } from '../state/session'
import { useSettings } from '../state/settings'
import { ORIGINAL, type ImageEntry, type Variant } from '../state/types'
import { cropOf } from './crop'
import { formatName } from './format'
import { shownScore, smaller } from './words'
import './Tray.css'

/** A crop's size in CSS pixels; Tray.css draws it this large. */
const CROP = { width: 72, height: 54 }

/** Every ready file of the photo, by format: the same detail at actual pixels, its quality and its size. */
export function Tray({ image }: { image: ImageEntry }) {
  const settings = useSettings()
  const root = useRef<HTMLDivElement>(null)
  const pick = currentPick(image, settings)
  const best = image.variants[autoPick(image, settings) ?? '']
  const open = undecided(image, settings)
  const picked = image.variants[pick ?? '']
  // On a phone the row is longer than the screen: what the thread or a key chose comes into view.
  useEffect(() => {
    root.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [pick])

  const tile = (v: Variant) => {
    const { format } = v.spec
    const goal = image.variants[goalKey(format, settings)]
    const isBest = best !== undefined && (best === v || sameFile(best, v))
    const quality = v.quality === null ? (v.spec.goal.kind === 'lossless' ? 'lossless' : '') : `q${v.quality}`
    const { goal: made } = v.spec
    const why = made.kind === 'look' ? `${getLook(made.look).label}${v.met || v.status !== 'done' ? '' : ' is out of reach, this is the closest'}` : made.kind === 'quality' ? 'Your quality' : ''
    const said =
      v.status === 'done'
        ? [`${formatName(format)} ${quality}`, formatBytes(v.bytes!), smaller(image.bytes, v.bytes!), `scores ${shownScore(v.score!)}`, why, isBest && `the smallest ${open ? 'so far ' : ''}that does what you asked for`].filter(Boolean).join(', ')
        : v.status === 'error'
          ? `${formatName(format)} failed: ${v.error}`
          : `${formatName(format)} is being made`
    return (
      <Tile
        key={v.key}
        on={picked !== undefined && (picked === v || sameFile(picked, v))}
        ready={v.status === 'done'}
        said={said}
        // The file of the current goal goes by that name, so that it follows when the goal changes.
        choose={() => pin(image.id, goal && sameFile(goal, v) ? goal.key : v.key)}
        crop={v.viewUrl && <Crop url={v.viewUrl} image={image} />}
        tag={isBest ? (open ? 'So far' : 'Best') : null}
        caption={made.kind === 'quality' ? `${quality}, yours` : quality || '…'}
        size={v.status === 'done' ? formatBytes(v.bytes!) : v.status === 'error' ? 'failed' : '…'}
      />
    )
  }

  return (
    <div className="tray" ref={root}>
      <Group label="Original">
        <Tile
          on={pick === ORIGINAL}
          ready
          said={`Keep the original, ${formatBytes(image.bytes)}`}
          choose={() => pin(image.id, ORIGINAL)}
          crop={image.originalUrl && <Crop url={image.originalUrl} image={image} />}
          tag={null}
          caption="source"
          size={formatBytes(image.bytes)}
        />
      </Group>
      {formatsFor(settings.enabled, image).map((format: FormatId) => (
        <Group key={format} label={formatName(format)} note={image.hasAlpha && !getFormat(format).supportsAlpha ? 'no transparency' : undefined}>
          {readyFiles(image, format, settings).map(tile)}
        </Group>
      ))}
    </div>
  )
}

function Group({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="tray-group" role="group" aria-label={label}>
      <p>
        {label} {note && <small>{note}</small>}
      </p>
      <div>{children}</div>
    </div>
  )
}

interface TileProps {
  on: boolean
  ready: boolean
  said: string
  choose: () => void
  crop: ReactNode
  tag: string | null
  caption: string
  size: string
}

function Tile({ on, ready, said, choose, crop, tag, caption, size }: TileProps) {
  return (
    <button type="button" className="file" aria-pressed={on} disabled={!ready} title={said} aria-label={said} onClick={choose}>
      <span className="file-crop">
        {crop}
        {tag && <i>{tag}</i>}
        {on && <Check aria-hidden="true" />}
      </span>
      <span>{caption}</span>
      <b className="num">{size}</b>
    </button>
  )
}

/** The busiest detail of the photo in one of its files, one image pixel per screen pixel. */
function Crop({ url, image }: { url: string; image: ImageEntry }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { patch } = image
  useEffect(() => {
    if (!patch) return
    let live = true
    const dpr = window.devicePixelRatio || 1
    const [width, height] = [Math.round(CROP.width * dpr), Math.round(CROP.height * dpr)]
    void cropOf(url, { x: patch.x + patch.size / 2, y: patch.y + patch.size / 2 }, width, height).then((bitmap) => {
      const el = canvas.current
      if (!live || !el || !bitmap) return
      el.width = width
      el.height = height
      el.getContext('2d')!.drawImage(bitmap, (width - bitmap.width) >> 1, (height - bitmap.height) >> 1)
    })
    return () => {
      live = false
    }
  }, [url, patch])
  return <canvas ref={canvas} aria-hidden="true" />
}
