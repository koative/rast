import { useRef, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { getFormat, LOOKS } from '../engine/formats'
import { canSaveToDirectory } from '../engine/export'
import { formatBytes } from '../engine/format-bytes'
import { autoPick, currentPick, currentSpec, goalKey, pickBytes } from '../state/pick'
import { applyToAll, pickSmallest, runExport, setLimits, useSession } from '../state/session'
import { useSettings } from '../state/settings'
import type { ExportContent, ImageEntry } from '../state/types'
import { formatName } from './format'
import { Menu } from './Menu'
import { useProgress } from './useProgress'
import './Bar.css'

/** The bottom edge while several images are open: what every format and look would weigh, and all the files. */
export function FolderBar({ ids, children }: { ids: readonly string[]; children?: ReactNode }) {
  return (
    <div className="bar">
      <Totals ids={ids} />
      <div className="tools ends">
        {children}
        <ExportButton ids={ids} />
      </div>
    </div>
  )
}

/** Stands where the looks were: with a byte limit every image gets the best look that fits. */
export function LimitNote({ maxBytes }: { maxBytes: number }) {
  return (
    <div className="choice limit">
      <button type="button" className="cap" title="Back to a look instead of a size" onClick={() => setLimits({ maxBytes: null })}>
        Up to {formatBytes(maxBytes)} each. <u>Remove</u>
      </button>
    </div>
  )
}

/** The whole choice in one table: a row per look, a column per format, each with what these images would weigh together. */
function Totals({ ids }: { ids: readonly string[] }) {
  const images = useSession((s) => s.images)
  const settings = useSettings()
  const readable = ids.map((id) => images[id]).filter((image) => image.status !== 'error')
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
  /** `short` of these images have no file in that format that is good enough: theirs is the closest one. */
  const cell = (key: string, on: boolean, bytes: number | null, short: number, said: string, choose: () => void, span?: number) => (
    <td key={key} rowSpan={span}>
      <button type="button" className="num" aria-pressed={on} aria-label={`${said}, ${bytes === null ? 'still measuring' : formatBytes(bytes)}${short > 0 ? `, ${short} of ${readable.length} fall short` : ''}`} title={short > 0 ? `${short} of ${readable.length} can’t reach that in this format` : undefined} disabled={bytes === null} onClick={choose}>
        {bytes === null ? '…' : formatBytes(bytes)}
        {bytes !== null && short > 0 && <small> {short} short</small>}
      </button>
    </td>
  )

  return (
    <div className="totals-scroll">
      <table className="totals">
        <thead>
          <tr>
            <td>{settings.maxBytes !== null && <LimitNote maxBytes={settings.maxBytes} />}</td>
            <th scope="col" title="The smallest format for each image">
              Best mix
            </th>
            {settings.enabled.map((format) => (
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
            const name = row?.label ?? 'Within the limit'
            // The smallest is only known once every format has answered.
            const smallest = total((image) => {
              const waiting = settings.enabled.some((format) => ['queued', 'encoding'].includes(image.variants[goalKey(format, at)]?.status ?? 'queued'))
              return waiting ? null : pickBytes(image, autoPick(image, at))
            })
            const isSmallest = readable.every((image) =>
              look === settings.look ? image.pinned === null : image.pinned !== null && image.pinned === autoPick(image, at),
            )
            return (
              <tr key={look}>
                <th scope="row" title={row?.means}>
                  {name} {row && <small className="num">{row.score}</small>}
                </th>
                {cell('mix', readable.length > 0 && isSmallest, smallest, 0, `Smallest format for each image, ${name}`, () => pickSmallest(ids, look))}
                {settings.enabled.map((format) => {
                  const lossless = getFormat(format).quality === null
                  if (lossless && i > 0) return null
                  const key = goalKey(format, at)
                  // Images that would lose their transparency keep the file they have.
                  const keeps = (image: ImageEntry) => image.hasAlpha && !getFormat(format).supportsAlpha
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
  const exporting = useSession((s) => s.exporting)
  const count = useProgress(ids).readable
  const all = useSession((s) => s.order.length) === ids.length
  const toFolder = destination === 'folder' && canSaveToDirectory
  const options: Array<{ value: ExportContent; label: string }> = [
    { value: 'picks', label: 'The picked format per image' },
    ...enabled.map((id) => ({ value: id, label: `${formatName(id)} for every image` })),
  ]
  const disabled = exporting !== null
  const row = (on: boolean, label: string, choose: () => void, off = false) => (
    <button key={label} type="button" role="menuitemradio" aria-checked={on} className="menu-item" disabled={off} onClick={choose}>
      <Check style={{ visibility: on ? 'visible' : 'hidden' }} />
      {label}
    </button>
  )

  return (
    <div className="tools" ref={anchor}>
      <button type="button" className="go num" disabled={disabled} onClick={() => void runExport(all ? undefined : ids)}>
        {exporting ? `Preparing ${exporting.done} of ${exporting.total}` : `${toFolder ? 'Save' : 'Download'} ${all ? 'all ' : ''}${count}`}
      </button>
      <button type="button" className="go go-more" disabled={disabled} popoverTarget="export-menu" aria-label="Download options">
        <ChevronDown />
      </button>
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
      </Menu>
    </div>
  )
}
