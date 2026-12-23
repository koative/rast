# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vite + React + TypeScript, Bun as package manager, script runner and test runner. Image codecs are WebAssembly (jSquash: MozJPEG, libwebp, libavif, OxiPNG, libjxl; libimagequant; libheif for HEIC input) running in a Web Worker pool. The perceptual metric (SSIMULACRA2) is our own small Rust crate in `crates/look`, compiled to SIMD WebAssembly and committed, so building the app needs no Rust. Deployed as a static site on GitHub Pages; the address is `homepage` in package.json, and canonical URLs, the sitemap and the social card follow it. License: GPL-3.0-or-later, because the bundled libimagequant (lossy PNG) is GPL; the build ships every third-party license in licenses.txt and links to its source.

## Users

Primarily developers and site owners who ship images on web pages and care about every byte. Designers, photographers and shop owners are a secondary audience: they want a smaller file fast and judge by eye. Sessions range from inspecting a handful of images closely to running a folder of hundreds.

## Product Purpose

Stareproof makes the smallest copy of an image that still looks the same. You choose how closely people will look (Flickerproof, Stareproof, Glanceproof) or a file size limit; it searches every enabled format for the smallest file that passes, measured against the original, and picks the lightest. Every other ready file stays one click away, for one image or for all of them. Download one file, a ZIP or folder that keeps the tree, or a responsive set with ready-made `<picture>` code. Success: the user leaves with files they trust, without having guessed a quality number and without uploading anything.

## Positioning

Other compressors ask for a quality number (Squoosh, one image) or choose one for you and don't show how it came out (TinyPNG and its many followers). A quality number is not a look: the scales differ per encoder and the outcome differs per image. Stareproof compares formats at equal measured look, so size is the only thing left to compare, and it lets you test the claim blind.

## Business Model

Open core. The web app, engine, CLI and GitHub Action are free under the GPL and stay that way; they earn the trust and the traffic. A paid tier may come later around things that need a server or a team (hosted API, shared presets, history). Nothing of that is built, promised or hinted at in the product.

## Operating Context

- Desktop browser first; folder selection and folder drag-and-drop work on all desktop browsers; saving into a folder (`showDirectoryPicker`) is Chromium-only, elsewhere ZIP.
- Everything runs locally; files never leave the device. Works on any static host (no cross-origin isolation required).
- Searching costs several encodes per format, so large images are searched on a sample and verified in full; results stream in, the chosen look first.

## Capabilities and Constraints

- Input: JPEG, PNG, WebP, AVIF, GIF (first frame), BMP, HEIC/HEIF, JPEG XL.
- Output: AVIF, WebP, JPEG (MozJPEG), PNG (lossless, OxiPNG), PNG-8 (256 colours, libimagequant); JPEG XL off by default.
- Looks are SSIMULACRA2 targets: 90, 80, 70. Their descriptions follow the metric's own published scale and must not promise more than it does ("an average observer").
- Resize by longest side; a byte limit instead of a look; responsive widths and file names at export; presets that set these together.
- With several images: a table of what every look and format would weigh in total, applied to all or to the ticked ones, with undo. Removing images has no undo.
- Not built, though people ask similar tools for it: cropping, exact width × height, a size budget for a whole folder.
- Metadata (EXIF, GPS) is not carried over into outputs.
- UI language: English.

## Brand Commitments

- Name: Stareproof (formerly Rast, before that Rastero). Stare all you like, you won't find the difference. The name is also the middle look and the verdict.
- The mark is a ring on a thread: what you pull to make the file smaller.
- The photograph is the interface and its only colour. Its surround is neutral, because surrounding colour changes how a photo is seen.
- The thread catches just before the loss shows. That catch is the product in one gesture.
- Voice: plain, short, a little dry. It explains what happened and doesn't cheer.
- Must not feel like: a settings-heavy pro tool, a developer console, a SaaS landing page.

## Evidence on Hand

- The start page's thread runs over real files: the sample photo and what this engine made of it at seven qualities. Its figures are checked by a test.
- No users, testimonials or usage statistics exist; none may be invented.
- Search demand looked up in December 2026 (US, monthly): image compressor 49,500 (difficulty 86), png to avif 1,000 (17), webp to avif 880 (22), compress webp 880 (27), compress image without losing quality 480 (26), bulk image compressor 480 (25). The search pages in `pages/` go after the winnable ones.

## Product Principles

1. Ask one question: how closely will people look? Everything else has a good default.
2. Never show a size without its look: every figure belongs to a measured, finished file.
3. Say when it didn't work: a result that misses its look is marked, and the original wins when nothing beats it.
4. Private by construction: images never leave the device, nothing needs an account or a server. The only outside request is a cookieless Simple Analytics page view.
5. One image or a thousand: the same flow handles both.
