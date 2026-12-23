import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { Minus, Plus, X } from 'lucide-react'
import { formatBytes } from '../engine/format-bytes'
import { byChance } from './chance'
import { touchOnly } from './pickers'
import { moved, zoomed, type Spot } from './spot'
import './StareTest.css'

type Side = 'left' | 'right'
/** A press that moves less than this is an answer, not a drag. */
const STILL_PX = 5

interface Props {
  originalUrl: string
  resultUrl: string
  natural: { width: number; height: number }
  /** Where the first round looks: the busiest detail, where compression shows first. */
  start: { x: number; y: number; size: number } | null
  originalBytes: number
  resultBytes: number
  resultName: string
  onClose?: () => void
}

const coin = (): Side => (Math.random() < 0.5 ? 'left' : 'right')

/**
 * The blind comparison. Same spot, same pixels, sides shuffled every round: pick the compressed one. If you can't
 * beat a coin, the file is stareproof. Which side is which stays hidden until you have answered. It starts at 1:1,
 * which is what the looks are measured for; both sides zoom and move together.
 */
export function StareTest({ originalUrl, resultUrl, natural, start, originalBytes, resultBytes, resultName, onClose }: Props) {
  const [spot, setSpot] = useState<Spot>(() =>
    start
      ? { x: (start.x + start.size / 2) / natural.width, y: (start.y + start.size / 2) / natural.height, zoom: 1 }
      : { x: 0.5, y: 0.5, zoom: 1 },
  )
  const [small, setSmall] = useState<Side>(coin)
  const [answer, setAnswer] = useState<Side | null>(null)
  const [tally, setTally] = useState({ right: 0, rounds: 0, actual: true })
  const panes = useRef<HTMLDivElement>(null)
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  /** How far this press has gone. */
  const gone = useRef(0)
  const touch = touchOnly()
  const dpr = window.devicePixelRatio || 1
  const full = { width: natural.width / dpr, height: natural.height / dpr }

  /** The pane under a point of the window, and the point from the photo area's corner; both panes are the same size. */
  const paneAt = (x: number) => {
    const boxes = [...panes.current!.children].map((el) => el.getBoundingClientRect())
    return boxes.find((b) => x >= b.left && x <= b.right) ?? boxes[0]
  }
  const zoomTo = (to: (zoom: number) => number, x?: number, y?: number) => {
    const box = paneAt(x ?? 0)
    const at = { x: x === undefined ? box.width / 2 : x - box.left, y: y === undefined ? box.height / 2 : y - box.top }
    setSpot((s) => zoomed(s, to(s.zoom), at, box, full))
  }

  const choose = (side: Side) => {
    if (answer) return
    setAnswer(side)
    setTally((t) => ({ right: t.right + (side === small ? 1 : 0), rounds: t.rounds + 1, actual: t.actual && Math.abs(spot.zoom - 1) < 0.01 }))
  }
  const next = () => {
    setSpot((s) => ({ ...s, x: 0.15 + Math.random() * 0.7, y: 0.15 + Math.random() * 0.7 }))
    setSmall(coin())
    setAnswer(null)
  }

  useEffect(() => {
    if (!onClose) return
    // While the test covers the photo it owns the keys the app would use to switch images and results.
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === 'Escape') onClose()
      else if (event.key === 'ArrowLeft') choose('left')
      else if (event.key === 'ArrowRight') choose('right')
      else if (event.key === '+' || event.key === '=') zoomTo((z) => z * 2)
      else if (event.key === '-') zoomTo((z) => z / 2)
      else if (event.key === '0') zoomTo(() => 1)
      else if (event.key === 'Enter' && answer && !(event.target instanceof HTMLButtonElement)) next()
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const zoom = useRef(zoomTo)
  useEffect(() => {
    zoom.current = zoomTo
  })
  useEffect(() => {
    const el = panes.current!
    // React's own wheel listener can't keep the page from zooming along.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const step = Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode === 1 ? 16 : 1)))
      zoom.current((z) => z * Math.exp(-step * (e.ctrlKey ? 0.012 : 0.004)), e.clientX, e.clientY)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return
    if (fingers.current.size === 0) gone.current = 0
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  const onPointerMove = (e: PointerEvent) => {
    const from = fingers.current.get(e.pointerId)
    if (!from) return
    const to = { x: e.clientX, y: e.clientY }
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1]
    const [dx, dy] = [to.x - from.x, to.y - from.y]
    gone.current += Math.hypot(dx, dy)
    fingers.current.set(e.pointerId, to)
    if (other) {
      const apart = (p: { x: number; y: number }) => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y))
      zoomTo((z) => (z * apart(to)) / apart(from), (to.x + other.x) / 2, (to.y + other.y) / 2)
    } else if (gone.current > STILL_PX) {
      // Only now: a captured pointer would send a plain click to the wrong element.
      panes.current!.setPointerCapture(e.pointerId)
      const box = paneAt(to.x)
      setSpot((s) => moved(s, dx, dy, box, full))
    }
  }
  const onPointerEnd = (e: PointerEvent) => void fingers.current.delete(e.pointerId)

  const shown = { width: full.width * spot.zoom, height: full.height * spot.zoom }
  const pane = (side: Side): CSSProperties => ({
    backgroundImage: `url("${side === small ? resultUrl : originalUrl}")`,
    backgroundSize: `${shown.width}px ${shown.height}px`,
    // Percentages keep the spot in view without ever showing past the photo's edge.
    // A photo smaller than the pane keeps its own size instead of leaving a gap.
    maxWidth: shown.width,
    maxHeight: shown.height,
    backgroundPosition: `${spot.x * 100}% ${spot.y * 100}%`,
    // Far in, the pixels themselves are what there is to see.
    imageRendering: spot.zoom > 2 ? 'pixelated' : undefined,
  })
  const label = (side: Side) =>
    side === small ? `${resultName}, ${formatBytes(resultBytes)}` : `Original, ${formatBytes(originalBytes)}`

  return (
    <section className="stare" aria-label="Blind test" data-answered={answer !== null}>
      <div
        className="stare-panes"
        ref={panes}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
      >
        {(['left', 'right'] as const).map((side) => (
          <button
            key={side}
            type="button"
            className="stare-pane"
            style={pane(side)}
            aria-disabled={answer !== null}
            data-picked={answer === side}
            aria-label={answer ? label(side) : `The ${side} picture is the compressed one`}
            onClick={(e) => (e.detail === 0 || gone.current <= STILL_PX) && choose(side)}
          >
            {answer && (
              <span className="stare-label num" data-small={side === small}>
                {label(side)}
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="stare-bar">
        <p aria-live="polite">
          {answer === null ? (
            <>
              One is {formatBytes(originalBytes)}, the other {formatBytes(resultBytes)}. <strong>{touch ? 'Tap' : 'Click'} the smaller file.</strong> {touch ? 'Pinch' : 'Scroll or pinch'} to zoom, drag to move.
            </>
          ) : (
            <>
              <strong>{answer === small ? 'Right, that is the smaller file.' : 'You picked the original. That is the point.'}</strong> {verdict(tally)}
            </>
          )}
        </p>
        <div className="choice stare-zoom" role="group" aria-label="Zoom">
          <button type="button" className="cap" aria-label="Zoom out (−)" title="Zoom out (−)" onClick={() => zoomTo((z) => z / 2)}>
            <Minus />
          </button>
          <button type="button" className="cap num" aria-label={`Zoom ${Math.round(spot.zoom * 100)}%, back to 100% (0)`} title="Back to 100% (0)" onClick={() => zoomTo(() => 1)}>
            {Math.round(spot.zoom * 100)}%
          </button>
          <button type="button" className="cap" aria-label="Zoom in (+)" title="Zoom in: +, the wheel or two fingers. Drag to move." onClick={() => zoomTo((z) => z * 2)}>
            <Plus />
          </button>
        </div>
        {answer !== null && (
          <button type="button" className="go" onClick={next} autoFocus>
            Try another spot
          </button>
        )}
        {onClose && (
          <button type="button" className="cap" aria-label="End the blind test (Esc)" title="End the test (Esc)" onClick={onClose}>
            <X />
          </button>
        )}
      </div>
    </section>
  )
}

/** What the tally means. A handful of rounds proves nothing, and the text says so instead of cheering. */
function verdict({ right, rounds, actual }: { right: number; rounds: number; actual: boolean }): string {
  const score = `${right} of ${rounds} so far`
  if (!actual) return `${score}, not always at 100%. The looks are made for 100%, so try it there too.`
  if (byChance(right, rounds) < 0.05) return `${score}. You can see it: choose a stricter look.`
  if (rounds < 5) return `${score}. A coin gets half.`
  return `${score}. That is about what a coin gets.`
}
