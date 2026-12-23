import { create } from 'zustand'

interface ViewerState {
  /** Heat map of where the result differs, drawn over it. */
  diff: boolean
  /** The blind comparison is running on the selected image. */
  test: boolean
  /** Held Space: the whole photo shows the original. */
  showOriginal: boolean
  shortcutsOpen: boolean
  /** A few images as a grid instead of side by side. */
  grid: boolean
}

export const useViewer = create<ViewerState>()(() => ({
  diff: false,
  test: false,
  showOriginal: false,
  shortcutsOpen: false,
  grid: false,
}))
