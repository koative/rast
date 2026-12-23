import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { openThread, Thread, type ThreadHandlers, type ThreadScene } from './thread'
import './ThreadView.css'

interface Props extends ThreadHandlers {
  scene: ThreadScene
  /** What the ring says as a slider. */
  slider: { label: string; now: number; max: number; text: string }
  /** Next to the ring until it has been touched. */
  hint?: string
  children: ReactNode
}

/** Canvas, ring and loupe of a Thread, with the words around it as children. */
export function ThreadView({ scene, slider, hint, children, ...handlers }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const lens = useRef<HTMLCanvasElement>(null)
  const on = useRef<ThreadHandlers>(handlers)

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
    <div ref={root} className="thread" data-mode={scene.mode} data-original={scene.showOriginal}>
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
