---
name: CrispCompress
description: Your photo fills the window and a thread hangs across it. Pull the thread down and the file gets smaller; it catches just before the loss shows.
colors:
  ink: "#0d0d0d"
  ink-2: "#2b2b2a"
  line: "#3d3d3b"
  paper: "#f6f6f4"
  quiet: "#b9b9b5"
  ground: "#7a7a7a"
typography:
  display:
    fontFamily: "'Archivo Variable', 'Archivo', system-ui, sans-serif"
    fontSize: "clamp(2rem, 4.1vw, 3.75rem)"
    fontWeight: 650
    fontStretch: "82%"
    lineHeight: 1.19
    letterSpacing: "-0.022em"
  figure:
    fontFamily: "'Archivo Variable', 'Archivo', system-ui, sans-serif"
    fontSize: "3.25rem"
    fontWeight: 650
    fontStretch: "82%"
    lineHeight: 0.95
    letterSpacing: "-0.02em"
  say:
    fontFamily: "'Archivo Variable', 'Archivo', system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 500
    fontStretch: "82%"
    lineHeight: 1.62
  body:
    fontFamily: "'Archivo Variable', 'Archivo', system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 500
    fontStretch: "82%"
    lineHeight: 1.3
---

# Design System: CrispCompress

## Overview

The photograph is the interface. It fills the window, and one white thread hangs across it on a ring. Above the thread you see the finished file, below it the original. Pull it down and the file gets smaller; it catches at the last file that still looks the same, and only goes on if you pull harder.

Everything the app says is a strip of near-black that grows out of the window's edge, like a subtitle. There is no other surface: no cards, no panels floating over the photo, no colour besides the photo's own.

## Colours

- **Ink** `#0d0d0d`: every strip. **Ink 2** `#2b2b2a` is its hover, **Line** `#3d3d3b` the hairline between two strips.
- **Paper** `#f6f6f4`: text on ink, and the whole of the main action. **Quiet** `#b9b9b5`: second-rank text on ink.
- **Ground** `#7a7a7a`: around a photo that doesn't fill the window, and behind the grid.

### Named Rules

**The Only Colour Rule.** The photograph is the only colour on the screen. The surround is neutral mid-grey, because what stands next to a photo changes how the photo is seen, and judging photos is the job.

**The White Is Spent Rule.** A strip turns paper-white in three cases only: it is the main action, it is the choice in force, or the file is past the look you asked for.

**Never Tone Alone.** Being past the look is also said in words; a chosen file also carries a check, a chosen look a filled square.

## Typography

Archivo, one variable file for everything, set at 82% width: narrow enough for a sentence and a file size to stand on a photo without covering it. 500 for text, 650 for sizes, headlines and whatever is in force. Figures are tabular wherever they change in place.

Sizes: 14, 16 (default), 20 for the sentence under the photo, 52 for the file size on the thread, then the display clamp. Headlines are short sentences with a full stop.

## Elevation

Flat. A strip lies on the photo without a shadow; neighbours are told apart by a hairline. The thread and the ring carry a dark casing instead, so they stay visible on white and on black photos.

## Shapes

Square corners everywhere. The ring, and the lens it becomes while you pull, are the only round things: they are what you take hold of and look through.

**The mark** is the ring on its thread: a line across the top, a short drop, a circle. White on ink in the app icons, the same drawing in the header.

## Components

- **Thread**: height is file size. One stop down is half the file, so equal distances are equal savings. It rests only on real, finished files, never on an estimate.
- **Catch**: the thread goes taut at the smallest file that passes, and the first pull always ends there, however long it is. To go on, pull again from the catch; the down key takes three presses.
- **Lens**: while pulling, the ring opens and magnifies the spot under it.
- **Readout**: the file size, riding on the thread, with what was saved. The score and a field to type a quality join it with "All files".
- **Look marks**: Flickerproof, Stareproof and Glanceproof on the left edge, at the height where this photo reaches each.
- **Say**: the one sentence at the bottom. It names what you are looking at, or what your hand is doing.
- **Save**: the main action names the file and its weight: "Download AVIF, 329 KB". Next to it a JPG for whoever has to hand one in, and "All files". While files are made it counts them and can be cancelled; what a download came to stays until it is closed.
- **Tray** ("All files"): every ready file by format, each with the same detail at actual pixels, its quality and its size. "Best" is a tag, not a colour.
- **Totals**: with several images, one weight per look. "Compare formats" adds a column per format. Every cell is what all of them would weigh together, and choosing it applies it.
- **Format and size**: what most people need comes first (save as, size limit, longest side); presets, web sizes and names are folded away.
- **Sheet**: more than eight images, or any number on request, as a grid with a short thread on each. Tiles can be ticked, by folder too.
- **Blind test**: the same spot twice, sides shuffled each round. Both sides zoom and move together. Which is which stays hidden until the answer, and the verdict never cheers.
- **Differences**: a map over the photo with its legend beside it. Its yellow to red is the one colour the app adds, because it lies on the photo as data.
- **Offer**: the one window about money. It grows out of the corner the download button is in, the photos stay in view, and the free download stands beside the price with the same height.
- **Strips**: `.cap` says or does something, `.go` is the one main action of a region, `.pick` is one of several. 44px high, 56 in the bottom bar.

## Motion

One curve, `cubic-bezier(0.16, 1, 0.3, 1)`. The thread is the exception: it is a spring, because it is the one thing you hold. Nothing hides by itself: strips leave only while you pull. Everything collapses to 1ms under reduced motion.

## Layout

The photo is fixed to the window; strips sit in its corners and along its bottom edge. At 720px labels shorten and the tray and the table scroll sideways. There a menu runs from edge to edge out of the bar it belongs to, over a dimmed photo, and is never taller than the room beside that bar. Up to eight photos stand side by side, four on a phone; more become a grid. A phone on its side (under 500px high) gets one line per file without crops, a one-line size, and always the grid for several photos. `--edge` keeps the words clear of the camera. The written part of the start page is plain text on ink and paper, below the first screen.

## Do and Don't

- Do let a strip grow out of the window's edge. Don't float one in the middle of the photo.
- Do say it in one sentence. Don't add a second one to explain the first.
- Don't introduce a colour, a gradient, a shadow or a round corner.
- Don't show a size that isn't a finished file's.
