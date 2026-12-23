import { useRef, type ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, FolderOpen, ImagePlus, Plus, Trash2 } from 'lucide-react'
import { NAME } from '../brand'
import { clearAll, moveSelection, setView, tick, useSession } from '../state/session'
import { useViewer } from '../state/viewer'
import { offerPro, usePro } from '../pro/pro'
import { selling } from '../pro/shop'
import { dimensions } from './format'
import { LogoMark } from './Logo'
import { Menu } from './Menu'
import { OutputMenu } from './OutputMenu'
import { pickFiles, touchOnly } from './pickers'
import { useSlices } from './useSlices'
import './TopBar.css'

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = IS_MAC ? '⌘' : 'Ctrl+'

/** `start`: the start page is on screen, with or without images behind it. */
export function TopBar({ start, onStart }: { start: boolean; onStart: (start: boolean) => void }) {
  const count = useSession((s) => s.order.length)
  const view = useSession((s) => s.view)
  const image = useSession((s) => (s.selectedId ? s.images[s.selectedId] : null))
  const grid = useViewer((s) => s.grid)
  const slices = useSlices()
  return (
    <header className="topbar">
      <button
        type="button"
        className="brand cap"
        title="Start page. Your images stay open."
        aria-label={`${NAME}, start page`}
        onClick={() => {
          onStart(true)
          window.scrollTo(0, 0)
        }}
      >
        <LogoMark />
        <span>{NAME}</span>
      </button>
      {start ? (
        <nav className="nav">
          <a className={count > 0 ? 'cap long' : 'cap'} href="#how">
            How it works
          </a>
          <PriceLink />
          {count > 0 && (
            <button type="button" className="go" onClick={() => onStart(false)}>
              Back to {count} {count === 1 ? 'image' : 'images'}
            </button>
          )}
        </nav>
      ) : (
        <div className="nav">
          {view === 'stage' && image && (
            <div className="seg">
              {count > 1 && (
                <button type="button" className="cap" aria-label="Previous image" title="Previous image (←)" onClick={() => moveSelection(-1)}>
                  <ChevronLeft />
                </button>
              )}
              <span className="name cap">
                <span>{image.name}</span> <small className="num">{dimensions(image)}</small>
              </span>
              {count > 1 && (
                <button type="button" className="cap" aria-label="Next image" title="Next image (→)" onClick={() => moveSelection(1)}>
                  <ChevronRight />
                </button>
              )}
            </div>
          )}
          {view === 'stage' && count > 1 && (
            <button type="button" className="cap num" title="All images (Esc)" onClick={() => setView('grid')}>
              All {count}
            </button>
          )}
          {view === 'grid' && count > 1 && count <= slices && (
            <button
              type="button"
              className="cap"
              title={grid ? undefined : 'A grid, where you can choose some of them'}
              onClick={() => {
                // Side by side nothing shows which ones are ticked.
                tick([])
                useViewer.setState({ grid: !grid })
              }}
            >
              {grid ? 'Side by side' : 'Grid'}
            </button>
          )}
          <OutputButton />
          <AddButton />
        </div>
      )}
    </header>
  )
}

/** The price for visitors, the licence for those who have paid. */
function PriceLink() {
  const licensed = usePro((s) => s.licence !== null)
  if (!selling()) return null
  return licensed ? (
    <button type="button" className="cap" onClick={() => offerPro()}>
      Pro
    </button>
  ) : (
    <a className="cap" href={`${import.meta.env.BASE_URL}pricing/`}>
      Pricing
    </a>
  )
}

function OutputButton() {
  const anchor = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={anchor} type="button" className="cap" popoverTarget="output-menu" aria-label="Format and size">
        <span className="long">Format and size</span>
        <span className="short">Format</span>
      </button>
      <OutputMenu anchor={anchor} />
    </>
  )
}

function AddButton() {
  const anchor = useRef<HTMLButtonElement>(null)
  const item = (icon: ReactNode, label: string, hint: string, act: () => void) => (
    <button
      type="button"
      role="menuitem"
      className="menu-item"
      onClick={(e) => {
        e.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover()
        act()
      }}
    >
      {icon} {label} <kbd className="hint">{hint}</kbd>
    </button>
  )
  return (
    <>
      <button ref={anchor} type="button" className="cap" popoverTarget="add-menu" aria-label="Add images">
        <Plus className="short" />
        <span className="long">Add images</span>
        <ChevronDown className="caret long" />
      </button>
      <Menu id="add-menu" anchor={anchor} label="Add images">
        {item(<ImagePlus />, 'Choose images…', `${MOD}O`, () => pickFiles(false))}
        {!touchOnly() && item(<FolderOpen />, 'Choose a folder…', `⇧${MOD}O`, () => pickFiles(true))}
        <div className="menu-sep" />
        {item(<Trash2 />, 'Remove all images', '', clearAll)}
      </Menu>
    </>
  )
}
