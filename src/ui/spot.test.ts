import { expect, test } from 'bun:test'
import { MOST, moved, zoomed, type Spot } from './spot'

const pane = { width: 700, height: 500 }
const full = { width: 3000, height: 2000 }
/** Which photo pixel lies under a point of the pane. */
const under = ({ x, y, zoom }: Spot, at: { x: number; y: number }) => ({
  x: (at.x - (pane.width - full.width * zoom) * x) / zoom,
  y: (at.y - (pane.height - full.height * zoom) * y) / zoom,
})

test('zooming keeps the detail under the pointer where it is', () => {
  const at = { x: 610, y: 90 }
  const spot = { x: 0.4, y: 0.6, zoom: 1 }
  const closer = zoomed(spot, 3, at, pane, full)
  expect(closer.zoom).toBe(3)
  expect(under(closer, at).x).toBeCloseTo(under(spot, at).x, 6)
  expect(under(closer, at).y).toBeCloseTo(under(spot, at).y, 6)
})

test('zoom ends where the whole photo is in view, and at the most', () => {
  expect(zoomed({ x: 0.5, y: 0.5, zoom: 1 }, 0.01, { x: 0, y: 0 }, pane, full).zoom).toBeCloseTo(700 / 3000)
  expect(zoomed({ x: 0.5, y: 0.5, zoom: 1 }, 99, { x: 0, y: 0 }, pane, full).zoom).toBe(MOST)
  // A photo smaller than its pane never shrinks.
  expect(zoomed({ x: 0.5, y: 0.5, zoom: 1 }, 0.2, { x: 0, y: 0 }, pane, { width: 90, height: 60 }).zoom).toBe(1)
})

test('dragging moves the photo by as many pixels, and stops at its edges', () => {
  const spot = { x: 0.5, y: 0.5, zoom: 2 }
  const at = { x: 100, y: 100 }
  const next = moved(spot, 40, -30, pane, full)
  expect(under(next, at).x).toBeCloseTo(under(spot, at).x - 20, 6)
  expect(under(next, at).y).toBeCloseTo(under(spot, at).y + 15, 6)
  expect(moved(spot, 1e6, -1e6, pane, full)).toMatchObject({ x: 0, y: 1 })
  expect(moved({ x: 0.5, y: 0.5, zoom: 1 }, 50, 50, pane, { width: 90, height: 60 })).toMatchObject({ x: 0.5, y: 0.5 })
})
