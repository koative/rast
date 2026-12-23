import { useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { FORMATS, KEEP_NAME, outputPath, renamed } from '../engine/formats'
import { PRESETS } from '../state/presets'
import { currentPick } from '../state/pick'
import { applyEnabledFormats, applyPreset, setLimits, useSession } from '../state/session'
import { useSettings } from '../state/settings'
import { formatName } from './format'
import { Menu } from './Menu'
import './OutputMenu.css'

const EDGES = [1280, 1920, 2560]
const KB = 1024
const LIMITS = [100 * KB, 200 * KB, 500 * KB]
const WIDTHS = [480, 640, 960, 1280, 1920, 2560]
const NAMES = [
  { label: 'Keep', pattern: KEEP_NAME },
  { label: 'Add “-web”', pattern: '{name}-web' },
  { label: 'Number them', pattern: 'image-{n}' },
]

/** Everything about the files that come out: formats, dimensions, a size ceiling, responsive widths. */
export function OutputMenu({ anchor }: { anchor: RefObject<HTMLElement | null> }) {
  const { enabled, maxEdge, maxBytes, widths, setWidths } = useSettings()
  return (
    <Menu id="output-menu" anchor={anchor} label="Output" role="dialog" className="output">
      <Section title="Start from">
        <div className="output-presets">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" className="chip output-preset" onClick={() => applyPreset(p.id)}>
              <span>{p.label}</span>
              <span className="output-hint">{p.hint}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Formats to compare">
        <div className="chips">
          {FORMATS.map((f) => {
            const on = enabled.includes(f.id)
            return (
              <button
                key={f.id}
                type="button"
                className="chip"
                aria-pressed={on}
                disabled={on && enabled.length === 1}
                onClick={() => applyEnabledFormats(on ? enabled.filter((id) => id !== f.id) : [...enabled, f.id])}
              >
                {formatName(f.id)}
              </button>
            )
          })}
        </div>
        {enabled.includes('jxl') && <p className="output-hint">JPEG XL is slow to make, and many browsers can’t show it yet.</p>}
      </Section>
      <Section title="Longest side">
        <Choice
          options={EDGES}
          value={maxEdge}
          none="Keep"
          unit="px"
          scale={1}
          max={16_384}
          format={(v) => `${v}`}
          onChange={(value) => setLimits({ maxEdge: value, maxBytes })}
        />
      </Section>
      <Section title="File size limit">
        <Choice
          options={LIMITS}
          value={maxBytes}
          none="None"
          unit="KB"
          scale={KB}
          max={100_000}
          format={(v) => `${Math.round(v / KB)} KB`}
          onChange={(value) => setLimits({ maxBytes: value, maxEdge })}
        />
        {maxBytes !== null && <p className="output-hint">Each image gets the best look that fits, instead of the smallest file.</p>}
      </Section>
      <Section title="Responsive widths">
        <div className="chips">
          {[...new Set([...WIDTHS, ...widths])].sort((a, b) => a - b).map((w) => (
            <button
              key={w}
              type="button"
              className="chip num"
              aria-pressed={widths.includes(w)}
              onClick={() => setWidths(widths.includes(w) ? widths.filter((x) => x !== w) : [...widths, w].sort((a, b) => a - b))}
            >
              {w}
            </button>
          ))}
        </div>
        <p className="output-hint">
          {widths.length > 0
            ? 'Downloads include every width, plus the HTML that serves the right one.'
            : 'Pick widths to also export smaller copies for phones and tablets.'}
        </p>
      </Section>
      <Section title="File names">
        <Names />
      </Section>
      <button type="button" className="go output-done short" popoverTarget="output-menu" popoverTargetAction="hide">
        Done
      </button>
    </Menu>
  )
}

/** How the files are called, with the first image as the example. */
function Names() {
  const settings = useSettings()
  const { names, setNames, enabled } = settings
  const first = useSession((s) => (s.order.length > 0 ? s.images[s.order[0]] : null))
  const count = useSession((s) => s.order.length)
  const [text, setText] = useState<string | null>(null)
  const name = first?.name ?? 'photo.jpg'
  const spec = first && first.variants[currentPick(first, settings) ?? '']?.spec
  const example = outputPath(renamed(name, text?.trim() || names, 1, count), spec ?? { format: enabled[0], goal: { kind: 'lossless' } })
  const submit = () => {
    if (text !== null) setNames(text)
    setText(null)
  }
  return (
    <>
      <div className="chips">
        {NAMES.map(({ label, pattern }) => (
          <button key={pattern} type="button" className="chip" aria-pressed={names === pattern} onClick={() => setNames(pattern)}>
            {label}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <label className="field output-names">
          <input type="text" maxLength={120} spellCheck={false} autoComplete="off" value={text ?? names} aria-label="Pattern for file names" onChange={(e) => setText(e.currentTarget.value)} onBlur={submit} />
        </label>
      </form>
      <p className="output-hint">
        {'{name}'} is the old name, {'{n}'} a number. {name} becomes {example}.
      </p>
    </>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="output-section">
      <h2>{title}</h2>
      {children}
    </section>
  )
}

/** Common values one click away, and a field for any other. */
function Choice({
  options,
  value,
  none,
  unit,
  scale,
  max,
  format,
  onChange,
}: {
  options: number[]
  value: number | null
  none: string
  unit: string
  /** Stored value per unit typed. */
  scale: number
  max: number
  format: (value: number) => string
  onChange: (value: number | null) => void
}) {
  const custom = value !== null && !options.includes(value)
  const own = custom ? String(value / scale) : ''
  const [text, setText] = useState(own)
  // A preset or another choice can change the value while the panel is open.
  const [shown, setShown] = useState(own)
  if (shown !== own) {
    setShown(own)
    setText(own)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const n = Math.round(Number(text))
    if (text !== '' && n >= 1) onChange(Math.min(max, n) * scale)
  }
  return (
    <div className="chips">
      <button type="button" className="chip" aria-pressed={value === null} onClick={() => onChange(null)}>
        {none}
      </button>
      {options.map((o) => (
        <button key={o} type="button" className="chip num" aria-pressed={o === value} onClick={() => onChange(o)}>
          {format(o)}
        </button>
      ))}
      <form onSubmit={submit}>
        <label className="field" data-on={custom}>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={max}
            placeholder="Other"
            value={text}
            aria-label={`Other value in ${unit}`}
            onChange={(e) => setText(e.currentTarget.value)}
            onBlur={submit}
          />
          <span>{unit}</span>
        </label>
      </form>
    </div>
  )
}
