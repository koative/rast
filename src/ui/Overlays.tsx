import { useEffect } from 'react'
import { X } from 'lucide-react'
import { useSession } from '../state/session'
import { useViewer } from '../state/viewer'
import { LICENSES_URL, SOURCE_URL } from './links'
import './Overlays.css'

const NOTICE_MS = 6000

/** One quiet status line (skipped files, export results, errors); replaces itself, fades on its own. */
export function Notice() {
  const notice = useSession((s) => s.notice)
  useEffect(() => {
    if (!notice || notice.stay) return
    const timer = window.setTimeout(() => {
      if (useSession.getState().notice?.id === notice.id) useSession.setState({ notice: null })
    }, NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [notice])

  return (
    <div className="notice-region" role="status" aria-live="polite">
      {notice && (
        <div key={notice.id} className="notice">
          <span>{notice.text}</span>
          {notice.undo && (
            <button
              type="button"
              className="cap"
              onClick={() => {
                // In this order: what the notice could bring back goes with it.
                notice.undo!()
                useSession.setState({ notice: null })
              }}
            >
              Undo
            </button>
          )}
          <button type="button" className="cap" aria-label="Dismiss" onClick={() => useSession.setState({ notice: null })}>
            <X />
          </button>
        </div>
      )}
    </div>
  )
}

/** Shown while files are dragged over the window. */
export function DropHint() {
  return (
    <div className="drop-hint" aria-hidden="true">
      <span>Let go to shrink</span>
    </div>
  )
}

const SHORTCUTS: Array<[string, string]> = [
  ['↓ ↑', 'Smaller or larger; three presses go past where it catches'],
  ['Home / End', 'Original / smallest'],
  ['1 2 3', 'Flickerproof, Stareproof, Glanceproof'],
  ['F', 'Next format'],
  ['Space', 'Hold to see the original'],
  ['Z', '100% / whole photo'],
  ['T', 'Blind test'],
  ['X', 'Show where it differs'],
  ['← →', 'Previous / next image'],
  ['⌘A', 'In the grid: select all'],
  ['Esc', 'All images'],
  ['D', 'Download this image'],
  ['⌫', 'Remove this image'],
  ['⌘O / ⇧⌘O', 'Add images / a folder'],
]

export function Shortcuts() {
  const open = useViewer((s) => s.shortcutsOpen)
  if (!open) return null
  return (
    <div className="shortcuts" role="dialog" aria-label="Keyboard shortcuts">
      <header>
        <h2>Keyboard</h2>
        <button type="button" className="cap" aria-label="Close" onClick={() => useViewer.setState({ shortcutsOpen: false })}>
          <X />
        </button>
      </header>
      <dl>
        {SHORTCUTS.map(([keys, action]) => (
          <div key={keys}>
            <dt>{keys}</dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
      <p className="shortcuts-foot">
        Free software (GPL-3.0) ·{' '}
        <a className="link" href={SOURCE_URL} target="_blank" rel="noreferrer">
          Source
        </a>{' '}
        ·{' '}
        <a className="link" href={LICENSES_URL} target="_blank" rel="noreferrer">
          Licenses
        </a>
      </p>
    </div>
  )
}
