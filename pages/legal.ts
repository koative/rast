import { NAME } from '../src/brand.ts'

/** What the shop needs to know. The owner fills it in; `address` and `email` may still be empty. */
export interface Shop {
  seller: string
  address: string
  email: string
  /** US dollars, before tax, for one person. */
  price: number
  /** Images per download without a licence. */
  free: number
  buyUrl: string
  /** Address of the licence server (server/). */
  api: string
  /** Key id → public key, from server/keygen.ts. */
  keys: Record<string, string>
}

export interface LegalPage {
  slug: string
  title: string
  description: string
  h1: string
  body: Array<{ h2: string; p: string[]; link?: { label: string; href: string } }>
}

/** What an address that doesn't exist shows. */
export const NOT_FOUND: LegalPage = {
  slug: '404',
  title: 'Page not found',
  description: 'There is no page at this address.',
  h1: 'Nothing at this address.',
  body: [
    {
      h2: 'Looking for the image compressor?',
      p: ['It is on the start page. The tools for one format or one job are listed below.'],
      link: { label: 'Open the app', href: './' },
    },
  ],
}

const REFUND_DAYS = 30

/** Selling starts when there is a link to buy with. Before that nothing is limited and no price is shown. */
export const isSelling = (shop: Shop) => shop.buyUrl !== ''

/** What keeps this shop from selling, or null. The build stops on it: buyers must know who they pay and reach them. */
export function shopProblem(shop: Shop): string | null {
  if (!isSelling(shop)) return null
  const missing: string[] = (['seller', 'address', 'email', 'api'] as const).filter((name) => shop[name].trim() === '')
  if (Object.keys(shop.keys).length === 0) missing.push('keys')
  return missing.length > 0 ? `shop.json has a buyUrl but no ${missing.join(', ')}` : null
}

/**
 * The pages this shop needs now: privacy always, the terms once a buyer could find and reach the seller (Stripe asks
 * for them before it makes a link to buy with), and the price once there is one.
 */
export function shopPages(shop: Shop): LegalPage[] {
  const reachable = shop.address.trim() !== '' && shop.email.trim() !== ''
  return [...(isSelling(shop) ? [pricingPage(shop)] : []), ...legalPages(shop).filter((page) => reachable || page.slug === 'privacy')]
}

function pricingPage({ price, free, buyUrl, seller }: Shop): LegalPage {
  return {
    slug: 'pricing',
    title: 'Pricing',
    description: `${NAME} is free for up to ${free} images per download. Pro takes the limit away for ${price} US dollars, paid once.`,
    h1: `Free up to ${free}. All of them for $${price}, once.`,
    body: [
      {
        h2: 'Free',
        p: [
          `Everything ${NAME} can do: every format, every look, the blind test, new sizes, files for the web with their HTML. Up to ${free} images in each download, as many downloads as you like.`,
          'No account, no watermark, no trial that runs out.',
        ],
        link: { label: 'Open the app', href: './' },
      },
      {
        h2: `Pro, $${price} once`,
        p: [
          'Whole folders in one download, however many images are in them. For one person, on all their devices, with every update of the current app.',
          `One payment, no subscription. Sales tax or VAT is added where it applies. If you change your mind within ${REFUND_DAYS} days, you get your money back, no reason needed.`,
        ],
        link: { label: `Get Pro, $${price}`, href: buyUrl },
      },
      {
        h2: 'What the money is for',
        p: [
          'Your images are compressed on your own device, so there is no server bill to pass on. The source is free under GPL-3.0-or-later, and the command line tool and the GitHub Action have no limit.',
          `A licence pays for the official app without the limit, and for ${seller} keeping it good.`,
        ],
      },
      {
        h2: 'Try it first',
        p: [`The app measures and shows every saving before it asks for anything. Open your biggest folder, see what it would save, download ${free} of the files and judge them yourself.`],
      },
    ],
  }
}

/** Every fact here must match what the app, server/ and Stripe really do. Change them together. */
export function legalPages(shop: Shop): LegalPage[] {
  const { seller, address, email, price, free } = shop
  /** What is said about buying waits until something is sold or about to be. */
  const shopOpen = address.trim() !== '' && email.trim() !== ''
  /** Leaves out what is not known yet, instead of printing a gap. */
  const lines = (...text: Array<string | false>) => text.filter((t) => t !== false)
  const has = (value: string, sentence: string) => value.trim() !== '' && sentence
  const who = lines(`${NAME} is made and sold by ${seller}.`, has(address, `Address: ${address}`), has(email, `Email: ${email}`))

  return [
    {
      slug: 'terms',
      title: 'Terms of sale',
      description: `What you get with ${NAME} Pro, what it costs, and the terms you buy it under.`,
      h1: 'Terms of sale.',
      body: [
        { h2: 'Who you buy from', p: [...who, 'Link, a service of Stripe, takes the payment and sends the receipt. Link’s own terms for buyers apply to that part. You find them at link.com/terms.'] },
        {
          h2: 'What you get',
          p: [
            `Without a licence, ${NAME} compresses as many images as you like and downloads up to ${free} at a time. ${NAME} Pro takes that limit away. Everything else is the same in both.`,
            'A Pro licence includes every update of the current app. It does not run out.',
          ],
        },
        {
          h2: 'Price',
          p: [
            `${NAME} Pro costs ${price} US dollars for one person. You pay once. It is not a subscription.`,
            'Where sales tax or VAT is due, it is added at checkout. You see the full amount, perhaps in your own currency, before you pay.',
          ],
        },
        {
          h2: 'One licence per person',
          p: [
            'Buy one for each person who uses Pro. You can choose how many at checkout. Use yours on all your devices. We do not count them.',
          ],
        },
        {
          h2: 'Your rights to the program',
          p: [
            `${NAME} is free software under the GNU General Public License, version 3 or later. You may use, study, change and share it, and build your own copy without the limit. Nothing on this page takes any of that away.`,
            'What you pay for is our ready-made version without the limit, and the work that keeps it going.',
          ],
        },
        {
          h2: 'How you receive it',
          p: [
            'The licence appears in your browser right after you pay, and you get it by email. Some ways to pay take longer to confirm. Then it comes by email once they do.',
            'It is checked on your device, so it also works offline.',
          ],
        },
        { h2: 'If you change your mind', p: [`You have ${REFUND_DAYS} days to get your money back, for any reason. The refund page tells you how.`] },
        {
          h2: 'If something is wrong',
          p: [
            'The program comes without a warranty, as sections 15 and 16 of its license say. The rights the law gives you as a buyer stay yours, whatever this page says.',
            'The terms that count for you are the ones shown here on the day you bought.',
          ],
        },
      ],
    },
    {
      slug: 'privacy',
      title: 'Privacy',
      description: `Your images never leave your device. What ${NAME} stores, what it sends, and what happens when you buy.`,
      h1: 'Your images stay with you.',
      body: [
        {
          h2: 'Your images',
          p: [
            `${NAME} reads, compresses and measures your images on your device. They are never uploaded, and neither are their names.`,
            'Your open images, the results and your settings are kept in this browser, so a reload does not lose them. Remove the images in the app, or clear this site’s data in your browser, and they are gone.',
          ],
        },
        {
          h2: 'Visiting the site',
          p: [
            'Google Analytics counts visits for us: the page, the site you came from, your approximate location, your browser and device, how far you scroll, and whether you use a form or a link to another site. It never gets an image, a file name or what you type. Its advertising features are off.',
            'In the European Economic Area, the UK and Switzerland it sets no cookies. Elsewhere it sets two, _ga and _ga_7X9YGBH1HG, which tell a returning visitor from a new one.',
            'Cloudflare hosts the site and also counts page views and measures how fast the pages load, without cookies. Like any web host, it sees the internet address of the device that loads a page.',
          ],
          link: { label: 'How Google uses this data', href: 'https://policies.google.com/technologies/partner-sites' },
        },
        ...(!shopOpen ? [] : [{
          h2: `Buying ${NAME} Pro`,
          p: [
            'You pay on a page run by Stripe and its service Link, which ask for your email address, your billing address and how you want to pay. Their privacy policies apply there.',
            'We can see your name, your email address, your billing address and what you bought. We never see your full card number. We use this to send your licence, to answer you and to keep our books.',
          ],
        },
        {
          h2: 'Your licence',
          p: [
            'The licence holds a purchase number, how many people it is for and when it was bought. It does not hold your name or email address. It is kept in this browser.',
            'About once a month, while you are online, the app sends the purchase number to our licence server to see whether the purchase was refunded. If you ask for a lost licence, the server gets the email address you type in. If you withdraw from a purchase, it gets what you fill in, and passes it to us by email.',
            'The licence server looks purchases up at Stripe and keeps no database of its own. Cloudflare runs it, and Resend delivers its emails. Like any server, it sees the internet address of the device that calls it.',
          ],
        }]),
        {
          h2: 'Your say',
          p: lines(
            `${seller} is responsible for this site. We do not sell data.`,
            has(email, `To see, correct or delete what we hold about you, write to ${email}.`),
            shopOpen && 'You can also ask Link to delete what it holds. A licence you already have keeps working, but we can then no longer find it for you.',
          ),
        },
      ],
    },
    {
      slug: 'refunds',
      title: 'Refunds',
      description: `${NAME} Pro can be returned within ${REFUND_DAYS} days, for any reason.`,
      h1: `${REFUND_DAYS} days, no reason needed.`,
      body: [
        {
          h2: 'How to get your money back',
          p: lines(
            `Tell us within ${REFUND_DAYS} days of buying. You do not have to say why.`,
            'Fill in the short form on the withdrawal page. It asks for your name, your order and your email address.',
            has(email, `Or write to ${email} from the address you bought with.`),
          ),
        },
        {
          h2: 'What happens then',
          p: [
            'We refund the full price, with any tax you paid, the same way you paid. We do this within 14 days of hearing from you. Your bank may need a few days more to show it.',
            `Your licence ends with the refund. ${NAME} itself goes on working, with up to ${free} images per download.`,
          ],
        },
        {
          h2: 'Asking Link instead',
          p: ['Link, who took the payment, also handles refund requests, but by its own rules. It may ask for a reason. Asking us is simpler.'],
        },
        { h2: `After ${REFUND_DAYS} days`, p: ['If the program does not do what we said it does, tell us anyway. Your legal rights do not end with this offer.'] },
      ],
    },
    {
      slug: 'contact',
      title: 'Contact',
      description: `Who makes ${NAME} and how to reach us.`,
      h1: 'Who is behind this.',
      body: [
        { h2: seller, p: who },
        {
          h2: 'Before you write',
          p: [
            'Lost your licence? The app can send it again to the address you bought with.',
            'Want your money back? The withdrawal page is the quickest way.',
            `Found a bug? Open an issue on the ${NAME} page on GitHub. Please do not post your licence there.`,
          ],
        },
      ],
    },
    {
      slug: 'withdraw',
      title: 'Withdraw from a purchase',
      description: `Take back your purchase of ${NAME} Pro and get your money back.`,
      h1: 'Withdraw from contract here.',
      body: [
        {
          h2: 'Your right to withdraw',
          p: [
            `You can withdraw from your purchase within ${REFUND_DAYS} days, without giving a reason. In the EU and the UK the law gives consumers 14 days. We give everyone ${REFUND_DAYS}.`,
            'It is enough to send your withdrawal before the time is up.',
          ],
        },
        {
          h2: 'How it works',
          p: lines(
            'Fill in your name, the email address you bought with, and your order. The number on your receipt will do. If you cannot find it, write the date you bought.',
            'Then confirm. You get an email with what you sent and when we received it. Keep it as proof.',
            has(email, `If the form does not work, write to ${email}. That counts just the same.`),
          ),
        },
        {
          h2: 'Your money',
          p: ['We refund everything you paid, tax included, the same way you paid, within 14 days of receiving your withdrawal. It costs you nothing. Your licence ends with it.'],
        },
      ],
    },
  ]
}
