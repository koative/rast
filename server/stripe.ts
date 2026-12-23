import type { Licence } from '../src/pro/licence'

/** The same id in the sandbox and live. Checked instead of the price, so a new price never breaks old purchases. */
export const PRODUCT = 'crispcompress_pro'
/** Pinned: a newer version may move the fields read below. */
export const STRIPE_VERSION = '2026-12-16.endive'

export interface StripeEnv {
  STRIPE_KEY: string
  /** Only tests set this. */
  STRIPE_API?: string
}

export class StripeError extends Error {
  override name = 'StripeError'
  readonly code: string
  constructor(status: number, message: string) {
    super(message)
    this.code = `stripe_${status}`
  }
}

/** One Stripe API call; null when the thing does not exist. With `body` it is a POST. */
export async function stripe<T>(env: StripeEnv, path: string, body?: Record<string, string>): Promise<T | null> {
  const response = await fetch(`${env.STRIPE_API ?? 'https://api.stripe.com'}/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${env.STRIPE_KEY}`, 'Stripe-Version': STRIPE_VERSION },
    body: body && new URLSearchParams(body),
  })
  if (response.status === 404) return null
  if (!response.ok) {
    const answer = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
    throw new StripeError(response.status, answer?.error?.message ?? `Stripe answered ${response.status}`)
  }
  return response.json() as Promise<T>
}

/** The parts of a Checkout Session read here. */
export interface Session {
  id: string
  created: number
  status: 'open' | 'complete' | 'expired'
  payment_status: 'paid' | 'unpaid' | 'no_payment_required'
  customer_details: { email: string | null } | null
  line_items: { data: Array<{ quantity: number; price: { product: string } }> }
  payment_intent: { latest_charge: { refunded: boolean; disputed: boolean } | null } | null
}

export const getSession = (env: StripeEnv, id: string) =>
  stripe<Session>(env, `checkout/sessions/${id}?expand[]=line_items&expand[]=payment_intent.latest_charge`)

export type Verdict = { licence: Licence } | { error: string; status: number }

/** Whether a purchase earns a licence. Only `refunded` may make the app drop one it already has. */
export function judge(session: Session | null): Verdict {
  const item = session?.line_items.data.find((i) => i.price.product === PRODUCT)
  if (!session || !item) return { error: 'not_ours', status: 404 }
  if (session.status !== 'complete') return { error: 'not_paid', status: 402 }
  if (session.payment_status === 'unpaid') return { error: 'pending', status: 409 }
  const charge = session.payment_intent?.latest_charge
  // shortcut: a dispute the seller won still reads as disputed; ask for its status if that ever costs a buyer a licence
  if (charge?.refunded || charge?.disputed) return { error: 'refunded', status: 410 }
  return { licence: { id: session.id, plan: 'pro', seats: item.quantity, iat: session.created } }
}

/** Checks a `Stripe-Signature` header: HMAC-SHA256 over `t.body`, no more than five minutes old. */
export async function signedByStripe(body: string, header: string | null, secret: string): Promise<boolean> {
  const parts = (header ?? '').split(',').map((part) => part.split('='))
  const time = parts.find(([name]) => name === 't')?.[1]
  if (!time || !(Math.abs(Date.now() / 1000 - Number(time)) <= 300)) return false
  const text = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', text.encode(secret.trim()), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  for (const [name, hex] of parts) {
    if (name !== 'v1' || !/^[0-9a-f]{64}$/.test(hex)) continue
    const signature = Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16))
    // verify() compares in constant time.
    if (await crypto.subtle.verify('HMAC', key, signature, text.encode(`${time}.${body}`))) return true
  }
  return false
}
