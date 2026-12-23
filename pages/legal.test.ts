import { describe, expect, test } from 'bun:test'
import { legalPages, shopPages, shopProblem, type Shop } from './legal'
import real from '../shop.json'

const SHOP: Shop = {
  seller: 'Koative LLC',
  address: '1 Test Street, Testville',
  email: 'help@shop.example',
  price: 39,
  free: 20,
  buyUrl: 'https://buy.example/1',
  api: 'https://licence.example',
  keys: {},
}
const text = (shop: Shop) => legalPages(shop).map((page) => ({ slug: page.slug, text: page.body.flatMap((part) => [part.h2, ...part.p]).join('\n') }))

describe('legalPages', () => {
  test('names the seller, the price and the free limit', () => {
    const pages = text(SHOP)
    expect(pages.map((p) => p.slug)).toEqual(['terms', 'privacy', 'refunds', 'contact', 'withdraw'])
    expect(pages[0].text).toContain('costs 39 US dollars')
    expect(pages[0].text).toContain('up to 20 at a time')
    for (const slug of ['terms', 'contact']) expect(pages.find((p) => p.slug === slug)!.text).toContain('Address: 1 Test Street, Testville')
    for (const page of pages) expect(page.text).toContain('help@shop.example')
  })

  test('without an address or email it leaves the sentence out, not a gap', () => {
    for (const page of legalPages({ ...SHOP, address: '', email: ' ' })) {
      for (const part of page.body) {
        expect(part.p.length).toBeGreaterThan(0)
        for (const p of part.p) expect(p).toMatch(/^\S.*[.?]$/)
        expect(part.p.join(' ')).not.toMatch(/Address:|Email:|write to|undefined|false|\s\s| \./)
      }
    }
  })
})

describe('what a shop needs', () => {
  const slugs = (shop: Shop) => shopPages(shop).map((page) => page.slug)

  test('the shop.json of this repository can be built', () => {
    expect(shopProblem(real)).toBeNull()
  })

  test('nothing is sold by somebody buyers can’t find, reach or get a licence from', () => {
    const full = { ...SHOP, keys: { live1: 'x' } }
    expect(shopProblem(full)).toBeNull()
    expect(shopProblem({ ...full, address: ' ', email: '', keys: {} })).toBe('shop.json has a buyUrl but no address, email, keys')
    expect(shopProblem({ ...full, address: '', buyUrl: '' })).toBeNull()
  })

  test('before there is a shop, only privacy is published, without a word about buying', () => {
    const none = { ...SHOP, address: '', email: '', buyUrl: '' }
    expect(slugs(none)).toEqual(['privacy'])
    expect(JSON.stringify(shopPages(none))).not.toMatch(/Pro|licence|Stripe|Link/)
    expect(slugs({ ...SHOP, buyUrl: '' })).toEqual(['terms', 'privacy', 'refunds', 'contact', 'withdraw'])
    expect(slugs(SHOP)[0]).toBe('pricing')
  })
})
