import { useEffect, useRef, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { NAME } from '../brand'
import { formatBytes } from '../engine/format-bytes'
import { claim, closePro, licenceLink, recover, unlock, usePro } from '../pro/pro'
import { SHOP } from '../pro/shop'
import { runExport, useSession } from '../state/session'
import { useProgress } from './useProgress'
import './ProDialog.css'

const PAGE = (slug: string) => `${import.meta.env.BASE_URL}${slug}/`
const images = (n: number) => `${n} ${n === 1 ? 'image' : 'images'}`

/** The one window about money. It grows out of the corner the download button is in, and the photos stay in view. */
export function ProDialog() {
  const step = usePro((s) => s.step)
  const licence = usePro((s) => s.licence)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (step !== null && !ref.current?.open) ref.current?.showModal()
    if (step === null) ref.current?.close()
  }, [step])

  return (
    // Escape closes a dialog by itself; onClose tells the state.
    <dialog ref={ref} className="pro" aria-labelledby="pro-title" onClose={closePro} onClick={(e) => e.target === e.currentTarget && closePro()}>
      {step !== null && (
        <div className="pro-body">
          <button type="button" className="cap pro-close" aria-label="Close" onClick={closePro}>
            <X />
          </button>
          {step === 'offer' ? licence ? <Mine seats={licence.seats} /> : <Offer /> : step === 'paid' ? <Paid /> : <Arriving step={step} />}
        </div>
      )}
    </dialog>
  )
}

function Offer() {
  const wanted = usePro((s) => s.wanted)
  const { before, after, measured, readable } = useProgress(wanted ?? [])
  const count = wanted?.length ?? 0
  const free = SHOP.free
  return (
    <>
      <h2 id="pro-title">{wanted ? `All ${count} in one go.` : `${NAME} Pro`}</h2>
      <p>
        {after > 0 && after < before && `${formatBytes(before)} became ${formatBytes(after)}${measured < readable ? ', and more are on the way' : ''}. `}
        Free downloads take {free} images at a time. Pro takes all of them, every time.
      </p>
      <div className="pro-actions">
        <a className="go" href={SHOP.buyUrl} target="_blank" rel="noopener">
          Get Pro, ${SHOP.price} once
        </a>
        {wanted && (
          <button
            type="button"
            className="cap"
            onClick={() => {
              closePro()
              void runExport(wanted.slice(0, free))
            }}
          >
            Download the first {free} free
          </button>
        )}
      </div>
      <p className="pro-small">
        One payment for one person, plus tax where it applies. No subscription, no account, 30 days to change your mind. Checkout opens in a new tab, your images stay open here.{' '}
        <a className="link" href={PAGE('terms')} target="_blank">
          Terms
        </a>{' '}
        <a className="link" href={PAGE('refunds')} target="_blank">
          Refunds
        </a>
      </p>
      <Own />
    </>
  )
}

/** For buyers on another device, or who lost their licence. */
function Own() {
  const [said, setSaid] = useState('')
  const enter = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const text = String(new FormData(e.currentTarget).get('licence')).trim()
    try {
      // The email holds the licence, an address asks for that email: one field takes both.
      if (/^[^\s@]+@[^\s@]+$/.test(text)) {
        await recover(text)
        setSaid('If that address has bought Pro, its licence is on the way.')
      } else if (await unlock(text)) usePro.setState({ step: 'paid' })
      else setSaid('That is not a licence. Copy the whole link from the email.')
    } catch (error) {
      setSaid(error instanceof TypeError ? 'No connection. Try again when you are online.' : (error as Error).message)
    }
  }
  return (
    <details className="pro-own">
      <summary>I already have Pro</summary>
      <form onSubmit={enter}>
        <label htmlFor="pro-licence">Paste your licence, or enter the email address you bought with and we send it again.</label>
        <div>
          <input id="pro-licence" name="licence" type="text" autoComplete="email" spellCheck={false} required />
          <button type="submit" className="cap">
            Go
          </button>
        </div>
        <p role="status">{said}</p>
      </form>
    </details>
  )
}

function Paid() {
  const wanted = usePro((s) => s.wanted)
  const order = useSession((s) => s.order)
  const ids = wanted ?? order
  const returned = usePro((s) => s.session) !== null
  return (
    <>
      <h2 id="pro-title">Pro is on.</h2>
      <p>Thank you. {returned && ids.length === 0 ? 'Your images are waiting in the tab you came from. ' : 'Download as many images at once as you like. '}The email with your licence turns Pro on for your other devices.</p>
      <div className="pro-actions">
        <button
          type="button"
          className="go"
          onClick={() => {
            closePro()
            if (ids.length > 0) void runExport(ids)
          }}
        >
          {ids.length > 0 ? `Download ${images(ids.length)}` : 'Start'}
        </button>
      </div>
    </>
  )
}

/** For those who have paid: their licence for another device, and the way back. */
function Mine({ seats }: { seats: number }) {
  const [copied, setCopied] = useState(false)
  return (
    <>
      <h2 id="pro-title">Pro is on.</h2>
      <p>Download as many images at once as you like. {seats > 1 && `Your licence is for ${seats} people.`}</p>
      <div className="pro-actions">
        <button type="button" className="go" onClick={() => void navigator.clipboard.writeText(licenceLink()).then(() => setCopied(true))}>
          {copied ? 'Copied' : 'Copy the link for your other devices'}
        </button>
      </div>
      <p className="pro-small">
        Open that link once on each device. Keep it to yourself.{' '}
        <a className="link" href={PAGE('contact')} target="_blank">
          Help
        </a>{' '}
        <a className="link" href={PAGE('refunds')} target="_blank">
          Refunds
        </a>
      </p>
    </>
  )
}

const ARRIVING = {
  checking: ['One moment.', 'Getting your licence.'],
  pending: ['Your payment is on its way.', 'Your bank needs a little longer. The licence comes by email as soon as the payment is through.'],
  failed: ['Your licence did not arrive here.', 'If you have paid, it is in your email. Open the link there, or enter your address below and we send it again.'],
} as const

function Arriving({ step }: { step: keyof typeof ARRIVING }) {
  const [title, text] = ARRIVING[step]
  const session = usePro((s) => s.session)
  return (
    <>
      <h2 id="pro-title">{title}</h2>
      <p role="status">{text}</p>
      {step === 'failed' && (
        <>
          {session !== null && (
            <div className="pro-actions">
              <button type="button" className="go" onClick={() => void claim(session)}>
                Try again
              </button>
            </div>
          )}
          <Own />
        </>
      )}
    </>
  )
}
