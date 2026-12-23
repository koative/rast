import type { FormatId } from '../src/engine/formats.ts'

/**
 * Pages for the searches this tool really answers. Each opens the same app set up for that job; none exists only
 * to be found. `formats` is what the page compares, `maxBytes` and `maxEdge` the limits it starts with; the rest is
 * the page's own text. The sizes it quotes were measured with the sample photo in public/samples.
 */
export interface Page {
  slug: string
  title: string
  description: string
  h1: string
  lead: string
  formats: FormatId[]
  maxBytes?: number
  maxEdge?: number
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
          'Turn on PNG or WebP under Format and size to compare them side by side before you choose.',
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
          'Add JPEG and WebP under Format and size, pick your widths, and use Copy HTML. You get a <picture> element that offers AVIF first and falls back to a JPEG, and the download contains every file it refers to.',
        ],
      },
    ],
  },
  {
    slug: 'png-to-webp',
    title: 'PNG to WebP converter that keeps the look and the transparency',
    description: 'Convert PNG to WebP in your browser. Each file is measured against your PNG and made as small as it can be while looking the same. No upload.',
    h1: 'PNG to WebP, as small as it goes.',
    lead: 'Drop your PNGs, one or a folder. Each becomes the smallest WebP that still looks the same as the original, with its transparency kept.',
    formats: ['webp'],
    body: [
      {
        h2: 'Why WebP',
        p: [
          'Every browser in use today shows WebP, and so do most website builders and shops. A photo saved as PNG is many times larger than it needs to be, because PNG stores every pixel exactly.',
          'AVIF is often smaller still. If your site accepts it, turn it on under Format and size, and the smaller of the two is picked for each image.',
        ],
      },
      {
        h2: 'Logos and screenshots',
        p: [
          'Flat colours and sharp edges are where a fixed quality setting shows first: text gets a halo. Here the result is compared with your PNG before you get it, and the quality goes up until the difference is gone.',
          'If the PNG is already the smallest file, you keep the PNG and are told so.',
        ],
      },
    ],
  },
  {
    slug: 'compress-png',
    title: 'Compress PNG files and keep them PNG',
    description: 'Make PNG files smaller in your browser and keep the format and the transparency. Fewer colours only where nobody can see it, lossless where they could.',
    h1: 'Smaller PNG, still a PNG.',
    lead: 'For the places that only take PNG. Each file is made smaller in two ways, both are checked against the original, and you get the lighter one that looks the same.',
    formats: ['png-lossy', 'png'],
    body: [
      {
        h2: 'Two ways to a smaller PNG',
        p: [
          'The first keeps every pixel and only packs them better. It is always safe and usually saves a little.',
          'The second reduces the picture to at most 256 well-chosen colours. On icons, charts and screenshots you often can’t tell, and the file shrinks to a fraction. On photos you sometimes can, so the result is measured, and dropped when it doesn’t look the same.',
        ],
      },
      {
        h2: 'When PNG is the wrong format',
        p: [
          'A photo stays large as a PNG, whatever you do to it. If it doesn’t have to be one, turn on JPEG, WebP or AVIF under Format and size and compare: often the file is ten times smaller and looks the same.',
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
          'Set a file size limit under Format and size and no file will be larger. It is a ceiling, not a target: a picture that looks the same at 40 KB stays at 40 KB. Without a limit you get the smallest WebP that still looks like the original.',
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
        h2: 'No upload, no monthly quota, no account',
        p: [
          'The work runs on your own processor cores, so there is nothing to upload and nothing to wait in line for. Close the tab and your images and results are still there when you come back, unless you remove them or your browser clears its storage.',
        ],
      },
    ],
  },
  {
    slug: 'avif-to-webp',
    title: 'AVIF to WebP converter for files that won’t open',
    description: 'Convert AVIF to WebP in your browser, one file or a whole folder. Each WebP is as small as it can be while looking the same. Nothing is uploaded.',
    h1: 'AVIF to WebP, where AVIF isn’t welcome.',
    lead: 'Drop your AVIFs. Each becomes the smallest WebP that still looks the same, with its transparency kept. It all runs on your device.',
    formats: ['webp'],
    body: [
      {
        h2: 'When you need this',
        p: [
          'Browsers show AVIF. The trouble is everything around them: an upload form, a shop system or an older image editor that doesn’t know the format. WebP has been around longer and gets through in more places.',
          'If WebP is refused too, pick JPG under Format and size. It opens everywhere, but it can’t keep transparency.',
        ],
      },
      {
        h2: 'Don’t expect it to shrink',
        p: [
          'AVIF packs tighter, so the same look often takes a larger WebP: our test photo went from a 263 KB AVIF to a 357 KB WebP. Only when the AVIF was saved larger than it had to be does the WebP come out smaller.',
          'If the place you need the image for takes AVIF, keep the AVIF.',
        ],
      },
    ],
  },
  {
    slug: 'heic-to-webp',
    title: 'HEIC to WebP converter for iPhone photos',
    description: 'Turn HEIC photos from an iPhone into WebP images that every browser shows. Converted on your own device, with the location left out.',
    h1: 'HEIC to WebP, ready for the web.',
    lead: 'Drop the photos from your iPhone. Each becomes a WebP that any browser shows, as small as it can be while looking the same. They never leave your device.',
    formats: ['webp'],
    body: [
      {
        h2: 'Why a HEIC doesn’t show on your site',
        p: [
          'iPhones save photos as HEIC because it takes little space. Most browsers can’t show it, so many of your visitors would see a broken image.',
          'A WebP that looks the same is about as large as the HEIC, and every browser in use today shows it. For an even smaller file, turn on AVIF under Format and size.',
        ],
      },
      {
        h2: 'On the iPhone itself',
        p: [
          'When you choose from your photo library, the iPhone hands websites a JPG copy, which is larger than your HEIC. For the original, tap … in the photo picker, then Options, and set Format to Current.',
        ],
      },
      {
        h2: 'Where you took it stays with you',
        p: [
          'A phone photo also stores the place it was taken, the camera and a small preview. None of that goes into the new file. Only a photographer’s name and copyright notice are carried over, if the photo has them.',
        ],
      },
    ],
  },
  {
    slug: 'compress-image-to-100kb',
    title: 'Compress an image to 100 KB, 50 KB or any size',
    description: 'Get an image under 100 KB, 50 KB or any limit a form asks for. You get the best-looking JPG or PNG that fits, and nothing is uploaded.',
    h1: 'Under 100 KB, as good as it gets.',
    lead: 'For forms that turn your photo away. Drop an image and get the best-looking JPG or PNG that fits in 100 KB, at up to 1280 pixels. You can change both numbers.',
    formats: ['jpeg', 'png-lossy', 'png'],
    maxBytes: 100_000,
    maxEdge: 1280,
    body: [
      {
        h2: 'A different limit',
        p: [
          'Open Format and size and pick a file size limit, or type your own. No result will be larger. An image that already looks the same at 40 KB stays at 40 KB: it isn’t padded to reach the limit.',
          'A KB is 1,000 bytes here. Some forms count 1,024, so a file that fits here fits there too.',
        ],
      },
      {
        h2: 'When the limit is too tight',
        p: [
          'A photo straight from a phone turns to mush when it has to fit in 100 KB at full size. That is why this page also starts with the longest side at 1280 pixels: fewer pixels, each with more room. For 50 KB, go down to 1024 or less.',
          'A busy photo can still show some loss. Under each result you read whether it does, so you know before you send it.',
        ],
      },
    ],
  },
  {
    slug: 'avif-compressor',
    title: 'AVIF compressor that knows when to stop',
    description: 'Make AVIF files smaller in your browser. Each is measured against the original, and kept as it is when there is nothing left to save. No upload.',
    h1: 'An AVIF compressor that knows when to stop.',
    lead: 'Drop AVIF files, one or a folder. Each is made as small as it can be while looking the same. If yours is already there, you keep it.',
    formats: ['avif'],
    body: [
      {
        h2: 'Room to spare',
        p: [
          'Many tools save every AVIF at one quality number, and people set it high to be safe. Our test photo, saved that way, was 569 KB. At 312 KB it still looks the same.',
          'A file that is already tight has little left to give: the same photo at 263 KB only came down to 258 KB.',
        ],
      },
      {
        h2: 'Start from the original if you have it',
        p: [
          'Each time an image is compressed again, it loses a little. Here the new file has to look the same as the AVIF you drop, so whatever that one lost stays lost. If you still have the photo it was made from, drop that instead.',
        ],
      },
    ],
  },
  {
    slug: 'compress-heic',
    title: 'Compress HEIC photos without a visible difference',
    description: 'Make HEIC photos from an iPhone smaller: as AVIF, or as JPG for whatever only takes JPG. On your own device, with the location left out.',
    h1: 'Your HEIC photos, only lighter.',
    lead: 'Drop the photos from your iPhone. Each becomes an AVIF that looks the same and is usually smaller, or a JPG if that is what you need. They never leave your device.',
    formats: ['avif', 'jpeg'],
    body: [
      {
        h2: 'Why you don’t get a HEIC back',
        p: [
          'This tool can read HEIC but not write it. AVIF is a close relative and usually packs tighter: our test photo went from a 502 KB HEIC to a 335 KB AVIF that looks the same.',
          'Keep the HEIC if you may want to edit the photo again.',
        ],
      },
      {
        h2: 'On the iPhone itself',
        p: [
          'When you choose from your photo library, the iPhone hands websites a JPG copy, which is larger than your HEIC. For the original, tap … in the photo picker, then Options, and set Format to Current.',
        ],
      },
      {
        h2: 'AVIF or JPG',
        p: [
          'Take the AVIF for websites and for storage. For a form, a print shop or an older computer, pick JPG under Format and size. It opens everywhere, but it can come out larger than the HEIC.',
        ],
      },
    ],
  },
]
