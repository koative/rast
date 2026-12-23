/** Where a photo is looked at: how large, and which part. 0 is its left or top edge, 1 its right or bottom. */
export interface Spot {
  x: number
  y: number
  zoom: number
}
interface Size {
  width: number
  height: number
}

/** 1 is one image pixel per screen pixel. */
export const MOST = 8

const between = (low: number, n: number, high: number) => Math.min(high, Math.max(low, n))
/** Way the photo can move along one side; 0 when all of it is in view. */
const slack = (photo: number, pane: number) => Math.max(0, photo - pane)

/** The spot after dragging by `dx`, `dy`. `full` is the photo at zoom 1, in the same units as the pane. */
export function moved(spot: Spot, dx: number, dy: number, pane: Size, full: Size): Spot {
  const along = (at: number, d: number, photo: number, size: number) => {
    const way = slack(photo * spot.zoom, size)
    return way === 0 ? at : between(0, at - d / way, 1)
  }
  return { ...spot, x: along(spot.x, dx, full.width, pane.width), y: along(spot.y, dy, full.height, pane.height) }
}

/** The spot at another zoom, with what lies under `at` (from the pane's corner) staying there. */
export function zoomed(spot: Spot, zoom: number, at: { x: number; y: number }, pane: Size, full: Size): Spot {
  const least = Math.min(1, pane.width / full.width, pane.height / full.height)
  const next = between(least, zoom, MOST)
  const along = (from: number, point: number, photo: number, size: number) => {
    const [was, will] = [photo * spot.zoom, photo * next]
    // While all of it is in view the photo sits in the middle.
    const left = was > size ? (size - was) * from : (size - was) / 2
    const way = slack(will, size)
    return way === 0 ? from : between(0, (((point - left) / was) * will - point) / way, 1)
  }
  return { x: along(spot.x, at.x, full.width, pane.width), y: along(spot.y, at.y, full.height, pane.height), zoom: next }
}
