const ID = 'G-7X9YGBH1HG'

/** There the law asks for consent before a cookie. We ask nobody, so Google sets none. */
const NO_COOKIES = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB CH'.split(' ')

/**
 * Counts the visit with Google Analytics. Call it only once the address holds no purchase or licence.
 * (Don't put "analytics" in this file's name: ad blockers stop files called that, and the app would stop with it.)
 */
export function countVisit(): void {
  if (!import.meta.env.PROD) return
  const queue: unknown[] = ((window as { dataLayer?: unknown[] }).dataLayer = [])
  // Google reads the arguments object itself; it takes an array for something else.
  const gtag: (...args: unknown[]) => void = function () {
    queue.push(arguments)
  }
  gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' })
  gtag('consent', 'default', { analytics_storage: 'denied', region: NO_COOKIES })
  gtag('js', new Date())
  gtag('config', ID, { allow_google_signals: false, allow_ad_personalization_signals: false })
  // Google's file is larger than all the code the page starts with, so it waits until the page is done.
  addEventListener('load', () => {
    const add = () => {
      const script = document.createElement('script')
      script.src = `https://www.googletagmanager.com/gtag/js?id=${ID}`
      document.head.append(script)
    }
    // Safari has no requestIdleCallback.
    if ('requestIdleCallback' in window) requestIdleCallback(add, { timeout: 4000 })
    else setTimeout(add, 1000)
  })
}
