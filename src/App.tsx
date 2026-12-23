import { useEffect, useState } from 'react'
import { fromFileList } from './engine/ingest'
import { LOOKS } from './engine/formats'
import { currentPick, formatVariant } from './state/pick'
import { addFiles, downloadPick, moveSelection, pin, removeImage, setLook, setView, tick, useSession } from './state/session'
import { useSettings } from './state/settings'
import { useViewer } from './state/viewer'
import { DropHint, Notice, Shortcuts } from './ui/Overlays'
import { ingestTransfer, pickFiles } from './ui/pickers'
import { ProDialog } from './ui/ProDialog'
import { Sheet } from './ui/Sheet'
import { Stage } from './ui/Stage'
import { Start } from './ui/Start'
import { openThread } from './ui/thread'
import { TopBar } from './ui/TopBar'
import { useSlices } from './ui/useSlices'

/** This page's heading and first lines, read from its HTML before React replaces them: search engines and the app show the same words. */
const wordsOf = (selector: string) => [...document.querySelectorAll(`#root ${selector} .l`)].map((line) => line.textContent)
const TITLE = wordsOf('.say')
const LEAD = wordsOf('.more')

export default function App() {
  const order = useSession((s) => s.order)
  const count = order.length
  // The start page can come back over open images. It leaves again as soon as images come or go.
  const [away, setAway] = useState<readonly string[] | null>(null)
  const start = count === 0 || away === order
  const view = useSession((s) => s.view)
  const grid = useViewer((s) => s.grid)
  const slices = useSlices()
  const dragging = useFileDrop()
  useShortcuts()

  return (
    <div className="app" data-empty={start} data-view={view}>
      <TopBar start={start} onStart={(on) => setAway(on ? order : null)} />
      {start ? <Start title={TITLE} lead={LEAD} /> : view === 'grid' && (grid || count > slices) ? <Sheet /> : <Stage />}
      {dragging && <DropHint />}
      <Shortcuts />
      <Notice />
      <ProDialog />
    </div>
  )
}

/** Files or folders dropped anywhere on the window, and images pasted from the clipboard. */
function useFileDrop(): boolean {
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    let depth = 0
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth++
      setDragging(true)
    }
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = 'copy'
    }
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDragging(false)
      ingestTransfer(e.dataTransfer!)
    }
    const onPaste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files
      if (!files || files.length === 0) return
      e.preventDefault()
      void fromFileList(files).then(addFiles)
    }
    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('paste', onPaste)
    }
  }, [])
  return dragging
}

function useShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Keys can target the window itself (no element); treat that like the page body.
      const target = e.target instanceof Element ? e.target : document.body
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        pickFiles(e.shiftKey)
        return
      }
      if (mod && e.key.toLowerCase() === 'a' && document.querySelector('.sheet')) {
        e.preventDefault()
        tick(useSession.getState().order)
        return
      }
      // Inside a menu or panel the keys belong to it, not to the photo behind.
      if (mod || e.altKey || target.closest('[popover], dialog')) return

      const session = useSession.getState()
      // Behind the start page the images are out of sight, and out of reach of the keys.
      const image = session.selectedId && !document.querySelector('.start') ? session.images[session.selectedId] : null
      const settings = useSettings.getState()

      // The start page scrolls with these keys, unless the ring has the focus.
      const thread = image || target.closest('.ring') ? openThread.current : null
      const formats = image ? settings.enabled.flatMap((f) => formatVariant(image, f, settings) ?? []).filter((v) => v.status === 'done') : []
      switch (e.key) {
        case 'ArrowDown':
        case 'ArrowUp':
          if (!thread) return
          e.preventDefault()
          thread.nudge(e.key === 'ArrowDown' ? 1 : -1, e.repeat)
          break
        case 'Home':
        case 'End':
          if (!thread) return
          e.preventDefault()
          thread.toEnd(e.key === 'End' ? 1 : -1)
          break
        case 'ArrowRight':
        case 'ArrowLeft':
          if (!image || session.view === 'grid') return
          e.preventDefault()
          moveSelection(e.key === 'ArrowRight' ? 1 : -1)
          break
        case 'f': {
          if (!image || formats.length === 0) return
          const index = formats.findIndex((v) => v.key === currentPick(image, settings))
          pin(image.id, formats[(index + 1) % formats.length].key)
          break
        }
        case ' ':
          if (!image || e.repeat || target.closest('button')) return
          e.preventDefault()
          useViewer.setState({ showOriginal: true })
          break
        case 'z':
          thread?.zoom()
          break
        case 'x':
          useViewer.setState((s) => ({ diff: !s.diff }))
          break
        case 't':
          if (image && session.view === 'stage') useViewer.setState((s) => ({ test: !s.test }))
          break
        case '1':
        case '2':
        case '3':
          if (image) setLook(LOOKS[Number(e.key) - 1].id)
          break
        case 'g':
          if (image) setView('grid')
          break
        case 'e':
          setView('stage')
          break
        case 'd': {
          if (image) downloadPick(image.id)
          break
        }
        case 'Backspace':
        case 'Delete':
          // Side by side none of the photos is marked as the one it would take.
          if (image && session.view === 'stage') removeImage(image.id)
          break
        case '?':
          useViewer.setState((s) => ({ shortcutsOpen: !s.shortcutsOpen }))
          break
        case 'Escape':
          // An open menu takes this one: the browser closes it.
          if (document.querySelector(':popover-open')) return
          if (useViewer.getState().shortcutsOpen) useViewer.setState({ shortcutsOpen: false })
          else if (session.view === 'grid') tick([])
          else if (session.order.length > 1) setView('grid')
          break
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') useViewer.setState({ showOriginal: false })
    }
    const onBlur = () => useViewer.setState({ showOriginal: false })
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])
}
