import { useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { ChevronDown } from 'lucide-react'
import { FORMATS, KEEP_NAME, outputPath, renamed, type FormatId } from '../engine/formats'
import { PRESETS, type Preset } from '../state/presets'
import { currentPick } from '../state/pick'
import { applyEnabledFormats, applyPreset, setLimits, useSession } from '../state/session'
import { useSettings, type SettingsState } from '../state/settings'
import { formatName, limitText } from './format'
import { Menu } from './Menu'
import './OutputMenu.css'

const EDGES = [1280, 1600, 1920, 2560]
/** Of 1000 bytes: a file under this limit is under it however a form counts. */
const KB = 1000
const LIMITS = [100 * KB, 200 * KB, 500 * KB]
const WIDTHS = [480, 640, 960, 1280, 1920, 2560]
const NAMES = [
  { label: 'Keep', pattern: KEEP_NAME },
  { label: 'Add “-web”', pattern: '{name}-web' },
  { label: 'Number them', pattern: 'image-{n}' },
]

/** One format alone, for whoever knows what they need. */
const ALONE: readonly FormatId[] = ['jpeg', 'webp', 'avif']
const ALL = FORMATS.filter((f) => f.defaultEnabled).map((f) => f.id)

const inForce = (p: Preset, now: SettingsState) =>
  (['look', 'maxEdge', 'maxBytes'] as const).every((key) => p[key] === now[key]) && (['enabled', 'widths'] as const).every((key) => `${[...p[key]].sort()}` === `${[...now[key]].sort()}`)

/** Everything about the files that come out. What most people need comes first, the rest is folded away. */
export function OutputMenu({ anchor }: { anchor: RefObject<HTMLElement | null> }) {
  const settings = useSettings()
  const { enabled, maxEdge, maxBytes, widths, setWidths } = settings
  return (
    <Menu id="output-menu" anchor={anchor} label="Format and size" role="dialog" className="output">
      <Section title="Save as">
        <div className="chips">
          <button type="button" className="chip" aria-pressed={enabled.length > 1} onClick={() => enabled.length === 1 && applyEnabledFormats(ALL)}>
            Smallest
          </button>
          {ALONE.map((id) => (
            <button key={id} type="button" className="chip" aria-pressed={enabled.length === 1 && enabled[0] === id} onClick={() => applyEnabledFormats([id])}>
              {formatName(id)}
            </button>
          ))}
        </div>
        {enabled.length > 1 && <p className="output-hint">Tries every format that suits an image and keeps the lightest file. A JPG or HEIC is not tried as PNG, which only makes it larger.</p>}
      </Section>
      <Section title="File size limit">
        <Choice
          options={LIMITS}
          value={maxBytes}
          none="None"
          unit="KB"
          scale={KB}
          max={100_000}
          format={limitText}
          onChange={(value) => setLimits({ maxBytes: value, maxEdge })}
        />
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
      <details className="output-more">
        <summary>
          Presets, web sizes, file names <ChevronDown className="caret" aria-hidden="true" />
        </summary>
        <Section title="Presets">
          <div className="output-presets">
            {PRESETS.map((p) => (
              <button key={p.id} type="button" className="chip output-preset" aria-pressed={inForce(p, settings)} onClick={() => applyPreset(p.id)}>
                <span>{p.label}</span>
                <span className="output-hint">{p.hint}</span>
              </button>
            ))}
          </div>
        </Section>
        <Section title="Web sizes">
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
              ? 'Downloads hold every width the image is large enough for, one JPG or PNG at full size for old browsers, and the HTML that serves the right one.'
              : 'Pick widths to also get smaller copies for phones and tablets.'}
          </p>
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
        <Section title="File names">
          <Names />
        </Section>
      </details>
      <button type="button" className="go output-done" popoverTarget="output-menu" popoverTargetAction="hide">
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
