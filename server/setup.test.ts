import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyLicence } from '../src/pro/licence'
import { setup } from './setup'
import { signLicence } from './sign'

const made: Record<string, Array<Record<string, any>>> = { products: [], prices: [], payment_links: [], webhook_endpoints: [] }

/** Remembers what it is asked to create, the way Stripe would list it. */
const stripe = Bun.serve({
  port: 0,
  async fetch(request) {
    const [, , kind, id] = new URL(request.url).pathname.split('/')
    if (request.method === 'GET') {
      if (!id) return Response.json({ data: made[kind] })
      const found = made[kind].find((o) => o.id === id)
      return Response.json(found ?? {}, { status: found ? 200 : 404 })
    }
    const sent = Object.fromEntries(new URLSearchParams(await request.text()))
    const n = made[kind].length + 1
    const object = {
      id: `${kind}_${n}`,
      type: 'one_time',
      secret: 'whsec_new',
      ...sent,
      ...(kind === 'prices' && { unit_amount: Number(sent.unit_amount) }),
      ...(kind === 'payment_links' && { url: `https://buy.example/${n}`, metadata: { price: sent['metadata[price]'], site: sent['metadata[site]'] } }),
    }
    made[kind].push(object)
    return Response.json(object)
  },
})
const folder = mkdtempSync(join(tmpdir(), 'keygen-'))
afterAll(() => {
  stripe.stop(true)
  rmSync(folder, { recursive: true })
})

describe('setup', () => {
  const run = (site = 'https://app.example/') => setup({ STRIPE_KEY: 'rk_test_1', STRIPE_API: stripe.url.origin }, site, 'https://licence.example')
  const count = () => Object.values(made).map((objects) => objects.length)

  test('creates everything once', async () => {
    expect(await run()).toEqual({ buyUrl: 'https://buy.example/1', webhookSecret: 'whsec_new' })
    expect(await run()).toEqual({ buyUrl: 'https://buy.example/1', webhookSecret: null })
    expect(count()).toEqual([1, 1, 1, 1])
    expect(made.prices[0]).toMatchObject({ product: 'crispcompress_pro', unit_amount: 3900, currency: 'usd' })
    expect(made.payment_links[0]).toMatchObject({
      'managed_payments[enabled]': 'true',
      'after_completion[redirect][url]': 'https://app.example/?session_id={CHECKOUT_SESSION_ID}',
    })
    expect(made.webhook_endpoints[0].url).toBe('https://licence.example/stripe-webhook')
  })

  test('a site that moved gets its own link', async () => {
    expect((await run('https://new.example/')).buyUrl).toBe('https://buy.example/2')
    expect(count()).toEqual([1, 1, 2, 1])
  })
})

describe('command line', () => {
  const bun = (script: string, args: string[], env: Record<string, string> = {}) => {
    const { exitCode, stdout } = Bun.spawnSync([process.execPath, join(import.meta.dir, script), ...args], { env: { ...process.env, ...env } })
    return { exitCode, out: stdout.toString() }
  }

  test('keygen writes a key that works, once, for the owner only', async () => {
    const file = join(folder, 'live.key')
    const { exitCode, out } = bun('keygen.ts', ['k1', file])
    expect(exitCode).toBe(0)
    const privateKey = readFileSync(file, 'utf8')
    expect(out).not.toContain(privateKey)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    const [, publicKey] = out.match(/k1: '([\w-]+)'/)!
    const licence = { id: 'cs_test_1', plan: 'pro', seats: 1, iat: 1 }
    expect(await verifyLicence(await signLicence(licence, 'k1', privateKey), { k1: publicKey })).toEqual(licence)
    expect(bun('keygen.ts', ['k1', file]).exitCode).not.toBe(0)
    expect(readFileSync(file, 'utf8')).toBe(privateKey)
  })

  test('keygen never writes inside the repository, not even through a link', () => {
    symlinkSync(import.meta.dir, join(folder, 'link'))
    for (const file of [join(import.meta.dir, 'test.key'), join(folder, 'link', 'test.key')]) {
      expect(bun('keygen.ts', ['k1', file]).exitCode).toBe(1)
      expect(existsSync(file)).toBe(false)
    }
  })

  test('setup needs --live for a live key, before it calls anyone', () => {
    const args = ['https://app.example/', 'https://licence.example']
    expect(bun('setup.ts', args, { STRIPE_SETUP_KEY: 'rk_live_x' }).exitCode).toBe(1)
    expect(bun('setup.ts', [...args, '--live'], { STRIPE_SETUP_KEY: 'rk_test_x' }).exitCode).toBe(1)
    expect(bun('setup.ts', args, { STRIPE_SETUP_KEY: '' }).exitCode).toBe(1)
  })
})
