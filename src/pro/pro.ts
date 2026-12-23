import { create } from 'zustand'
import { verifyLicence, type Licence } from './licence'
import { selling, SHOP } from './shop'

/** What the window about Pro is showing: the offer, or how a purchase that just came back is doing. */
export type Step = 'offer' | 'paid' | 'checking' | 'pending' | 'failed'

interface ProState {
  licence: Licence | null
  step: Step | null
  /** The images whose download brought the window up; null = it was opened for its own sake. */
  wanted: readonly string[] | null
  /** The purchase that just came back, to ask again when that fails. */
  session: string | null
}

export const usePro = create<ProState>()(() => ({ licence: null, step: null, wanted: null, session: null }))

const TOKEN = 'crispcompress.licence'
const CHECKED = 'crispcompress.licence.checked'
const MONTH = 30 * 24 * 60 * 60 * 1000

/** Whether that many images at once need a licence that isn't here. */
export const overLimit = (count: number, licence = usePro.getState().licence) => selling() && licence === null && count > SHOP.free

export const offerPro = (wanted: readonly string[] | null = null) => usePro.setState({ step: 'offer', wanted })
export const closePro = () => usePro.setState({ step: null, wanted: null })

/** Storage may be switched off; a licence then lasts until the tab closes. */
function store(token: string | null) {
  try {
    if (token === null) localStorage.removeItem(TOKEN)
    else localStorage.setItem(TOKEN, token)
    localStorage.setItem(CHECKED, String(Date.now()))
  } catch {
    // Nothing to do: it still counts in this tab.
  }
}

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Puts a licence to use on this device; false when it isn't one of ours. Takes the token or the whole emailed link. */
export async function unlock(text: string): Promise<boolean> {
  const token = text.trim().replace(/^.*#licence=/s, '')
  const licence = await verifyLicence(token, SHOP.keys)
  if (!licence) return false
  store(token)
  usePro.setState({ licence })
  return true
}

/** Turns Pro on wherever it is opened. */
export const licenceLink = () => `${new URL('./', document.baseURI)}#licence=${stored(TOKEN) ?? ''}`

const post = (route: 'licence' | 'recover' | 'withdraw', body: object) =>
  fetch(`${SHOP.api}/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** Has the licence bought with this address emailed again. The answer never says whether there is one. */
export async function recover(email: string): Promise<void> {
  const response = await post('recover', { email })
  if (!response.ok) throw new Error(response.status === 429 ? 'Too many tries. Wait a minute.' : 'That did not work. Try again.')
}

export const withdraw = (body: { name: string; order: string; email: string }) => post('withdraw', body)

/** Trades a purchase for its licence. Tried a few times: Stripe can send the buyer back before it is done itself. */
export async function claim(session: string, wait = (ms: number) => new Promise((done) => setTimeout(done, ms))): Promise<void> {
  usePro.setState({ step: 'checking', session })
  let step: Step = 'failed'
  for (const pause of [0, 1500, 4000]) {
    await wait(pause)
    const response = await post('licence', { session_id: session }).catch(() => null)
    if (response?.ok) {
      const { licence } = (await response.json()) as { licence: string }
      step = (await unlock(licence).catch(() => false)) ? 'paid' : 'failed'
      break
    }
    step = response?.status === 409 ? 'pending' : 'failed'
  }
  usePro.setState({ step })
}

/** Once a month, while online: has the purchase been refunded? Any other trouble keeps the licence. */
async function recheck(licence: Licence) {
  if (!navigator.onLine || Date.now() - Number(stored(CHECKED) ?? 0) < MONTH) return
  const response = await post('licence', { session_id: licence.id }).catch(() => null)
  if (response?.status === 410) {
    store(null)
    usePro.setState({ licence: null })
  } else if (response?.ok || response?.status === 404) store(stored(TOKEN))
}

/** What the address said when the page opened, taken out of it before anything else can read it. */
export function takeArrival(): { session: string | null; token: string | null } {
  const url = new URL(location.href)
  const session = url.searchParams.get('session_id')
  const token = /^#licence=(.+)$/.exec(url.hash)?.[1] ?? null
  if (session === null && token === null) return { session, token }
  url.searchParams.delete('session_id')
  if (token !== null) url.hash = ''
  history.replaceState(history.state, '', url)
  return { session, token }
}

/** Brings back the licence of this device, and takes the one the address carries. */
export async function startPro({ session, token }: ReturnType<typeof takeArrival>): Promise<void> {
  if (!selling()) return
  // The tab with the images learns here that another one has paid.
  window.addEventListener('storage', (event) => {
    if (event.key !== TOKEN || !event.newValue) return
    void unlock(event.newValue).then((ok) => {
      if (ok && usePro.getState().step === 'offer') usePro.setState({ step: 'paid' })
    })
  })
  const kept = stored(TOKEN)
  // Read without unlock(): that would count as a check with the server.
  const licence = kept === null ? null : await verifyLicence(kept, SHOP.keys).catch(() => null)
  if (licence) {
    usePro.setState({ licence })
    void recheck(licence)
  }
  if (token !== null) usePro.setState({ step: (await unlock(token).catch(() => false)) ? 'paid' : 'failed' })
  else if (session !== null) await claim(session)
}
