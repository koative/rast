import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { signLicence, toBase64Url } from '../../server/sign'
import { claim, overLimit, startPro, takeArrival, unlock, usePro } from './pro'
import { SHOP } from './shop'

const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair
const raw = async (format: 'raw' | 'pkcs8', key: CryptoKey) => toBase64Url(new Uint8Array(await crypto.subtle.exportKey(format, key)))
const token = await signLicence({ id: 'cs_test_abcdefghijkl', plan: 'pro', seats: 1, iat: 1 }, 't1', await raw('pkcs8', pair.privateKey))

const real = { ...SHOP }
Object.assign(SHOP, { free: 20, buyUrl: 'https://buy.example', api: 'https://licence.example', keys: { t1: await raw('raw', pair.publicKey) } })

const box = new Map<string, string>()
const asked: string[] = []
let answers: Array<{ status: number; body?: object }> = []
const at = (href: string) => {
  Object.assign(globalThis, {
    location: { href },
    history: { state: null, replaceState: (_s: unknown, _t: string, url: URL) => at(url.href) },
  })
}
const noWait = async () => {}
// Every test file shares one process.
const before = Object.fromEntries(['fetch', 'localStorage', 'location', 'window', 'history'].map((name) => [name, Reflect.get(globalThis, name)]))
afterAll(() => {
  Object.assign(globalThis, before)
  Object.assign(SHOP, real)
})
const nothing = { session: null, token: null }

beforeEach(() => {
  box.clear()
  asked.length = 0
  answers = []
  usePro.setState({ licence: null, step: null, wanted: null })
  Object.assign(globalThis, {
    window: { addEventListener: () => {} },
    localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) },
    fetch: async (url: string, init: RequestInit) => {
      asked.push(`${url} ${init.body}`)
      const { status, body } = answers.shift()!
      return Response.json(body ?? {}, { status })
    },
  })
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})

describe('the free limit', () => {
  test('counts from the first image over it, and a licence lifts it', async () => {
    expect(overLimit(20)).toBe(false)
    expect(overLimit(21)).toBe(true)
    expect(await unlock(token)).toBe(true)
    expect(overLimit(500)).toBe(false)
  })

  test('does not exist while nothing is sold', () => {
    SHOP.buyUrl = ''
    expect(overLimit(500)).toBe(false)
    SHOP.buyUrl = 'https://buy.example'
  })
})

describe('unlock', () => {
  test('takes the emailed link as well as the licence in it', async () => {
    expect(await unlock(` https://site.example/#licence=${token}\n`)).toBe(true)
    expect(box.get('crispcompress.licence')).toBe(token)
  })

  test('refuses anything else and keeps what was there', async () => {
    await unlock(token)
    expect(await unlock(`${token}x`)).toBe(false)
    expect(usePro.getState().licence?.id).toBe('cs_test_abcdefghijkl')
  })
})

describe('coming back from the checkout', () => {
  test('the purchase leaves the address, the rest of it stays', () => {
    at('https://site.example/?session_id=cs_test_1&x=2#how')
    expect(takeArrival()).toEqual({ session: 'cs_test_1', token: null })
    expect(location.href).toBe('https://site.example/?x=2#how')
    at(`https://site.example/#licence=${token}`)
    expect(takeArrival()).toEqual({ session: null, token })
    expect(location.href).not.toContain('CC1')
  })

  test('asks again while the payment settles', async () => {
    answers = [{ status: 402 }, { status: 502 }, { status: 200, body: { licence: token } }]
    await claim('cs_test_abcdefghijkl', noWait)
    expect(usePro.getState()).toMatchObject({ step: 'paid', licence: { seats: 1 } })
  })

  test('a slow way to pay is not a failure', async () => {
    answers = [{ status: 409 }, { status: 409 }, { status: 409 }]
    await claim('cs_test_abcdefghijkl', noWait)
    expect(usePro.getState()).toMatchObject({ step: 'pending', licence: null })
  })
})

describe('the monthly check', () => {
  const start = async (checked: number, status: number) => {
    box.set('crispcompress.licence', token).set('crispcompress.licence.checked', String(checked))
    answers = [{ status }]
    await startPro(nothing)
    await Bun.sleep(5)
  }

  test('is not made before a month is over', async () => {
    await start(Date.now() - 1000, 410)
    expect(asked).toEqual([])
    expect(usePro.getState().licence).not.toBeNull()
  })

  test('a refund ends the licence', async () => {
    await start(0, 410)
    expect(usePro.getState().licence).toBeNull()
    expect(box.has('crispcompress.licence')).toBe(false)
  })

  test('an unknown purchase or a server in trouble does not', async () => {
    for (const status of [404, 500]) {
      await start(0, status)
      expect(usePro.getState().licence).not.toBeNull()
      expect(box.get('crispcompress.licence')).toBe(token)
    }
  })
})
