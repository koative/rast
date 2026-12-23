import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { openThread, Thread, type ThreadHandlers, type ThreadScene } from './thread'
import './ThreadView.css'

/** The words leave the photo once nothing has moved for this long. */
const QUIET_MS = 4000

interface Props extends ThreadHandlers {
  scene: ThreadScene
  /** What the ring says as a slider. */
  slider: { label: string; now: number; max: number; text: string }
  /** The words may leave while the photo is looked at. */
  canRest?: boolean
  /** Next to the ring until it has been touched. */
  hint?: string
  children: ReactNode
}

/** Canvas, ring and loupe of a Thread, with the words around it as children. */
export function ThreadView({ scene, slider, canRest = false, hint, children, ...handlers }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const lens = useRef<HTMLCanvasElement>(null)
  const on = useRef<ThreadHandlers>(handlers)
  const quiet = useQuiet(root, canRest)

  useLayoutEffect(() => {
    on.current = handlers
  })
  useLayoutEffect(() => {
    const thread = new Thread(
      { root: root.current!, canvas: canvas.current!, lens: lens.current! },
      {
        onRest: (...args) => on.current.onRest(...args),
        onLook: (...args) => on.current.onLook(...args),
        onOpen: (...args) => on.current.onOpen(...args),
        onMoment: (...args) => on.current.onMoment(...args),
      },
    )
    openThread.current = thread
    return () => {
      openThread.current = null
      thread.destroy()
    }
  }, [])
  useLayoutEffect(() => openThread.current?.update(scene))

  return (
    <div ref={root} className="thread" data-mode={scene.mode} data-quiet={quiet} data-original={scene.showOriginal}>
      <canvas ref={canvas} className="thread-photo" aria-hidden="true" />
      {children}
      <div
        className="ring"
        data-ride="ring"
        role="slider"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={slider.label}
        aria-valuemin={0}
        aria-valuemax={slider.max}
        aria-valuenow={slider.now}
        aria-valuetext={slider.text}
      >
        <svg viewBox="0 0 48 66" width="48" height="66" aria-hidden="true">
          <g className="ring-case">
            <path d="M24 0V22" />
            <circle cx="24" cy="40" r="17" />
          </g>
          <g className="ring-ink">
            <path d="M24 0V22" />
            <circle cx="24" cy="40" r="17" />
          </g>
        </svg>
        {hint && <span className="ring-hint cap">{hint}</span>}
      </div>
      <canvas ref={lens} className="lens" aria-hidden="true" hidden />
    </div>
  )
}

/** True once nothing has moved for a while and nothing is in use: then only the photo is left to look at. */
function useQuiet(root: RefObject<HTMLElement | null>, on: boolean): boolean {
  const [quiet, setQuiet] = useState(false)
  useEffect(() => {
    if (!on) return
    let timer = 0
    const inUse = () => {
      const hover = window.matchMedia('(hover: hover)').matches ? ', .app button:hover, .app input:hover' : ''
      return document.querySelector(`:popover-open, .shortcuts, .app :focus-visible${hover}`) !== null || !root.current
    }
    const rest = () => (inUse() ? stir() : setQuiet(true))
    const stir = () => {
      setQuiet(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(rest, QUIET_MS)
    }
    stir()
    // iPhones drop a tap during which something appears: a finger on a button wakes the rest with its click.
    const onEvent = (e: Event) => {
      const tapping = e instanceof PointerEvent && e.type !== 'click' && e.pointerType === 'touch' && (e.target as Element).closest('button')
      if (!tapping) stir()
    }
    const events = ['pointermove', 'pointerdown', 'click', 'keydown', 'wheel', 'focusin'] as const
    for (const type of events) window.addEventListener(type, onEvent, { passive: true })
    return () => {
      window.clearTimeout(timer)
      for (const type of events) window.removeEventListener(type, onEvent)
    }
  }, [on, root])
  return on && quiet
}
