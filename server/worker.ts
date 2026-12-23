import { NAME } from '../src/brand'
import { signLicence } from './sign'
import { getSession, judge, signedByStripe, stripe, type Session, type StripeEnv } from './stripe'

/**
 * The licence server: a Cloudflare Worker without a database. Stripe knows who paid; this turns a paid purchase into
 * a signed licence. Nothing a buyer sends or receives is ever logged.
 */
export interface Env extends StripeEnv {
  /** Where the app lives, with the closing slash. */
  SITE: string
  STRIPE_WEBHOOK_SECRET: string
  LICENCE_PRIVATE_KEY: string
  KID: string
  /** Sender of every email, on a domain set up at Resend. */
  MAIL_FROM: string
  /** Where withdrawals arrive and replies go. */
  MAIL_SELLER: string
  RESEND_KEY: string
  /** Only tests set this. */
  RESEND_API?: string
  LICENCE_LIMIT: Limit
  MAIL_LIMIT: Limit
}

interface Limit {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

interface Context {
  waitUntil(work: Promise<unknown>): void
}

const json = (status: number, body: object = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** Error names and codes only: messages can hold an email address. */
const report = (where: string, error: unknown) =>
  console.error(where, (error as { code?: string }).code ?? (error as Error).name)

/** A short single line, or null. Email addresses must look like one. */
function line(value: unknown, email = false): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (text === '' || text.length > 200 || /\p{Cc}/u.test(text)) return null
  return email && !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(text) ? null : text
}

async function send(env: Env, to: string, replyTo: string, subject: string, text: string): Promise<void> {
  const response = await fetch(`${env.RESEND_API ?? 'https://api.resend.com'}/emails`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: `${NAME} <${env.MAIL_FROM}>`, to, reply_to: replyTo, subject, text }),
  })
  // Resend's own message can hold the address, so only the status goes on to the log.
  if (!response.ok) throw Object.assign(new Error('Resend refused the email'), { code: `resend_${response.status}` })
}

const sign = async (env: Env, verdict: ReturnType<typeof judge>) =>
  'licence' in verdict ? signLicence(verdict.licence, env.KID, env.LICENCE_PRIVATE_KEY) : null

async function mailLicences(env: Env, to: string | null | undefined, licences: string[]): Promise<void> {
  if (!to) throw new Error('The purchase has no email address')
  const links = licences.map((licence) => `${env.SITE}#licence=${licence}`).join('\n\n')
  const text = `Thank you for buying ${NAME} Pro.

Open this link in any browser where you want to use it:

${links}

Keep this email. The link is your licence: it works on all your devices.

Your receipt comes in a separate email from Link, who took the payment.`
  await send(env, to, env.MAIL_SELLER, `Your ${NAME} Pro licence`, text)
}

async function licence(env: Env, body: Record<string, unknown>): Promise<Response> {
  const id = body.session_id
  if (typeof id !== 'string' || !/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(id)) return json(400, { error: 'bad_request' })
  const verdict = judge(await getSession(env, id))
  return 'error' in verdict ? json(verdict.status, { error: verdict.error }) : json(200, { licence: await sign(env, verdict) })
}

/** Emails every licence bought with an address, to the address Stripe has. */
async function mailFound(env: Env, ids: Set<string>): Promise<void> {
  const sessions = await Promise.all([...ids].map((id) => getSession(env, id)))
  const licences = (await Promise.all(sessions.map((s) => sign(env, judge(s))))).filter((l) => l !== null)
  if (licences.length > 0) await mailLicences(env, sessions[0]?.customer_details?.email, licences)
}

async function recover(env: Env, email: string, context?: Context): Promise<Response> {
  const ids = new Set<string>()
  // Phones like to capitalise the first letter, and Stripe doesn't say whether its filter minds.
  for (const address of new Set([email, email.toLowerCase()])) {
    // shortcut: the newest 100 purchases of one address, page through them if anyone ever has more
    const query = new URLSearchParams({ 'customer_details[email]': address, status: 'complete', limit: '100' })
    const found = await stripe<{ data: Session[] }>(env, `checkout/sessions?${query}`)
    for (const session of found?.data ?? []) ids.add(session.id)
  }
  // Answered before the email goes out, so neither the answer nor its timing tells whether this address has bought.
  const work = mailFound(env, ids).catch((error) => report('/recover', error))
  if (context) context.waitUntil(work)
  else await work
  return json(202)
}

async function withdraw(env: Env, email: string, body: Record<string, unknown>): Promise<Response> {
  const name = line(body.name)
  const order = line(body.order)
  // The answer goes to an address nobody has checked, so it must not carry a stranger's link.
  if (!name || !order || /[/:]|www\./i.test(name + order)) return json(400, { error: 'bad_request' })
  const time = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`
  const statement = `Name: ${name}\nOrder: ${order}\nEmail: ${email}\nReceived: ${time}`
  await send(env, env.MAIL_SELLER, email, `Withdrawal: ${order}`, `Refund this purchase in Stripe.\n\n${statement}`)
  await send(env, email, env.MAIL_SELLER, 'We received your withdrawal', `You have withdrawn from your purchase of ${NAME} Pro.\n\n${statement}\n\nWe will refund you the way you paid.`)
  return json(200)
}

async function webhook(env: Env, request: Request): Promise<Response> {
  const body = await request.text()
  if (!(await signedByStripe(body, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET))) return json(400, { error: 'bad_signature' })
  const event = JSON.parse(body) as { type: string; data: { object: { id: string } } }
  if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.async_payment_succeeded') return json(200)
  // Asked again rather than read from the event: Stripe may deliver it days late, after a refund.
  const session = await getSession(env, event.data.object.id)
  const token = await sign(env, judge(session))
  // shortcut: an event delivered twice sends the same email twice, remember event ids in KV if buyers mind
  if (token) await mailLicences(env, session?.customer_details?.email, [token])
  return json(200)
}

const ROUTES = new Set(['/licence', '/recover', '/withdraw'])

async function browserRoute(env: Env, request: Request, path: string, context?: Context): Promise<Response> {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const limit = path === '/licence' ? env.LICENCE_LIMIT : env.MAIL_LIMIT
  if (!(await limit.limit({ key: `${path} ${ip}` })).success) return json(429, { error: 'slow_down' })
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (typeof body !== 'object' || body === null) return json(400, { error: 'bad_request' })
  if (path === '/licence') return licence(env, body)
  const email = line(body.email, true)
  if (!email) return json(400, { error: 'bad_request' })
  if (!(await limit.limit({ key: `${path} ${email.toLowerCase()}` })).success) return json(429, { error: 'slow_down' })
  return path === '/recover' ? recover(env, email, context) : withdraw(env, email, body)
}

export default {
  async fetch(request: Request, env: Env, context?: Context): Promise<Response> {
    const path = new URL(request.url).pathname
    if (path === '/stripe-webhook' && request.method === 'POST') {
      // Anything but a 2xx makes Stripe try again, for up to three days.
      return webhook(env, request).catch((error) => (report(path, error), json(500, { error: 'failed' })))
    }
    if (!ROUTES.has(path)) return json(404, { error: 'not_found' })

    const site = new URL(env.SITE).origin
    const origin = request.headers.get('Origin')
    let response: Response
    if (origin !== null && origin !== site) response = json(403, { error: 'wrong_origin' })
    else if (request.method === 'OPTIONS') response = new Response(null, { status: 204 })
    else if (request.method !== 'POST') response = json(405, { error: 'post_only' })
    else {
      response = await browserRoute(env, request, path, context).catch((error) => {
        report(path, error)
        return json(path === '/withdraw' ? 500 : 502, { error: 'failed' })
      })
    }
    response.headers.set('Access-Control-Allow-Origin', site)
    response.headers.set('Access-Control-Allow-Methods', 'POST')
    response.headers.set('Access-Control-Allow-Headers', 'content-type')
    response.headers.set('Vary', 'Origin')
    return response
  },
}
