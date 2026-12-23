import { expect, test } from 'bun:test'
import { NAME } from '../src/brand'
import { PAGES } from './pages'

test('every search page fits a search result and says something of its own', () => {
  for (const page of PAGES) {
    // Past about 60 letters only the brand at the end may be cut off.
    expect(page.title.length, page.slug).toBeLessThanOrEqual(60)
    expect(`${page.title} | ${NAME}`.length, page.slug).toBeLessThanOrEqual(75)
    expect(page.description.length, page.slug).toBeLessThanOrEqual(160)
  }
  for (const own of ['slug', 'name', 'title', 'description', 'h1'] as const) expect(new Set(PAGES.map((p) => p[own])).size, own).toBe(PAGES.length)
  const texts = PAGES.flatMap((p) => p.body.flatMap((part) => part.p))
  // The one step that is the same on both HEIC pages: how to get the HEIC out of an iPhone.
  expect(texts.length - new Set(texts).size).toBe(1)
})
