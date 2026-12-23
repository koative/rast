/**
 * Creates what Stripe needs: product, price, payment link and webhook. Safe to run again; what exists is kept.
 * `STRIPE_SETUP_KEY=… bun server/setup.ts <site> <licence server> [--live]`
 */
import { NAME } from '../src/brand'
import { PRODUCT, stripe, STRIPE_VERSION, type StripeEnv } from './stripe'

/** US cents. A new amount makes a new price and a new link; the old link keeps selling until it is switched off. */
const AMOUNT = '3900'
/** Software as a service with a download, personal use. Decides US sales tax: see README.md, step 2. */
const TAX_CODE = 'txcd_10103100'
const EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded']

interface List<T> {
  data: T[]
}

// shortcut: looks through the newest 100 of each, page through them if the account ever holds more
const list = async <T>(env: StripeEnv, path: string) => (await stripe<List<T>>(env, path))?.data ?? []

async function create<T>(env: StripeEnv, path: string, body: Record<string, string>): Promise<T> {
  const made = await stripe<T>(env, path, body)
  if (!made) throw new Error(`Stripe has no ${path}`)
  return made
}

export async function setup(env: StripeEnv, site: string, api: string): Promise<{ buyUrl: string; webhookSecret: string | null }> {
  if (!(await stripe(env, `products/${PRODUCT}`))) {
    await create(env, 'products', { id: PRODUCT, name: `${NAME} Pro`, description: 'No limit on how many images you download at once. One licence per person, paid once.', tax_code: TAX_CODE })
  }

  const prices = await list<{ id: string; unit_amount: number; currency: string; type: string }>(env, `prices?product=${PRODUCT}&active=true&limit=100`)
  const price =
    prices.find((p) => String(p.unit_amount) === AMOUNT && p.currency === 'usd' && p.type === 'one_time') ??
    (await create<{ id: string }>(env, 'prices', { product: PRODUCT, unit_amount: AMOUNT, currency: 'usd', tax_behavior: 'exclusive' }))

  const links = await list<{ url: string; metadata: Record<string, string> }>(env, 'payment_links?active=true&limit=100')
  const link =
    links.find((l) => l.metadata.price === price.id && l.metadata.site === site) ??
    (await create<{ url: string }>(env, 'payment_links', {
      'managed_payments[enabled]': 'true',
      'line_items[0][price]': price.id,
      'line_items[0][quantity]': '1',
      'line_items[0][adjustable_quantity][enabled]': 'true',
      'line_items[0][adjustable_quantity][minimum]': '1',
      'consent_collection[terms_of_service]': 'required',
      'after_completion[type]': 'redirect',
      'after_completion[redirect][url]': `${site}?session_id={CHECKOUT_SESSION_ID}`,
      'metadata[price]': price.id,
      'metadata[site]': site,
    }))

  const url = new URL('/stripe-webhook', api).href
  const hooks = await list<{ url: string }>(env, 'webhook_endpoints?limit=100')
  // Stripe shows the secret only in the answer that creates the endpoint.
  const secret = hooks.some((h) => h.url === url)
    ? null
    : (await create<{ secret: string }>(env, 'webhook_endpoints', { url, api_version: STRIPE_VERSION, ...Object.fromEntries(EVENTS.map((e, i) => [`enabled_events[${i}]`, e])) })).secret
  return { buyUrl: link.url, webhookSecret: secret }
}

if (import.meta.main) {
  const live = process.argv.includes('--live')
  const [site, api] = process.argv.slice(2).filter((arg) => arg !== '--live')
  const key = process.env.STRIPE_SETUP_KEY ?? ''
  const problem =
    !URL.canParse(site) || !site.endsWith('/') || !URL.canParse(api) ? 'Usage: STRIPE_SETUP_KEY=… bun server/setup.ts <site, ending in /> <licence server> [--live]'
    : !/^(sk|rk)_(test|live)_/.test(key) ? 'Put a Stripe key in STRIPE_SETUP_KEY.'
    : key.includes('_live_') !== live ? 'A live key needs --live, and --live needs a live key. Try the sandbox first.'
    : null
  if (problem) {
    console.error(problem)
    process.exit(1)
  }
  const { buyUrl, webhookSecret } = await setup({ STRIPE_KEY: key }, site, api)
  console.log(`buyUrl: ${buyUrl}`)
  console.log(webhookSecret ? `STRIPE_WEBHOOK_SECRET: ${webhookSecret}` : 'The webhook was already there; its secret is in the Stripe Dashboard under Webhooks.')
}
