# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vite + React + TypeScript, Bun as package manager, script runner and test runner. Image codecs are WebAssembly (jSquash: MozJPEG, libwebp, libavif, OxiPNG, libjxl; libimagequant; libheif for HEIC input) running in a Web Worker pool. The perceptual metric (SSIMULACRA2) is our own small Rust crate in `crates/look`, compiled to SIMD WebAssembly and committed, so building the app needs no Rust. Deployed as a static site on Cloudflare; the only server code is the licence server in `server/` (a Cloudflare Worker without a database). The address is `homepage` in package.json, and canonical URLs, the sitemap and the social card follow it. License: GPL-3.0-or-later, because the bundled libimagequant (lossy PNG) is GPL; the build ships every third-party license in licenses.txt and links to its source.

## Users

Those who pay: agencies, freelancers, shop and content teams who deliver folders of images and answer for how they look. Those who bring them: developers and site owners who care about every byte. Photographers come later, they mostly need JPEG. Sessions range from inspecting a handful of images closely to running a folder of hundreds.

## Product Purpose

CrispCompress makes the smallest copy of an image that still looks the same. You choose how closely people will look (Flickerproof, Stareproof, Glanceproof) or a file size limit; it searches every enabled format for the smallest file that passes, measured against the original, and picks the lightest. Every other ready file stays one click away, for one image or for all of them. Download one file, a ZIP or folder that keeps the tree, or a responsive set with ready-made `<picture>` code. Success: the user leaves with files they trust, without having guessed a quality number and without uploading anything.

## Positioning

Other compressors ask for a quality number (Squoosh, one image) or choose one for you and don't show how it came out (TinyPNG and its many followers). A quality number is not a look: the scales differ per encoder and the outcome differs per image. CrispCompress compares formats at equal measured look, so size is the only thing left to compare, and it lets you test the claim blind.

## Business Model

- **Free:** everything for one image, and downloads of up to 20 images at a time, as many as you like. No account. The CLI and the GitHub Action have no limit.
- **Pro, $39 once per person:** no limit on images per download. All updates of the current app. 30 days to return it, no reason needed. No subscription.
- The offer comes at the moment of the download, after every saving has been measured and shown, with the free download beside it. A folder over the free size says so early.
- Nothing is sold, and nothing is limited, until `shop.json` has a link to buy with. The build refuses a link without the seller's address, email, licence server and key.
- Seller: Koative LLC. Payment and tax: Stripe Managed Payments (Link is the merchant). The licence is a signed text checked on the device; `server/README.md` has the setup.
- The source stays free under GPL-3.0-or-later. Anyone may build a copy without the limit, and that is accepted: a licence pays for the official app and the work on it. Never write a term that restricts what the GPL allows.
- Not built and not promised: hosted API, team accounts, ads.

## Operating Context

- Desktop browser first; folder selection and folder drag-and-drop work on all desktop browsers; saving into a folder (`showDirectoryPicker`) is Chromium-only, elsewhere ZIP.
- Everything runs locally; files never leave the device. Works on any static host (no cross-origin isolation required).
- Searching costs several encodes per format, so large images are searched on a sample and verified in full; results stream in, the chosen look first.

## Capabilities and Constraints

- Input: JPEG, PNG, WebP, AVIF, GIF, BMP, HEIC/HEIF, JPEG XL. Animations are refused with a reason, never flattened.
- Output: AVIF, WebP, JPEG (MozJPEG), PNG (lossless, OxiPNG), PNG-8 (256 colours, libimagequant); JPEG XL off by default. A JPEG or HEIC source is not tried as PNG unless PNG is all that is asked for.
- Looks are SSIMULACRA2 targets: 90, 80, 70. Their descriptions follow the metric's own published scale and must not promise more than it does ("an average observer").
- Resize by longest side; a byte limit, which is a ceiling and never makes a file larger than Stareproof needs; sizes count in thousands (200 KB is 200,000 bytes); responsive widths and file names at export; presets that set these together.
- With several images: a table of what every look and format would weigh in total, applied to all or to the ticked ones, with undo. Removing images can be undone while the notice shows. Downloads wait until every image has its result.
- Not built, though people ask similar tools for it: cropping, exact width × height, a size budget for a whole folder, keeping the colour profile, a plugin for Lightroom, saved presets of one's own.
- Of the metadata only creator, copyright and licence fields are carried into outputs; location, camera data and thumbnails never are. A kept original is the untouched file.
- UI language: English.

## Brand Commitments

- Name: CrispCompress (before that Rastero, Rast and Stareproof). It says what it does: it compresses, and the picture stays crisp. Stareproof lives on as the middle look and the verdict: stare all you like, you won't find the difference.
- The mark is a ring on a thread: what you pull to make the file smaller.
- The photograph is the interface and its only colour. Its surround is neutral, because surrounding colour changes how a photo is seen.
- The thread catches just before the loss shows. That catch is the product in one gesture.
- Voice: plain, short, a little dry. It explains what happened and doesn't cheer.
- Must not feel like: a settings-heavy pro tool, a developer console, a SaaS landing page.

## Evidence on Hand

- The start page's thread runs over real files: the sample photo and what this engine made of it at seven qualities. Its figures are checked by a test.
- No users, testimonials or usage statistics exist; none may be invented.
- Search demand looked up in December 2026 (US, monthly): image compressor 49,500 (difficulty 86), png to avif 1,000 (17), webp to avif 880 (22), compress webp 880 (27), compress image without losing quality 480 (26), bulk image compressor 480 (25), png to webp 14,800 (43), compress png 12,100 (53). The search pages in `pages/` go after the winnable ones.

## Product Principles

1. Ask one question: how closely will people look? Everything else has a good default.
2. Never show a size without its look: every figure belongs to a measured, finished file.
3. Say when it didn't work: a result that misses its look is marked, and the original wins when nothing beats it.
4. Private by construction: images never leave the device, nothing needs an account. Outside requests: page views to Google Analytics (after the page has loaded; no cookies in the EEA, the UK and Switzerland) and to Cloudflare Web Analytics (with loading times), and the licence server for those who buy, which gets a purchase number and never an image.
5. One image or a thousand: the same flow handles both.
