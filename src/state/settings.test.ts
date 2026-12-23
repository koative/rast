import { expect, test } from 'bun:test'
import { mergeSettings, useSettings } from './settings'

const defaults = useSettings.getInitialState()

test('settings saved before looks and limits existed keep their values and get the new defaults', () => {
  const merged = mergeSettings({ enabled: ['webp', 'tiff'], exportContent: 'webp', exportDestination: 'folder' }, defaults)
  expect(merged).toMatchObject({
    enabled: ['webp'],
    exportContent: 'webp',
    exportDestination: 'folder',
    look: 'stare',
    maxBytes: null,
    maxEdge: null,
    widths: [],
  })
})

test('values that make no sense fall back', () => {
  const merged = mergeSettings({ enabled: [], look: 'squint', maxBytes: 'lots', maxEdge: -1, widths: [960, null, 0], names: ' ' }, defaults)
  expect(merged).toMatchObject({ enabled: defaults.enabled, look: 'stare', maxBytes: null, maxEdge: null, widths: [960], names: '{name}' })
})

test('nothing saved', () => {
  expect(mergeSettings(undefined, defaults)).toEqual(defaults)
})
