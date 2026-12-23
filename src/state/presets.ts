import { FORMATS, type FormatId, type LookId } from '../engine/formats'

export type PresetId = 'web' | 'hero' | 'shop' | 'thumb' | 'email' | 'original'

/** What a preset sets; everything else stays as the user left it. */
export interface PresetSettings {
  enabled: FormatId[]
  look: LookId
  maxEdge: number | null
  maxBytes: number | null
  widths: number[]
}

export interface Preset extends PresetSettings {
  id: PresetId
  label: string
  hint: string
}

export const PRESETS: readonly Preset[] = [
  {
    id: 'web',
    label: 'Web page',
    hint: 'Images inside a page: no visible difference, sharp on large screens',
    look: 'stare',
    enabled: ['avif', 'webp', 'jpeg'],
    maxEdge: 2560,
    maxBytes: null,
    widths: [],
  },
  {
    id: 'hero',
    label: 'Hero image',
    hint: 'The big picture at the top: highest quality, in sizes for phones to desktops',
    look: 'flicker',
    enabled: ['avif', 'webp', 'jpeg'],
    maxEdge: 3840,
    maxBytes: null,
    widths: [960, 1920, 2880],
  },
  {
    id: 'shop',
    label: 'Product photo',
    hint: 'Formats shops and marketplaces accept, large enough to zoom into',
    look: 'stare',
    enabled: ['webp', 'jpeg'],
    maxEdge: 2048,
    maxBytes: null,
    widths: [],
  },
  {
    id: 'thumb',
    label: 'Thumbnail',
    hint: 'Small previews in lists and grids, where every byte counts',
    look: 'glance',
    enabled: ['avif', 'webp', 'jpeg'],
    maxEdge: 480,
    maxBytes: null,
    widths: [],
  },
  {
    id: 'email',
    label: 'Email',
    hint: 'Opens in every mail app and stays under 500 KB per image',
    look: 'stare',
    enabled: ['jpeg', 'png-lossy'],
    maxEdge: 1600,
    maxBytes: 500 * 1024,
    widths: [],
  },
  {
    id: 'original',
    label: 'Full size',
    hint: 'Keeps every pixel, with no size limit',
    look: 'stare',
    enabled: FORMATS.filter((f) => f.defaultEnabled).map((f) => f.id),
    maxEdge: null,
    maxBytes: null,
    widths: [],
  },
]
