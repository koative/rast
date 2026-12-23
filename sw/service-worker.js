/* Service worker: offline after first use. The build fills in VERSION and SHELL (scope-relative). */
const VERSION = '__VERSION__'
/** Path the app is served under (e.g. '/rast/' on GitHub Pages); other sites on the origin are left alone. */
const BASE = new URL(self.registration.scope).pathname
const SHELL = __SHELL__
// The 'rastero-' prefix is the product's first name; keeping it lets this worker clear the old build's caches.
const SHELL_CACHE = `rastero-shell-${VERSION}`
const ASSET_CACHE = `rastero-assets-${VERSION}`

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      // Past the browser's own cache: GitHub Pages lets it keep the previous page for ten minutes.
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => {
        // Tabs opened before this build still ask for the files of the one before it, which the server no longer has.
        // Names come back in the order they were made.
        const before = keys.filter((k) => k.startsWith('rastero-shell-') && k !== SHELL_CACHE).at(-1)?.slice('rastero-shell-'.length)
        const keep = [VERSION, before].flatMap((v) => [`rastero-shell-${v}`, `rastero-assets-${v}`])
        return Promise.all(keys.filter((k) => k.startsWith('rastero-') && !keep.includes(k)).map((k) => caches.delete(k)))
      })
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return

  // Pages: always try the network for a fresh deploy, fall back to the cached shell offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          // Only the start page is the offline shell; a search page saved here would replace it.
          if (url.pathname === BASE) {
            const copy = response.clone()
            caches.open(SHELL_CACHE).then((cache) => cache.put(BASE, copy))
          }
          return response
        })
        // Search pages would look for the shell's relative files in their own folder: go to the start page.
        .catch(() => (url.pathname === BASE ? caches.match(BASE, { cacheName: SHELL_CACHE }) : Response.redirect(BASE))),
    )
    return
  }

  // Hashed build files and samples never change under the same URL: cache on first use (codecs included).
  if (url.pathname.startsWith(`${BASE}assets/`) || url.pathname.startsWith(`${BASE}samples/`)) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        // Any of our caches: also the one of the build before.
        const hit = await caches.match(request)
        if (hit) return hit
        const response = await fetch(request)
        if (response.ok) cache.put(request, response.clone())
        return response
      }),
    )
  }
})
