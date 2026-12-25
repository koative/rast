<p align="center">
  <img src="public/favicon.svg" width="72" height="72" alt="" />
</p>

<h1 align="center">CrispCompress</h1>

<p align="center">
  <strong>The smallest image that still looks the same.</strong><br />
  Measured against your original, on your device. Nothing is uploaded.
</p>

<p align="center">
  <a href="https://crispcompress.com/"><strong>Open CrispCompress →</strong></a>
</p>

![A photo filling the window with a white thread across it, the file size on the thread and every ready file along the bottom](docs/photo.webp)

"Quality 75" means nothing. Every encoder has its own scale and every photo reacts differently, so with one number some of your files are larger than they need to be while others show the damage.

CrispCompress turns it around. You say how closely people will look. It encodes, compares the finished file with your original using [SSIMULACRA2](https://github.com/cloudinary/ssimulacra2), a measure built on what people notice, and searches for the smallest file that passes. In AVIF, WebP, JPEG, PNG and JPEG XL, so the sizes you compare are sizes at the same look.

| Look | Means | Score |
|---|---|---|
| **Flickerproof** | No visible change even when you flip between the two in place | 90 |
| **Stareproof** | No visible difference side by side at full size | 80 |
| **Glanceproof** | Nothing looks wrong unless the original is right next to it | 70 |

The scores follow the scale the metric's authors publish. A score is a very good guess about people, not a guarantee about you, which is why there is a test.

## Features

- **Pull the thread.** Your photo fills the window with a thread across it: the finished file above, the original below. Pull it down and the file gets smaller. It catches at the smallest file that still looks the same; pull harder to go past.
- **Every ready file in view.** Three qualities per format, found for this photo, each with the same detail at actual pixels, its quality and its size. The smallest one that does what you asked for is picked. When nothing beats your file, your file is kept. A JPEG or HEIC is not tried as PNG, which would only make it larger.
- **Whole folders.** One table shows what everything would weigh for each look and format; click a cell to apply it. Tick some images to change, download or remove only those. Subfolders are kept, as a ZIP or straight into a folder in Chrome and Edge.
- **Blind test.** The same spot twice, one of them compressed, sides shuffled. Zoom in, move around, find the smaller file. If your tally is no better than guessing, use the smaller file.
- **See where it differs.** An overlay shows where a result departs from the original and how much.
- **A byte limit.** Say "200 KB" and no file is larger. It is a ceiling: a picture that looks the same at 40 KB stays at 40 KB.
- **Resize, names and web output.** Limit the longest side, rename files by a pattern, add widths for a responsive set, and copy the `<picture>` markup that matches the exported files.
- **Keeps your name on it.** Creator, copyright and licence fields travel into the results; the place and the camera don't.
- **Presets** for web pages, hero images, product photos, thumbnails and email.
- **Survives a reload, works on phones, and offline with every format you have used once.**

| Blind test | Many images | Phone |
|---|---|---|
| ![Blind test: the same detail twice, one of them compressed](docs/test.webp) | ![A grid of images above a table of what they would weigh in each look and format](docs/table.webp) | ![CrispCompress on a phone](docs/mobile.webp) |

## In the terminal

The same engine runs on Node 22+ and [Bun](https://bun.sh). From a checkout:

```sh
bun install
bun cli/crispcompress.ts images/ --out public/img
```

| Option | |
|---|---|
| `--out <folder>` | Where the copies go. The folder tree is kept and originals are never overwritten. |
| `--check` | Write nothing; exit with 1 when an image could be a third smaller or more. Files CrispCompress made are recognised and pass; animations and HDR images are left out. |
| `--look <look>` | `flicker`, `stare` (default) or `glance`. |
| `--format <list>` | `avif`, `webp`, `jpeg`, `png`, `png8`, `jxl`. By default each image gets the smallest one. |
| `--max-size <size>` | Stareproof, but never larger than a limit such as `200kb` (200,000 bytes). Where that is too little, the best-looking file that fits. Exits with 1 when an image can't be made to fit. |
| `--max-edge <px>` | Shrink images whose longest side is over this. |
| `--widths <list>` | Also write smaller widths, such as `480,960`. |
| `--json` | Results as JSON. |

## In GitHub Actions

Fails the job when a committed image could be a third smaller or more and still look the same, and lists them in the job summary:

```yaml
- uses: actions/checkout@v7
- uses: koative/crispcompress@main
  with:
    paths: public/img
```

`args` takes any of the options above, for example `args: --out dist/img --look glance`.

## Formats

| | App | Command line |
|---|---|---|
| **Reads** | JPEG, PNG, WebP, AVIF, HEIC/HEIF, JPEG XL, BMP, GIF (still images only) | JPEG, PNG, WebP, AVIF, HEIC/HEIF, JPEG XL |
| **Writes** | AVIF, WebP, JPEG, PNG-8, PNG, JPEG XL | the same |

Results keep the creator, copyright and licence fields (EXIF, IPTC or XMP in, XMP out). Everything else stays behind: location, camera data, thumbnails. JPEG XL results carry no fields. An original that is kept is your own file, untouched, metadata included. Colours are converted to sRGB.

## Keyboard

| Key | Action |
|---|---|
| <kbd>↓</kbd> <kbd>↑</kbd> | Pull the thread; three times to go past the catch |
| <kbd>Home</kbd> <kbd>End</kbd> | Original / smallest |
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> | Flickerproof / Stareproof / Glanceproof |
| <kbd>F</kbd> | Next format |
| <kbd>Space</kbd> (hold) | Show the original |
| <kbd>Z</kbd> | Closer / whole photo |
| <kbd>T</kbd> | Blind test |
| <kbd>←</kbd> <kbd>→</kbd> | Previous / next image |
| <kbd>?</kbd> | All shortcuts |

## Privacy

Files are read, encoded and measured in your browser and never sent anywhere. The page's Content Security Policy allows connections only to its own origin, to Google Analytics (which page was visited, never an image or its name; no advertising features, and no cookies in the EEA, the UK and Switzerland) and, in a build that sells Pro, to the licence server, which gets a purchase number and never an image. On crispcompress.com, Cloudflare Web Analytics also counts page views and measures loading times, without cookies. Session data stays in this browser's storage until you clear it.

## How it works

```mermaid
flowchart LR
  A[Image] --> B[Decode, resize]
  B --> C[Encode at one quality]
  C --> D[Decode the result]
  D --> E[SSIMULACRA2<br/>against the original]
  E -->|not there yet| C
  E -->|smallest that passes| F[Result]
```

- **Codecs** are the [jSquash](https://github.com/jamsinclair/jSquash) WebAssembly builds of the Squoosh codecs, because browsers' own encoders differ from each other and can't write AVIF or JPEG XL.
- **The measure** is a small Rust crate in [`crates/look`](crates/look), compiled to WebAssembly. It keeps the original's half of the work, so comparing another candidate costs less than the first one.
- **The search** ([`src/engine/solve.ts`](src/engine/solve.ts)) interpolates between measured attempts instead of trying every quality. Large images are searched on a sample of about one megapixel, then checked and corrected on the full image: the score you see is always the score of the file you get.
- Work runs in a pool of Web Workers sized to the machine. Each codec is downloaded the first time it is used.

## Develop

Requires [Bun](https://bun.sh).

```sh
bun install
bun run dev      # http://localhost:5173
bun test
bun run lint
bun run build    # type-check and build into dist/
```

`src/engine/look/look.wasm` is committed, so Rust is only needed to change the crate: `scripts/build-wasm.sh`.

```
src/engine/   codecs, search, scoring, worker pool, file ingest, export
src/state/    session store, picks, settings, IndexedDB persistence
src/ui/       React components
crates/look/  SSIMULACRA2 scorer (Rust)
cli/          command line tool
pages/        text of the search, price and legal pages, turned into HTML at build time
server/       licence server for Pro (Cloudflare Worker) and its setup guide
sw/           service worker template
licenses/     upstream licenses the npm packages don't ship
```

The product's name lives in [`src/brand.ts`](src/brand.ts) and its address in `homepage` in `package.json`; the build puts both everywhere else.

## CrispCompress Pro

The published app is free for downloads of up to 20 images at a time. A Pro licence takes that limit away and pays for the work on it. What is sold, by whom and where stands in [`shop.json`](shop.json); while its `buyUrl` is empty, nothing is sold and nothing is limited. The command line tool and the action never have a limit.

The source is free under the GPL, this part included: you may build your own copy without it. [`server/README.md`](server/README.md) explains the licence server.

## Deploy

A static site with relative URLs: `dist/` works at a domain root or under any path. Pull requests are tested and built; Cloudflare builds every push to `main` and publishes it ([`wrangler.jsonc`](wrangler.jsonc)). To deploy a fork, change `homepage` in `package.json`, the names in `wrangler.jsonc` and the Google Analytics ID in `src/visit.ts`, then connect the repository under **Workers & Pages** with the build command `bun test && bun run lint && bun run build`.

The Content Security Policy ships as a `<meta>` tag added at build time, so it holds on any host. [`public/_headers`](public/_headers) adds what only a header can do. Its two `Cross-Origin` headers let the page use threads, which halve the time a large AVIF takes; a host that can't send them works too, on one thread per image.

## License

CrispCompress is free software, licensed under the [GNU General Public License v3.0 or later](LICENSE).

Copyright (C) 2026 Koative LLC

**Why GPL:** PNG-8 uses [libimagequant](https://github.com/ImageOptim/libimagequant) (the engine behind pngquant), which is GPL-3.0-or-later, and every build that includes it is a GPL work as a whole. In practice: use, change and redeploy CrispCompress freely; if you distribute it or a modified version, including by hosting it (the browser downloads the code), keep it under the GPL and publish your source.

Everything else in the build is under permissive or GPL-compatible licenses:

| Component | Used for | License |
|---|---|---|
| [jSquash](https://github.com/jamsinclair/jSquash) | encoders, decoders, resizing | Apache-2.0 |
| [libavif](https://github.com/AOMediaCodec/libavif) + [libaom](https://aomedia.googlesource.com/aom) | AVIF | BSD-2-Clause (+ AOMedia patent license) |
| [libwebp](https://chromium.googlesource.com/webm/libwebp) | WebP | BSD-3-Clause |
| [MozJPEG](https://github.com/mozilla/mozjpeg) | JPEG | IJG, BSD-3-Clause, zlib |
| [OxiPNG](https://github.com/shssoichiro/oxipng) | PNG | MIT |
| [libjxl](https://github.com/libjxl/libjxl) (+ Highway, skcms, Brotli) | JPEG XL | BSD-3-Clause (+ Apache-2.0/BSD, MIT) |
| [libimagequant](https://github.com/ImageOptim/libimagequant) | PNG-8 | GPL-3.0-or-later |
| [libheif](https://github.com/strukturag/libheif) + [libde265](https://github.com/strukturag/libde265) via libheif-js | HEIC input | LGPL-3.0 |
| [fast-ssim2](https://crates.io/crates/fast-ssim2) and other Rust crates | quality score | MIT, BSD, Apache-2.0, Zlib |
| React, Zustand, client-zip, Lucide | interface, ZIP export, icons | MIT, ISC |
| [Archivo](https://github.com/Omnibus-Type/Archivo) | typeface | OFL-1.1 |

The full texts ship with every build as `licenses.txt`, linked from the start page and the keyboard panel.

The sample photos in `public/samples/` and in the screenshots are AI-generated.

## Credits

Built on the codecs of [Squoosh](https://github.com/GoogleChromeLabs/squoosh) by way of [jSquash](https://github.com/jamsinclair/jSquash), and on Cloudinary's [SSIMULACRA2](https://github.com/cloudinary/ssimulacra2).

Made by [koative](https://koative.com)
