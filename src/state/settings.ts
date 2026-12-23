import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { FORMATS, KEEP_NAME, LOOKS, type FormatId, type LookId, type Resize } from '../engine/formats'
import type { ExportContent, ExportDestination } from './types'

export interface SettingsState {
  enabled: FormatId[]
  /** The visual target results are picked at. */
  look: LookId
  /** Largest file allowed; null = none, and results are solved for the looks instead. */
  maxBytes: number | null
  /** Longest edge of the results; null keeps the source size. */
  maxEdge: number | null
  /** Extra widths each export writes; [] = none. */
  widths: number[]
  /** How exported files are called: see renamed(). */
  names: string
  exportContent: ExportContent
  exportDestination: ExportDestination
  setWidths: (widths: number[]) => void
  setNames: (names: string) => void
  setExportContent: (content: ExportContent) => void
  setExportDestination: (destination: ExportDestination) => void
}

/** Search pages such as png-to-avif open on their own formats and limits, and remember their settings apart from the start page. */
const page = typeof document === 'undefined' ? undefined : document.getElementById('root')?.dataset
const pageFormats = page?.formats?.split(' ')
/** Each search page keeps its own settings and images: its formats would throw away the start page's results. */
export const storageName = (name: string) => (page?.page ? `${name}.${page.page}` : name)

const DEFAULT_ENABLED = FORMATS.filter((f) => (pageFormats ? pageFormats.includes(f.id) : f.defaultEnabled)).map((f) => f.id)

const isSize = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0
/** A saved limit; null is one the user removed, so only a missing one gets the page's own. */
const limitOf = (saved: unknown, own: number | null) => (saved === undefined ? own : isSize(saved) ? saved : null)

/** Settings saved by any earlier version over the current defaults; values that make no sense fall back. */
export function mergeSettings(persisted: unknown, current: SettingsState): SettingsState {
  const p = (persisted ?? {}) as Partial<SettingsState>
  const enabled = (p.enabled ?? current.enabled).filter((id) => FORMATS.some((f) => f.id === id))
  return {
    ...current,
    ...p,
    enabled: enabled.length > 0 ? enabled : DEFAULT_ENABLED,
    look: LOOKS.some((l) => l.id === p.look) ? p.look! : current.look,
    maxBytes: limitOf(p.maxBytes, current.maxBytes),
    maxEdge: limitOf(p.maxEdge, current.maxEdge),
    widths: Array.isArray(p.widths) ? p.widths.filter(isSize) : [],
    names: typeof p.names === 'string' && p.names.trim() !== '' ? p.names : KEEP_NAME,
  }
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      enabled: DEFAULT_ENABLED,
      look: 'stare',
      maxBytes: Number(page?.maxBytes) || null,
      maxEdge: Number(page?.maxEdge) || null,
      widths: [],
      names: KEEP_NAME,
      exportContent: 'picks',
      exportDestination: 'zip',
      setWidths: (widths) => set({ widths }),
      setNames: (names) => set({ names: names.trim() || KEEP_NAME }),
      setExportContent: (exportContent) => set({ exportContent }),
      setExportDestination: (exportDestination) => set({ exportDestination }),
    }),
    {
      // Predates the renames; changing it would reset settings already saved in browsers.
      name: storageName('rastero.settings'),
      version: 1,
      merge: mergeSettings,
    },
  ),
)

/** The size every image of the session is worked on at. */
export function resizeSetting(): Resize {
  const { maxEdge } = useSettings.getState()
  return maxEdge === null ? null : { maxEdge }
}
