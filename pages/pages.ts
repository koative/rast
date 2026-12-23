import type { FormatId } from '../src/engine/formats.ts'

/**
 * Pages for the searches this tool really answers. Each opens the same app set up for that job; none exists only
 * to be found. `formats` is what the page compares; the rest is the page's own text.
 */
export interface Page {
  slug: string
  title: string
  description: string
  h1: string
  lead: string
  formats: FormatId[]
  body: Array<{ h2: string; p: string[] }>
}

export const PAGES: Page[] = [
  {
    slug: 'png-to-avif',
    title: 'PNG to AVIF converter that checks the result',
    description: 'Convert PNG to AVIF in your browser at the smallest size that still looks the same. Keeps transparency, handles folders, uploads nothing.',
    h1: 'PNG to AVIF, checked by eye.',
    lead: 'Drop your PNGs. Each becomes the smallest AVIF that still looks the same as the original, with its transparency kept. It all runs on your device.',
    formats: ['avif'],
    body: [
      {
        h2: 'Why not just convert at quality 60?',
        p: [
          'An AVIF quality number says how hard the encoder worked, not how the picture came out. The same number can leave one photo spotless and smear the grain out of another.',
          'Here the converter tries a quality, compares the finished AVIF with your PNG using SSIMULACRA2, a measure built on what people notice, and moves on until it has the smallest file that passes.',
        ],
      },
      {
        h2: 'When to keep the PNG',
        p: [
          'Screenshots and icons with a few flat colours can already be tiny as PNG. If no AVIF comes out smaller, the original is kept and you are told so.',
          'Turn on PNG or WebP under Output to compare them side by side before you choose.',
        ],
      },
    ],
  },
  {
    slug: 'jpg-to-avif',
    title: 'JPG to AVIF converter, no quality guessing',
    description: 'Convert JPG photos to AVIF in your browser. Every file is measured against the original and made as small as it can be while looking the same.',
    h1: 'JPG to AVIF, without the guess.',
    lead: 'Drop a photo or a whole folder. Every JPG becomes the smallest AVIF that still looks the same next to it, and the folder structure stays as it was.',
    formats: ['avif'],
    body: [
      {
        h2: 'A JPG has already lost something',
        p: [
          'Converting can’t bring back detail the JPG threw away. What it can do is store the same picture in fewer bytes, as long as the new file isn’t asked to preserve the old compression noise more closely than anyone can see.',
          'That is why the target here is a look, not a number: the search stops at the first size where the difference would show.',
        ],
      },
      {
        h2: 'Serving AVIF with a fallback',
        p: [
          'Add JPEG and WebP under Output, pick your widths, and use Copy HTML. You get a <picture> element that offers AVIF first and falls back to a JPEG, and the download contains every file it refers to.',
        ],
      },
    ],
  },
  {
    slug: 'webp-to-avif',
    title: 'WebP to AVIF converter in your browser',
    description: 'Turn WebP images into AVIF and see whether it is worth it: each result is measured against the original, and the WebP is kept when it is already smaller.',
    h1: 'WebP to AVIF, if it’s worth it.',
    lead: 'AVIF is often smaller than WebP, but not always. Drop your files and see, image by image, what you would really save.',
    formats: ['avif', 'webp'],
    body: [
      {
        h2: 'Compared at the same look',
        p: [
          'Comparing AVIF at quality 60 with WebP at quality 75 tells you nothing: the scales are unrelated. Here both are brought to the same measured look first, so the only difference left is the size.',
        ],
      },
      {
        h2: 'Your WebP counts as the original',
        p: [
          'A WebP that was compressed hard has little left to give. If the AVIF would have to be larger to look the same, the WebP stays.',
        ],
      },
    ],
  },
  {
    slug: 'compress-webp',
    title: 'Compress WebP images until just before it shows',
    description: 'Make WebP files smaller in your browser. The quality is found for you, per image, and checked against the original. Batches and folders, no upload.',
    h1: 'Smaller WebP, same picture.',
    lead: 'Drop WebP, JPG or PNG files. Each is compressed to the smallest WebP that still looks the same, or to fit the file size you set.',
    formats: ['webp'],
    body: [
      {
        h2: 'Under 100 KB, or as small as it gets',
        p: [
          'Set a file size limit under Output and you get the best-looking WebP that fits. Leave it off and you get the smallest WebP nobody can tell from the original.',
        ],
      },
      {
        h2: 'If it still won’t fit',
        p: [
          'A 24-megapixel photo can’t look good in 50 KB. Reduce the longest side as well: at the size it will be shown, the smaller picture usually looks better than the overcompressed big one.',
        ],
      },
    ],
  },
  {
    slug: 'compress-without-losing-quality',
    title: 'Compress images without losing quality you can see',
    description: 'Lossless compression saves little. This compresses until just before the difference becomes visible, measures it, and lets you test it blind.',
    h1: 'Lose bytes, not looks.',
    lead: 'Truly lossless compression saves little on photos. This goes further and stops just before you could see it, then lets you check blind.',
    formats: ['avif', 'webp', 'jpeg', 'png'],
    body: [
      {
        h2: 'Lossless and looks-lossless',
        p: [
          'Lossless means every pixel is identical. PNG does that, and it is right for logos, screenshots and files you will edit again.',
          'For photos on a page, what matters is whether anyone could notice. Flickerproof is the strictest setting: no visible change even when you flip between the two files in place.',
        ],
      },
      {
        h2: 'Don’t take our word for it',
        p: [
          'Open any result and run the blind test. You see the same spot of both files at actual pixels, in random order, and try to pick the smaller one. If you do no better than a coin, neither will your visitors.',
        ],
      },
    ],
  },
  {
    slug: 'bulk-image-compressor',
    title: 'Bulk image compressor for whole folders',
    description: 'Compress hundreds of images at once in your browser. Each gets its own quality setting, folders keep their structure, and nothing is uploaded.',
    h1: 'A folder in, a lighter folder out.',
    lead: 'Drop a folder. Every image gets the format and quality that suit it, and the download has the same names and subfolders you started with.',
    formats: ['avif', 'webp', 'jpeg', 'png'],
    body: [
      {
        h2: 'One setting doesn’t fit a folder',
        p: [
          'Quality 75 for everything is too much for one image and too little for the next. Each file here is searched on its own, so a soft portrait and a busy street both stop just before the point where you could tell.',
        ],
      },
      {
        h2: 'No queue, no limit, no account',
        p: [
          'The work runs on your own processor cores, so there is no upload to wait for and no monthly quota. Close the tab and your images and results are still there when you come back, until you clear them.',
        ],
      },
    ],
  },
]
