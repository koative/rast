import type { FormatId } from '../src/engine/formats.ts'

/**
 * Pages for the searches this tool really answers. Each opens the same app set up for that job; none exists only
 * to be found. `formats` is what the page compares, `maxBytes` and `maxEdge` the limits it starts with; the rest is
 * the page's own text. The sizes it quotes were measured with the sample images in public/samples.
 */
export interface Page {
  slug: string
  /** What people search for, in as few words as fit a link. */
  name: string
  title: string
  description: string
  h1: string
  lead: string
  formats: FormatId[]
  maxBytes?: number
  maxEdge?: number
  /** `link` is the slug of another page that answers the next question. */
  body: Array<{ h2: string; p: string[]; link?: string }>
}

export const PAGES: Page[] = [
  {
    slug: 'png-to-avif',
    name: 'PNG to AVIF',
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
      {
        h2: 'What PNG to AVIF saves',
        p: [
          'Our sample chair, a photo saved as PNG, is 1.8 MB. As AVIF it is 27 KB and looks the same side by side. Packed again without losing a pixel, the PNG would still be 1.4 MB.',
          'That is a photo on a plain background, the best case. A busy picture saves less, and you see the size of every file before you download it.',
        ],
      },
      {
        h2: 'Where AVIF opens',
        p: [
          'Chrome, Edge, Firefox and Safari all show AVIF. Some upload forms, mail programs and older image editors still turn it away. For those, take WebP, or keep the PNG.',
        ],
        link: 'png-to-webp',
      },
    ],
  },
  {
    slug: 'jpg-to-avif',
    name: 'JPG to AVIF',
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
      {
        h2: 'What JPG to AVIF saves',
        p: [
          'Our test photo, a busy street, is a 910 KB JPG. The AVIF that looks the same is 342 KB. At the same look a WebP needs 397 KB and a new JPG 441 KB.',
          'How much yours will save depends on how generously the JPG was saved. One straight from a camera has plenty to give. One that was squeezed before may have nothing left, and then you keep your JPG.',
        ],
      },
      {
        h2: 'Will everyone see it?',
        p: [
          'On a website, yes: every current browser shows AVIF. For an attachment, a print shop or a form, a smaller JPG is the safer choice.',
        ],
        link: 'compress-image-to-100kb',
      },
    ],
  },
  {
    slug: 'png-to-webp',
    name: 'PNG to WebP',
    title: 'PNG to WebP converter, transparency kept',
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
      {
        h2: 'What PNG to WebP saves',
        p: [
          'Our sample chair went from a 1.8 MB PNG to a 56 KB WebP that looks the same side by side. That is a photo. A small icon with a few flat colours has much less to give.',
        ],
      },
      {
        h2: 'Every pixel, or every look',
        p: [
          'The WebP you get here is not a copy of every pixel; it stops before the loss can be seen. If you will edit the image again, or need each pixel as it was, stay with PNG and make that smaller.',
        ],
        link: 'compress-png',
      },
    ],
  },
  {
    slug: 'compress-png',
    name: 'Compress PNG',
    title: 'Compress PNG files and keep them PNG',
    description: 'Make PNG files smaller in your browser and keep the format and the transparency. Fewer colours only where nobody can see it, lossless where they could.',
    h1: 'Compress PNG, keep it PNG.',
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
        link: 'png-to-webp',
      },
      {
        h2: 'How much smaller a PNG gets',
        p: [
          'Our sample chair, a 1.8 MB PNG, came down to 1.4 MB with every pixel kept, and to 498 KB with fewer colours. Both look the same side by side.',
        ],
      },
      {
        h2: 'Transparency and names stay',
        p: [
          'Soft shadows and half-transparent edges survive both ways. The files keep their names and folders, so you can put the new ones where the old ones were.',
        ],
      },
    ],
  },
  {
    slug: 'webp-to-avif',
    name: 'WebP to AVIF',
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
      {
        h2: 'What WebP to AVIF saves',
        p: [
          'Our test photo, a 385 KB WebP, became a 333 KB AVIF that looks the same: 14% less. On one image that is little. On a page with thirty of them it is a megabyte and a half.',
        ],
      },
      {
        h2: 'Keep the WebP as a second choice',
        p: [
          'Every current browser shows AVIF, but old phones and tablets may not. Turn on both formats, use Copy HTML, and the page offers the AVIF first and the WebP to whoever needs it.',
        ],
      },
    ],
  },
  {
    slug: 'compress-webp',
    name: 'Compress WebP',
    title: 'Compress WebP images until just before it shows',
    description: 'Make WebP files smaller in your browser. The quality is found for you, per image, and checked against the original. Batches and folders, no upload.',
    h1: 'Compress WebP, same picture.',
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
      {
        h2: 'What is left in a WebP',
        p: [
          'Our test photo, saved as a generous 930 KB WebP, came down to 373 KB and looks the same side by side. A WebP that is already as small as it can be is kept, not saved again for nothing.',
          'If your site accepts AVIF, the same photo goes lower still.',
        ],
        link: 'webp-to-avif',
      },
    ],
  },
  {
    slug: 'compress-without-losing-quality',
    name: 'Compress images without losing quality',
    title: 'Compress images without losing quality you can see',
    description: 'Lossless compression saves little. This compresses until just before the difference becomes visible, measures it, and lets you test it blind.',
    h1: 'Compress images without losing quality you can see.',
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
      {
        h2: 'What each of them saves',
        p: [
          'Our sample chair is a 1.8 MB PNG. Packed again with every pixel kept, it is 1.4 MB. As a WebP that looks the same side by side, it is 56 KB.',
        ],
      },
      {
        h2: 'You say how closely people look',
        p: [
          'Flickerproof is for portfolios and picky clients, Stareproof for almost everything on the web, Glanceproof for thumbnails and feeds. Our street photo, a 910 KB JPG, becomes an AVIF of 712 KB, 342 KB or 219 KB.',
        ],
      },
    ],
  },
  {
    slug: 'bulk-image-compressor',
    name: 'Bulk image compressor',
    title: 'Bulk image compressor for whole folders',
    description: 'Compress hundreds of images at once in your browser. Each gets its own quality setting, folders keep their structure, and nothing is uploaded.',
    h1: 'A bulk image compressor for whole folders.',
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
      {
        h2: 'How to compress a folder of images',
        p: [
          'Drop the folder on the page or choose it. Subfolders come along, and JPG, PNG, WebP, AVIF, HEIC and JPEG XL can be mixed. Set a longest side, a file size limit or a pattern for the names if you want them, and it applies to every image.',
          'When it is done you get one ZIP. In Chrome and Edge on a computer, the files can also go straight into a folder.',
        ],
      },
      {
        h2: 'See the total before you choose',
        p: [
          'One table shows what the whole folder would weigh in each format and at each look. Click a cell to use it for everything, or tick a few images and change only those.',
        ],
      },
    ],
  },
  {
    slug: 'avif-to-webp',
    name: 'AVIF to WebP',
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
      {
        h2: 'AVIF to WebP or to JPG?',
        p: [
          'At the same look, our street photo is 397 KB as a WebP and 441 KB as a JPG. WebP also keeps transparency. JPG has one advantage: there is hardly a program that can’t open it.',
        ],
      },
    ],
  },
  {
    slug: 'heic-to-webp',
    name: 'HEIC to WebP',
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
      {
        h2: 'Make it as wide as the page',
        p: [
          'An iPhone photo is 4,000 pixels wide or more; a website rarely shows more than 2,000. Set the longest side under Format and size, and the file gets much smaller than quality alone could make it.',
        ],
        link: 'compress-image-to-100kb',
      },
    ],
  },
  {
    slug: 'compress-image-to-100kb',
    name: 'Compress an image to 100 KB',
    title: 'Compress an image to 100 KB, 50 KB or any size',
    description: 'Get an image under 100 KB, 50 KB or any limit a form asks for. You get the best-looking JPG or PNG that fits, and nothing is uploaded.',
    h1: 'Compress an image to 100 KB, as good as it gets.',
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
      {
        h2: 'What fits in 100 KB',
        p: [
          'That depends on the picture more than on its size. Our sample chair, on a plain background, needs only 66 KB as a JPG to look the same at 1536 pixels. Our busy street needs 441 KB, and squeezed under 100 KB, the loss shows.',
        ],
      },
      {
        h2: 'JPG or PNG?',
        p: [
          'A photo does better as JPG. A signature, a drawing or a screenshot is often smaller as PNG. Both are tried here, and you get the better one of those that fit.',
        ],
      },
    ],
  },
  {
    slug: 'avif-compressor',
    name: 'AVIF compressor',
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
      {
        h2: 'Three sizes of every AVIF',
        p: [
          'You don’t get one file to take or leave. For each image there are three, by how closely people will look. Our street photo is 712 KB when nobody can tell even flipping between the two, 342 KB when nobody can tell side by side, and 219 KB for a glance.',
        ],
      },
    ],
  },
  {
    slug: 'compress-heic',
    name: 'Compress HEIC',
    title: 'Compress HEIC photos without a visible difference',
    description: 'Make HEIC photos from an iPhone smaller: as AVIF, or as JPG for whatever only takes JPG. On your own device, with the location left out.',
    h1: 'Compress HEIC photos, keep the look.',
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
      {
        h2: 'What the new file leaves out',
        p: [
          'A phone photo carries the place, the time and the phone it was taken with. The new file carries none of that, which is good to know before you post one. Only a name and a copyright notice stay, if the photo has them.',
        ],
      },
    ],
  },
]
