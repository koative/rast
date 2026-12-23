import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import { verifyLicence } from '../src/pro/licence'
import { toBase64Url } from './sign'
import type { Session } from './stripe'
import worker, { type Env } from './worker'

const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair
const bytes = async (format: 'raw' | 'pkcs8', key: CryptoKey) => toBase64Url(new Uint8Array(await crypto.subtle.exportKey(format, key)))
const keys = { k1: await bytes('raw', pair.publicKey) }

interface Mail {
  from: string
  to: string
  reply_to: string
  subject: string
  text: string
}
let sessions: Session[] = []
let mails: Mail[] = []
let stripeDown = false
let mailDown = false
let counts = new Map<string, number>()
const errors = spyOn(console, 'error').mockImplementation(() => {})

/** Answers like Stripe for the two calls the Worker makes. */
const stripe = Bun.serve({
  port: 0,
  fetch(request) {
    if (stripeDown) return Response.json({ error: { message: 'down' } }, { status: 500 })
    if (request.headers.get('Authorization') !== 'Bearer rk_test_1') return new Response(null, { status: 401 })
    const url = new URL(request.url)
    if (url.pathname === '/v1/checkout/sessions') {
      const email = url.searchParams.get('customer_details[email]')
      return Response.json({ data: sessions.filter((s) => s.customer_details?.email === email) })
    }
    const session = sessions.find((s) => url.pathname === `/v1/checkout/sessions/${s.id}`)
    return session ? Response.json(session) : Response.json({ error: { message: 'No such session' } }, { status: 404 })
  },
})
/** Answers like Resend, whose errors repeat the address. */
const resend = Bun.serve({
  port: 0,
  async fetch(request) {
    if (request.headers.get('Authorization') !== 'Bearer re_test_1' || new URL(request.url).pathname !== '/emails') return new Response(null, { status: 401 })
    const mail = (await request.json()) as Mail
    if (mailDown) return Response.json({ message: `cannot reach ${mail.to}` }, { status: 429 })
    mails.push(mail)
    return Response.json({ id: 'email_1' })
  },
})
afterAll(() => {
  stripe.stop(true)
  resend.stop(true)
  errors.mockRestore()
})

const limit = (max: number) => ({
  async limit({ key }: { key: string }) {
    counts.set(key, (counts.get(key) ?? 0) + 1)
    return { success: counts.get(key)! <= max }
  },
})

const env: Env = {
  SITE: 'https://app.example/',
  STRIPE_KEY: 'rk_test_1',
  STRIPE_API: stripe.url.origin,
  STRIPE_WEBHOOK_SECRET: 'whsec_test',
  LICENCE_PRIVATE_KEY: await bytes('pkcs8', pair.privateKey),
  KID: 'k1',
  MAIL_FROM: 'licence@app.example',
  MAIL_SELLER: 'seller@app.example',
  RESEND_KEY: 're_test_1',
  RESEND_API: resend.url.origin,
  LICENCE_LIMIT: limit(20),
  MAIL_LIMIT: limit(3),
}

const ID = 'cs_test_a1b2c3d4e5f6'
const purchase = (over: Partial<Session> = {}): Session => ({
  id: ID,
  created: 1_790_000_000,
  status: 'complete',
  payment_status: 'paid',
  customer_details: { email: 'anna@buyer.example' },
  line_items: { data: [{ quantity: 2, price: { product: 'crispcompress_pro' } }] },
  payment_intent: { latest_charge: { refunded: false, disputed: false } },
  ...over,
})
const LICENCE = { id: ID, plan: 'pro', seats: 2, iat: 1_790_000_000 }

beforeEach(() => {
  sessions = [purchase()]
  mails = []
  stripeDown = mailDown = false
  counts = new Map()
  errors.mockClear()
})

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  worker.fetch(new Request(`https://licence.example${path}`, { method: 'POST', body: JSON.stringify(body), headers: { Origin: 'https://app.example', ...headers } }), env)

const answer = async (response: Response) => ({ status: response.status, body: await response.json() })
const mailed = (mail: Mail) => Promise.all([...mail.text.matchAll(/#licence=(\S+)/g)].map((m) => verifyLicence(m[1], keys)))

describe('/licence', () => {
  const ask = async () => answer(await post('/licence', { session_id: ID }))

  test('paid: a licence the app accepts, the same one every time', async () => {
    const { status, body } = await ask()
    expect(status).toBe(200)
    expect(await verifyLicence(body.licence, keys)).toEqual(LICENCE)
    expect((await ask()).body.licence).toBe(body.licence)
  })

  test('fully discounted: a licence without a charge', async () => {
    sessions = [purchase({ payment_status: 'no_payment_required', payment_intent: null })]
    expect((await ask()).status).toBe(200)
  })

  test.each([
    ['unpaid', { status: 'open', payment_status: 'unpaid' }, 402, 'not_paid'],
    ['pending', { payment_status: 'unpaid' }, 409, 'pending'],
    ['refunded', { payment_intent: { latest_charge: { refunded: true, disputed: false } } }, 410, 'refunded'],
    ['disputed', { payment_intent: { latest_charge: { refunded: false, disputed: true } } }, 410, 'refunded'],
    ['foreign price', { line_items: { data: [{ quantity: 1, price: { product: 'prod_other' } }] } }, 404, 'not_ours'],
  ] as Array<[string, Partial<Session>, number, string]>)('%s: no licence', async (_, over, status, error) => {
    sessions = [purchase(over)]
    expect(await ask()).toEqual({ status, body: { error } })
  })

  test('unknown purchase, nonsense and Stripe being down are told apart', async () => {
    sessions = []
    expect((await ask()).status).toBe(404)
    for (const body of [{}, null, [], { session_id: 5 }, { session_id: 'cs_test_../../charges' }]) expect((await post('/licence', body)).status).toBe(400)
    stripeDown = true
    expect(await ask()).toEqual({ status: 502, body: { error: 'failed' } })
  })

  test('is limited per address', async () => {
    const from = (ip: string) => post('/licence', { session_id: ID }, { 'CF-Connecting-IP': ip })
    for (let i = 0; i < 20; i++) expect((await from('1.1.1.1')).status).toBe(200)
    expect((await from('1.1.1.1')).status).toBe(429)
    expect((await from('2.2.2.2')).status).toBe(200)
  })
})

describe('/recover', () => {
  test('the same answer whether or not the address has bought', async () => {
    const known = await answer(await post('/recover', { email: 'anna@buyer.example' }))
    const unknown = await answer(await post('/recover', { email: 'nobody@buyer.example' }))
    expect(known).toEqual({ status: 202, body: {} })
    expect(unknown).toEqual(known)
    expect(mails.map((m) => m.to)).toEqual(['anna@buyer.example'])
    expect(await mailed(mails[0])).toEqual([LICENCE])
  })

  test('answers before the email goes out', async () => {
    const later: Promise<unknown>[] = []
    const request = new Request('https://licence.example/recover', { method: 'POST', body: '{"email":"anna@buyer.example"}' })
    expect((await worker.fetch(request, env, { waitUntil: (work) => later.push(work) })).status).toBe(202)
    expect(mails).toHaveLength(0)
    await Promise.all(later)
    expect(mails).toHaveLength(1)
  })

  test('one email with every valid purchase, found despite a capital letter', async () => {
    sessions = [purchase(), purchase({ id: 'cs_test_secondpurchase' }), purchase({ id: 'cs_test_refundedpurchase', payment_intent: { latest_charge: { refunded: true, disputed: false } } })]
    await post('/recover', { email: 'Anna@buyer.example' })
    expect(mails).toHaveLength(1)
    expect((await mailed(mails[0])).map((l) => l?.id)).toEqual([ID, 'cs_test_secondpurchase'])
  })

  test('a failing email changes nothing in the answer, and the log holds no address', async () => {
    mailDown = true
    expect(await answer(await post('/recover', { email: 'anna@buyer.example' }))).toEqual({ status: 202, body: {} })
    expect(errors.mock.calls).toEqual([['/recover', 'resend_429']])
  })

  test('is limited per email address, wherever the requests come from', async () => {
    const from = (ip: string) => post('/recover', { email: 'anna@buyer.example' }, { 'CF-Connecting-IP': ip })
    for (const ip of ['1', '2', '3']) expect((await from(ip)).status).toBe(202)
    expect((await from('4')).status).toBe(429)
  })
})

describe('/stripe-webhook', () => {
  const now = () => Math.floor(Date.now() / 1000)
  const event = (type = 'checkout.session.completed', id = ID) => JSON.stringify({ type, data: { object: { id } } })
  const sign = (body: string, time = now(), secret = 'whsec_test') => `t=${time},v1=${createHmac('sha256', secret).update(`${time}.${body}`).digest('hex')}`
  const deliver = async (body: string, signature: string) =>
    (await worker.fetch(new Request('https://licence.example/stripe-webhook', { method: 'POST', body, headers: { 'Stripe-Signature': signature } }), env)).status

  test('emails the licence, and the same one when Stripe delivers twice', async () => {
    expect(await deliver(event(), sign(event()))).toBe(200)
    expect(await deliver(event(), sign(event()))).toBe(200)
    expect(await mailed(mails[0])).toEqual([LICENCE])
    expect(mails[0]).toMatchObject({ from: 'CrispCompress <licence@app.example>', to: 'anna@buyer.example', reply_to: 'seller@app.example' })
    expect(mails[1]).toEqual(mails[0])
  })

  test('accepts any one matching signature, as when the secret is being replaced', async () => {
    const [time, good] = sign(event()).split(',')
    expect(await deliver(event(), `${time},v1=${'0'.repeat(64)},${good},v0=x`)).toBe(200)
  })

  test('refuses a bad, old, missing or malformed signature', async () => {
    const good = sign(event())
    for (const signature of [sign(event(), now(), 'whsec_other'), sign(event(), now() - 301), '', 'v1=abc', 't=abc,v1=abc', good.replace(/^t=\d+/, `t=${now() + 1}`)])
      expect(await deliver(event(), signature)).toBe(400)
    expect(await deliver(`${event()} `, good)).toBe(400)
    expect(mails).toHaveLength(0)
  })

  test('sends nothing for a pending payment, then the licence once it is paid', async () => {
    sessions = [purchase({ payment_status: 'unpaid' })]
    expect(await deliver(event(), sign(event()))).toBe(200)
    expect(mails).toHaveLength(0)
    sessions = [purchase()]
    const paid = event('checkout.session.async_payment_succeeded')
    expect(await deliver(paid, sign(paid))).toBe(200)
    expect(mails).toHaveLength(1)
  })

  test('ignores other events and other products', async () => {
    const other = event('charge.refunded')
    expect(await deliver(other, sign(other))).toBe(200)
    sessions = [purchase({ line_items: { data: [{ quantity: 1, price: { product: 'prod_other' } }] } })]
    expect(await deliver(event(), sign(event()))).toBe(200)
    expect(mails).toHaveLength(0)
  })

  test('answers 500 when the email or Stripe fails, so Stripe tries again', async () => {
    mailDown = true
    expect(await deliver(event(), sign(event()))).toBe(500)
    mailDown = false
    stripeDown = true
    expect(await deliver(event(), sign(event()))).toBe(500)
  })
})

describe('/withdraw', () => {
  const form = { name: 'Anna Buyer', order: '1234-5678', email: 'anna@buyer.example' }

  test('tells the seller, and confirms to the buyer what was sent and when', async () => {
    expect((await post('/withdraw', form)).status).toBe(200)
    expect(mails.map((m) => [m.to, m.reply_to])).toEqual([['seller@app.example', 'anna@buyer.example'], ['anna@buyer.example', 'seller@app.example']])
    for (const mail of mails) expect(mail.text).toMatch(/Name: Anna Buyer\nOrder: 1234-5678\nEmail: anna@buyer\.example\nReceived: \d{4}-\d\d-\d\d \d\d:\d\d UTC/)
  })

  test('refuses missing fields and text that could carry a link or a second line', async () => {
    for (const over of [{ name: '' }, { order: undefined }, { email: 'anna' }, { email: 'a@b.example, c@d.example' }, { order: 'https://evil.example' }, { name: 'www.evil.example' }, { name: 'Anna\nOrder: 9' }, { name: 'x'.repeat(201) }]) {
      counts = new Map()
      expect((await post('/withdraw', { ...form, ...over })).status).toBe(400)
    }
    expect(mails).toHaveLength(0)
  })

  test('says so when the email fails, so the buyer can try again', async () => {
    mailDown = true
    expect((await post('/withdraw', form)).status).toBe(500)
  })
})

describe('other sites', () => {
  test('the app may call, and only the app is ever named', async () => {
    const preflight = (origin: string) => worker.fetch(new Request('https://licence.example/licence', { method: 'OPTIONS', headers: { Origin: origin } }), env)
    const ours = await preflight('https://app.example')
    expect(ours.status).toBe(204)
    expect(ours.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example')
    expect(ours.headers.get('Access-Control-Allow-Headers')).toBe('content-type')
    const foreign = await preflight('https://evil.example')
    expect(foreign.status).toBe(403)
    expect(foreign.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example')
    expect((await post('/recover', { email: 'anna@buyer.example' }, { Origin: 'https://evil.example' })).status).toBe(403)
    expect(mails).toHaveLength(0)
  })

  test('unknown paths and methods', async () => {
    const get = (path: string) => worker.fetch(new Request(`https://licence.example${path}`), env)
    expect((await get('/')).status).toBe(404)
    expect((await get('/stripe-webhook')).status).toBe(404)
    expect((await get('/licence')).status).toBe(405)
  })
})
