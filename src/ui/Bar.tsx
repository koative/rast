import { useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'
import { formatsFor, getFormat, LOOKS } from '../engine/formats'
import { canSaveToDirectory } from '../engine/export'
import { formatBytes } from '../engine/format-bytes'
import { autoPick, currentPick, currentSpec, goalKey, pickBytes, sitsOut, undecided } from '../state/pick'
import { applyToAll, cancelExport, pickSmallest, runExport, setLimits, useSession } from '../state/session'
import { useSettings } from '../state/settings'
import { offerPro, overLimit, usePro } from '../pro/pro'
import { selling, SHOP } from '../pro/shop'
import type { ExportContent, ImageEntry } from '../state/types'
import { formatName, limitText } from './format'
import { Menu } from './Menu'
import { useProgress } from './useProgress'
import { finishedWords, SAME, smaller } from './words'
import './Bar.css'

/** The bottom edge while several images are open: what every format and look would weigh, and all the files. */
export function FolderBar({ ids, children }: { ids: readonly string[]; children?: ReactNode }) {
  const { measured, readable } = useProgress(ids)
  const licence = usePro((s) => s.licence)
  return (
    <div className="bar">
      <Working done={measured} of={readable} />
      <Totals ids={ids} />
      <div className="tools ends">
        <Finished />
        {overLimit(readable, licence) && <p className="cap free">Free downloads take {SHOP.free} images at a time.</p>}
        {children}
        <ExportButton ids={ids} />
      </div>
    </div>
  )
}

/** A line along the top of the bar for as long as files are being made. */
export function Working({ done, of }: { done: number; of: number }) {
  const exporting = useSession((s) => s.exporting)
  const now = exporting ?? { done, total: of }
  return now.done < now.total ? <progress className="working" value={now.done} max={now.total} aria-label="Files made so far" /> : null
}

/** What the last download came to; it stays until the next one. `since`: only downloads made after this appeared. */
export function Finished({ since = false }: { since?: boolean }) {
  const finished = useSession((s) => s.finished)
  const [old] = useState(since ? finished : null)
  return (
    <div className="finished" role="status">
      {finished !== null && finished !== old && (
        <p className="cap num">
          <Check aria-hidden="true" /> {finishedWords(finished)}
          <button type="button" className="cap" aria-label="Close" onClick={() => useSession.setState({ finished: null })}>
            <X />
          </button>
        </p>
      )}
    </div>
  )
}

/** The main action. While it still has files to make it counts them, and can be stopped. */
export function DownloadButton({ children, ...button }: { children: ReactNode; title?: string; disabled?: boolean; onClick: () => void }) {
  const exporting = useSession((s) => s.exporting)
  return (
    <>
      <button type="button" className="go num" {...button} disabled={button.disabled || exporting !== null}>
        {exporting ? `Preparing ${exporting.done} of ${exporting.total}` : children}
      </button>
      {exporting && (
        <button type="button" className="go go-more" onClick={cancelExport}>
          Cancel
        </button>
      )}
    </>
  )
}

/** Stands where the looks were: with a byte limit no image weighs more than that. */
export function LimitNote({ maxBytes }: { maxBytes: number }) {
  return (
    <div className="choice limit">
      <button type="button" className="cap" title="Back to a look instead of a size" onClick={() => setLimits({ maxBytes: null })}>
        Up to {limitText(maxBytes)} each. <u>Remove</u>
      </button>
    </div>
  )
}

/**
 * How closely will people look? A row per look with what these images would weigh together. On request a column per
 * format next to it: the whole choice in one table.
 */
function Totals({ ids }: { ids: readonly string[] }) {
  const images = useSession((s) => s.images)
  const settings = useSettings()
  const [asked, setAsked] = useState(false)
  const readable = ids.map((id) => images[id]).filter((image) => image.status !== 'error')
  // Formats at least one of them is made in. One alone has nothing to be compared with.
  const formats = settings.enabled.filter((format) => readable.some((image) => formatsFor(settings.enabled, image).includes(format)))
  const compare = asked && formats.length > 1
  const rows = settings.maxBytes === null ? LOOKS : [null]
  const total = (bytes: (image: ImageEntry) => number | null | undefined) => {
    let sum = 0
    for (const image of readable) {
      const size = bytes(image)
      if (size == null) return null
      sum += size
    }
    return readable.length > 0 ? sum : null
  }
  const before = total((image) => image.bytes)!
  /** `short` of these images have no file in that format that is good enough: theirs is the closest one. */
  const cell = (key: string, on: boolean, bytes: number | null, short: number, said: string, choose: () => void, span?: number) => (
    <td key={key} rowSpan={span}>
      <button type="button" className="num" aria-pressed={on} aria-label={`${said}, ${bytes === null ? 'still measuring' : formatBytes(bytes)}${short > 0 ? `, ${short} of ${readable.length} fall short` : ''}`} title={short > 0 ? `${short} of ${readable.length} can’t reach that in this format` : undefined} disabled={bytes === null} onClick={choose}>
        {bytes === null ? '…' : formatBytes(bytes)}
        {bytes !== null && short > 0 && <small> {short} miss it</small>}
        {bytes !== null && !compare && <small> {smaller(before, bytes)}</small>}
      </button>
    </td>
  )

  return (
    <div className="totals-scroll">
      <table className="totals">
        <thead>
          <tr>
            <td>
              {formats.length > 1 && (
                <button type="button" className="cap" aria-expanded={asked} onClick={() => setAsked(!asked)}>
                  Compare formats <ChevronDown className="caret" aria-hidden="true" />
                </button>
              )}
            </td>
            <th scope="col" title="The smallest format for each image">
              {compare && 'Smallest'}
            </th>
            {compare &&
              formats.map((format) => (
                <th key={format} scope="col">
                  {formatName(format)}
                </th>
              ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const look = row?.id ?? settings.look
            const at = { ...settings, look }
            const name = row?.label ?? 'within the limit'
            // The smallest is only known once every format has answered.
            const smallest = total((image) => (undecided(image, at) ? null : pickBytes(image, autoPick(image, at))))
            const isSmallest = readable.every((image) =>
              look === settings.look ? image.pinned === null : image.pinned !== null && image.pinned === autoPick(image, at),
            )
            return (
              <tr key={look}>
                <th scope="row" title={row?.means}>
                  {row ? (
                    <>
                      {row.label} <small className="long">{SAME[row.id]}</small>
                    </>
                  ) : (
                    <LimitNote maxBytes={settings.maxBytes!} />
                  )}
                </th>
                {cell('mix', readable.length > 0 && isSmallest, smallest, 0, `Smallest format for each image, ${name}`, () => pickSmallest(ids, look))}
                {compare && formats.map((format) => {
                  const lossless = getFormat(format).quality === null
                  if (lossless && i > 0) return null
                  const key = goalKey(format, at)
                  // Images it does not suit keep the file they have.
                  const keeps = (image: ImageEntry) => sitsOut(image, format, at)
                  const takers = readable.filter((image) => !keeps(image))
                  return cell(
                    format,
                    takers.length > 0 && takers.every((image) => image.pinned === key),
                    total((image) => pickBytes(image, keeps(image) ? currentPick(image, settings) : key)),
                    takers.filter((image) => image.variants[key]?.met === false).length,
                    `${formatName(format)}${lossless ? '' : `, ${name}`}`,
                    () => applyToAll(currentSpec(format, at), ids),
                    lossless ? rows.length : undefined,
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Download everything, with its options menu opening upward. */
function ExportButton({ ids }: { ids: readonly string[] }) {
  const anchor = useRef<HTMLDivElement>(null)
  const enabled = useSettings((s) => s.enabled)
  const content = useSettings((s) => s.exportContent)
  const destination = useSettings((s) => s.exportDestination)
  const exporting = useSession((s) => s.exporting !== null)
  const count = useProgress(ids).readable
  const all = useSession((s) => s.order.length) === ids.length
  const licence = usePro((s) => s.licence)
  const toFolder = destination === 'folder' && canSaveToDirectory
  const options: Array<{ value: ExportContent; label: string }> = [
    { value: 'picks', label: 'The file chosen for each image' },
    ...enabled.map((id) => ({ value: id, label: `${formatName(id)} for every image` })),
  ]
  const row = (on: boolean, label: string, choose: () => void, off = false) => (
    <button key={label} type="button" role="menuitemradio" aria-checked={on} className="menu-item" disabled={off} onClick={choose}>
      <Check style={{ visibility: on ? 'visible' : 'hidden' }} />
      {label}
    </button>
  )

  return (
    <div className="tools" ref={anchor}>
      <DownloadButton onClick={() => void runExport(all ? undefined : ids)}>
        {toFolder ? 'Save' : 'Download'} {all && 'all '}
        {count}
        {overLimit(count, licence) && <small>Pro</small>}
      </DownloadButton>
      {!exporting && (
        <button type="button" className="go go-more" popoverTarget="export-menu" aria-label="Download options">
          <ChevronDown />
        </button>
      )}
      <Menu id="export-menu" anchor={anchor} label="Download options" placement="above">
        <div className="menu-label">Download</div>
        {options.map((o) => row(content === o.value, o.label, () => useSettings.getState().setExportContent(o.value)))}
        <div className="menu-sep" />
        <div className="menu-label">Save as</div>
        {row(!toFolder, 'ZIP file', () => useSettings.getState().setExportDestination('zip'))}
        {row(toFolder, 'Folder on this computer', () => useSettings.getState().setExportDestination('folder'), !canSaveToDirectory)}
        {!canSaveToDirectory && (
          <p className="menu-note">Writing into a folder needs Chrome or Edge on desktop. The ZIP keeps your folder structure.</p>
        )}
        {selling() && (
          <>
            <div className="menu-sep" />
            <button type="button" role="menuitem" className="menu-item" onClick={() => offerPro()}>
              <Check style={{ visibility: licence ? 'visible' : 'hidden' }} />
              {licence ? 'Pro is on' : `Pro: more than ${SHOP.free} images at once`}
            </button>
          </>
        )}
      </Menu>
    </div>
  )
}
