import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { isSelling, NOT_FOUND, shopPages, shopProblem, type LegalPage, type Shop } from './pages/legal.ts'
import { PAGES, type Page } from './pages/pages.ts'
import { NAME } from './src/brand.ts'
import { strip } from './src/ui/strip.ts'

const ROOT = fileURLToPath(new URL('.', import.meta.url))
const PACKAGE = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
/** The repository this build is made from, so a fork's app and notices point at the fork. */
const SOURCE_URL = String(PACKAGE.repository.url).replace(/^git\+/, '').replace(/\.git$/, '')

/** Where this build is published; canonical URLs, the sitemap and the social card are built from it. */
const SITE = String(PACKAGE.homepage)

/** What is sold and by whom. SHOP_FILE builds with another one: a sandbox, or a test. */
const SHOP_FILE = resolve(process.env.SHOP_FILE ?? join(ROOT, 'shop.json'))
const SHOP: Shop = JSON.parse(readFileSync(SHOP_FILE, 'utf8'))
const SHOP_PROBLEM = shopProblem(SHOP)
if (SHOP_PROBLEM) throw new Error(SHOP_PROBLEM)
const DOCS = shopPages(SHOP)

/**
 * Relative base: every URL in the build resolves against the page, so the same build works at a domain
 * root or under any path, without naming it here.
 */
const BASE = './'

// Codec packages locate their .wasm via `new URL(…, import.meta.url)`; pre-bundling would break those URLs.
const WASM_PACKAGES = [
  '@jsquash/avif',
  '@jsquash/jpeg',
  '@jsquash/jxl',
  '@jsquash/oxipng',
  '@jsquash/png',
  '@jsquash/resize',
  '@jsquash/webp',
  'libheif-js',
  'libimagequant-wasm',
]

/**
 * Production pages carry their Content Security Policy as a meta tag, so it holds on any host. connect-src backs "your images
 * never leave your device": nothing can be sent anywhere but to the app's own origin, to Google Analytics and, once Pro is
 * sold, to the licence server. That no image or file name is in what those get is up to the code: keep them out of the
 * title, the address and every gtag() call. (frame-ancestors is ignored in meta tags, so it is in public/_headers.)
 * Dev skips the policy so Vite's inline HMR preamble keeps working.
 */
const GOOGLE_SCRIPT = 'https://www.googletagmanager.com'
const GOOGLE_COUNTS = `${GOOGLE_SCRIPT} https://*.google-analytics.com`
/** Cloudflare adds its Web Analytics script to the pages itself; it reports to /cdn-cgi/rum on our own origin. */
const CLOUDFLARE_SCRIPT = 'https://static.cloudflareinsights.com'
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval' ${GOOGLE_SCRIPT} ${CLOUDFLARE_SCRIPT}`,
  "worker-src 'self' blob:",
  `img-src 'self' blob: data: ${GOOGLE_COUNTS}`,
  "style-src 'self'",
  "font-src 'self'",
  `connect-src 'self' ${GOOGLE_COUNTS}${SHOP.api && ` ${new URL(SHOP.api).origin}`}`,
  "object-src 'none'",
  // 'self', not 'none': the search pages sit one folder down and point their relative URLs back at the root.
  "base-uri 'self'",
  "form-action 'none'",
].join('; ')

function contentSecurityPolicy(): Plugin {
  return {
    name: 'csp',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
    ],
  }
}

/** The one font file every page needs. */
const LATIN_FONT = /archivo-latin-standard-normal.*\.woff2$/

/** Fetches the font along with the styles. Found only through them, it came late and moved the lines it changed. */
function fontPreload(): Plugin {
  return {
    name: 'font-preload',
    apply: 'build',
    transformIndexHtml: (_html, { bundle }) => {
      const font = Object.keys(bundle ?? {}).find((file) => LATIN_FONT.test(file))
      if (!font) throw new Error('font preload: the latin font is missing from the build')
      // At the end of the head: search pages move the base of relative addresses before it.
      return [{ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `./${font}`, crossorigin: '' }, injectTo: 'head' }]
    },
  }
}

const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

/** The action, not `npx`: nobody may be sent to an npm name before we own it. */
const ACTION_EXAMPLE = `- uses: ${new URL(SOURCE_URL).pathname.slice(1)}@main
  with:
    paths: public/img`

/** Swaps one exact piece of the built page, and fails the build rather than ship a page with the old text. */
function swap(html: string, from: string | RegExp, to: string): string {
  const next = html.replace(from, () => to)
  if (next === html) throw new Error(`search pages: ${from} not found in the built index.html`)
  return next
}

/** The page that promises whole folders has to say what they cost. */
const FOLDER_PRICE = {
  h2: `Up to ${SHOP.free} at a time for free`,
  p: [`You see what the whole folder would save before you pay anything, and download ${SHOP.free} images at a time as often as you like. Pro downloads all of them in one go: $${SHOP.price} once, no subscription.`],
}

/** A link to a search page, in the words people search for. */
function pageLink(slug: string): string {
  const page = PAGES.find((p) => p.slug === slug)
  if (!page) throw new Error(`search pages: nothing at ${slug} to link to`)
  return `<a class="link" href="./${slug}/">${escapeHtml(page.name)}</a>`
}

/** Tells search engines what this page is called and where it belongs. */
const pageData = (page: Page, url: string) =>
  JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebPage', '@id': url, url, name: page.title, description: page.description, isPartOf: { '@id': `${SITE}#site` } },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: NAME, item: SITE },
          { '@type': 'ListItem', position: 2, name: page.name, item: url },
        ],
      },
    ],
  })

const onStrip = (text: string) => `<span class="l"><span>${escapeHtml(strip(text))}</span></span>`

/** The name follows a title only where a result page has room for both. */
const titled = (title: string) => (`${title} | ${NAME}`.length <= 60 ? `${title} | ${NAME}` : title)

function searchPage(html: string, page: Page): string {
  const url = `${SITE}${page.slug}/`
  const parts: Page['body'] = [...page.body, ...(isSelling(SHOP) && page.slug === 'bulk-image-compressor' ? [FOLDER_PRICE] : [])]
  const body = parts
    .map(({ h2, p, link }) => {
      const more = link ? `<p>${pageLink(link)}</p>` : ''
      return `<section><h2>${escapeHtml(h2)}</h2><div>${p.map((text) => `<p>${escapeHtml(text)}</p>`).join('')}${more}</div></section>`
    })
    .join('\n')
  let out = swap(html, /<title>[^<]*<\/title>/, `<base href="../" /><title>${escapeHtml(titled(page.title))}</title>`)
  out = swap(out, /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, `<meta name="description" content="${escapeHtml(page.description)}" />`)
  out = swap(out, `<link rel="canonical" href="${SITE}"`, `<link rel="canonical" href="${url}"`)
  out = swap(out, `<meta property="og:url" content="${SITE}"`, `<meta property="og:url" content="${url}"`)
  out = swap(out, /<meta property="og:title" content="[^"]*"/, `<meta property="og:title" content="${escapeHtml(page.h1)}"`)
  out = swap(out, /<meta property="og:description" content="[^"]*"/, `<meta property="og:description" content="${escapeHtml(page.description)}"`)
  out = swap(out, /(?<=<script type="application\/ld\+json">)[\s\S]*?(?=<\/script>)/, pageData(page, url))
  out = swap(out, /(?<=<h1 class="say">)[\s\S]*?(?=<\/h1>)/, onStrip(page.h1))
  out = swap(out, /(?<=<p class="more">)[\s\S]*?(?=<\/p>)/, onStrip(page.lead))
  out = swap(out, /<!--body-->[\s\S]*<!--\/body-->/, body)
  return swap(
    out,
    '<div id="root">',
    `<div id="root" data-page="${page.slug}" data-formats="${page.formats.join(' ')}" data-max-bytes="${page.maxBytes ?? ''}" data-max-edge="${page.maxEdge ?? ''}">`,
  )
}

/** The three fields the law wants; src/doc.ts sends them. */
const WITHDRAW_FORM = `<section><h2>Your withdrawal</h2><form class="withdraw">
<label>Your name <input name="name" autocomplete="name" maxlength="200" required /></label>
<label>Order number, or the date you bought <input name="order" maxlength="200" required /></label>
<label>Email address you bought with <input name="email" type="email" autocomplete="email" maxlength="200" required /></label>
<button type="submit" class="go">Confirm withdrawal</button>
<p role="status"></p>
</form></section>`

function docPage(template: string, page: LegalPage): string {
  const body = page.body.map(({ h2, p, link }) => {
    const more = link ? `<a class="go" href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>` : ''
    return `<section><h2>${escapeHtml(h2)}</h2><div>${p.map((text) => `<p>${escapeHtml(text)}</p>`).join('')}${more}</div></section>`
  })
  if (page.slug === 'withdraw') body.unshift(WITHDRAW_FORM)
  let out = swap(template, '%TITLE%', escapeHtml(page.title))
  out = swap(out, '%DESCRIPTION%', escapeHtml(page.description))
  out = swap(out, '%URL%', `${SITE}${page.slug}/`)
  out = swap(out, '%H1%', escapeHtml(page.h1))
  return swap(out, '<!--body-->', body.join('\n'))
}

/** What the price is for search engines: free, and Pro once it is sold. */
const OFFERS = JSON.stringify([
  { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'USD' },
  ...(isSelling(SHOP) ? [{ '@type': 'Offer', name: 'Pro', price: String(SHOP.price), priceCurrency: 'USD', url: `${SITE}pricing/` }] : []),
])

/** Fills in the names and links of index.html, then builds the other pages, sitemap.xml and robots.txt. */
function pages(): Plugin {
  const links = ['<a class="link" href="./">Image compressor</a>', ...PAGES.map((p) => pageLink(p.slug))].join('\n')
  const shop = DOCS.map((p) => `<a class="link" href="./${p.slug}/">${p.slug === 'withdraw' ? 'Withdraw from contract here' : escapeHtml(p.title)}</a>`)
  shop.push(`<a class="link" href="${SOURCE_URL}">Source code</a>`)
  return {
    name: 'pages',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) =>
        html
          .replaceAll('%NAME%', NAME)
          .replaceAll('%SITE%', SITE)
          .replaceAll('%SOURCE%', SOURCE_URL)
          .replaceAll('%ACTION%', escapeHtml(ACTION_EXAMPLE))
          .replaceAll('%OFFERS%', OFFERS)
          .replace('<!--pages-->', links)
          .replace('<!--shop-->', `<nav aria-label="${NAME}">${shop.join('\n')}</nav>`),
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const index = bundle['index.html']
        if (index?.type !== 'asset') throw new Error('search pages: index.html is missing from the build')
        const html = String(index.source)
        for (const page of PAGES) {
          this.emitFile({ type: 'asset', fileName: `${page.slug}/index.html`, source: searchPage(html, page) })
        }
        const doc = bundle['doc.html']
        if (doc?.type !== 'asset') throw new Error('pages: doc.html is missing from the build')
        for (const page of DOCS) {
          this.emitFile({ type: 'asset', fileName: `${page.slug}/index.html`, source: docPage(String(doc.source), page) })
        }
        // The host answers every unknown address with this file, at any depth, so its links start at the site's root.
        const lost = swap(docPage(String(doc.source), NOT_FOUND), '<base href="../"', `<base href="${new URL(SITE).pathname}"`)
        this.emitFile({ type: 'asset', fileName: '404.html', source: swap(lost, /<link rel="canonical"[^>]*>/, '') })
        delete bundle['doc.html']
        const urls = [SITE, ...[...PAGES, ...DOCS].map((p) => `${SITE}${p.slug}/`)]
        this.emitFile({
          type: 'asset',
          fileName: 'sitemap.xml',
          source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u}</loc></url>`).join('\n')}\n</urlset>\n`,
        })
        this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `User-agent: *\nAllow: /\n\nSitemap: ${SITE}sitemap.xml\n` })
      },
    },
  }
}

/**
 * Emits sw.js: the app shell (entry JS/CSS, latin fonts, icons) is precached so the app opens offline;
 * codec chunks and wasm are cached the first time they are used. URLs are relative to the worker's scope.
 */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const shell = ['./', './favicon.svg', './manifest.webmanifest', './icons/icon-192.png']
      for (const file of Object.values(bundle)) {
        const entryChunk = file.type === 'chunk' && file.isEntry
        const entryCss = file.type === 'asset' && file.fileName.endsWith('.css')
        // Without it a tab that outlives a deploy could not read its next image.
        const worker = file.fileName.includes('codec.worker')
        const latinFont = file.type === 'asset' && LATIN_FONT.test(file.fileName)
        if (entryChunk || entryCss || worker || latinFont) shell.push(`./${file.fileName}`)
      }
      const version = createHash('sha256').update(shell.join('\n')).digest('hex').slice(0, 12)
      const source = readFileSync(new URL('./sw/service-worker.js', import.meta.url), 'utf8')
        .replace('__VERSION__', version)
        .replace('__SHELL__', JSON.stringify(shell))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}

/**
 * Finds a dependency the way Node does: the nearest node_modules walking up from its dependent's real path
 * (isolated installs keep a package's dependencies beside its real directory, not under the symlink).
 */
function packageDir(name: string, from: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate)
    if (dir === dirname(dir)) throw new Error(`license notices: ${name} is not installed (needed by ${from})`)
  }
}

/** LICENSE / COPYING / NOTICE files a package ships, including jSquash's codec/LICENSE.codec.md. */
function noticeFiles(dir: string, depth = 0): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && depth < 2) found.push(...noticeFiles(path, depth + 1))
    } else if (/^(licen[cs]e|copying|notice)\b/i.test(entry.name) && !/\.([cm]?js|ts|json|css|wasm)$/.test(entry.name)) {
      found.push(path)
    }
  }
  return found.sort()
}

/**
 * licenses.txt: the app's GPL notice, then every bundled dependency (walked transitively) with the license
 * files it ships, then the upstream codec libraries compiled into those packages' wasm (licenses/*.txt, which
 * the packages don't ship themselves), then the GPL text. Identical texts are printed once.
 */
function licenseNotices(): string {
  const packages = new Map<string, { name: string; version: string; license: string }>()
  const visit = (deps: Record<string, string> | undefined, from: string) => {
    for (const name of Object.keys(deps ?? {})) {
      const dir = packageDir(name, from)
      if (packages.has(dir)) continue
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
      packages.set(dir, { name, version: pkg.version, license: pkg.license ?? 'see license file' })
      visit(pkg.dependencies, dir)
    }
  }
  visit(PACKAGE.dependencies, ROOT)
  // Packages only the website bundles are devDependencies, so the command line tool installs without them.
  // Leaving out the known tools, not listing the bundled ones, means a new package is credited by default.
  const tools = /^(@types\/.*|@vitejs\/.*|oxlint|typescript|vite)$/
  visit(Object.fromEntries(Object.entries<string>(PACKAGE.devDependencies).filter(([name]) => !tools.test(name))), ROOT)
  const sorted = [...packages].sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const upstream = readdirSync(join(ROOT, 'licenses')).filter((f) => f.endsWith('.txt')).sort()

  const rule = '='.repeat(78)
  const printed = new Map<string, string>()
  const section = (title: string, text: string) => {
    const hash = createHash('sha256').update(text.trim()).digest('hex')
    const first = printed.get(hash)
    if (!first) printed.set(hash, title)
    return `${rule}\n${title}\n${rule}\n\n${first ? `Same text as ${first} above.` : text.trim()}\n\n`
  }

  let out = `${NAME}
Copyright (C) 2026 Koative LLC

${NAME} is free software: you can redistribute it and/or modify it under the terms of the GNU General
Public License as published by the Free Software Foundation, either version 3 of the License, or (at your
option) any later version. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY;
without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU
General Public License, printed at the end of this file, for more details.

Complete source code: ${SOURCE_URL}

This build includes the third-party software below, each under its own license.

Packages:
${sorted.map(([, p]) => `  ${p.name} ${p.version} (${p.license})`).join('\n')}

Codec libraries compiled into those packages:
${upstream.map((f) => `  ${readFileSync(join(ROOT, 'licenses', f), 'utf8').split('\n')[0]}`).join('\n')}

`
  for (const [dir, p] of sorted) {
    for (const file of noticeFiles(dir)) {
      out += section(`${p.name} ${p.version}: ${relative(dir, file)}`, readFileSync(file, 'utf8'))
    }
  }
  for (const f of upstream) {
    const [title, ...text] = readFileSync(join(ROOT, 'licenses', f), 'utf8').split('\n')
    out += section(title, text.join('\n'))
  }
  return out + section(`GNU General Public License v3 (${NAME}, libimagequant)`, readFileSync(join(ROOT, 'LICENSE'), 'utf8'))
}

/** Serves licenses.txt in dev and emits it with the build, where the app links to it. */
function licenses(): Plugin {
  return {
    name: 'license-notices',
    configureServer(server) {
      server.middlewares.use('/licenses.txt', (_req, res) => {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end(licenseNotices())
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: licenseNotices() })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: BASE,
  plugins: [react(), pages(), contentSecurityPolicy(), fontPreload(), serviceWorker(), licenses()],
  define: { __SOURCE_URL__: JSON.stringify(SOURCE_URL) },
  resolve: { alias: [{ find: /^.*\/shop\.json$/, replacement: SHOP_FILE }] },
  build: { rolldownOptions: { input: ['index.html', 'doc.html'] } },
  optimizeDeps: { exclude: WASM_PACKAGES },
  worker: {
    format: 'es',
    // Not the default name: browsers that visited before the site sent the headers in public/_headers keep that worker
    // without them, and a page that has them refuses to run it.
    rolldownOptions: { output: { entryFileNames: 'assets/[name]-[hash].iso.js' } },
  },
})
