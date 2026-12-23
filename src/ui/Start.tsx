import { useState } from 'react'
import { formatBytes } from '../engine/format-bytes'
import { DEMO } from './demo'
import { loadSamples, pickFiles } from './pickers'
import { fileOf, type ThreadPhoto } from './pull'
import { Say } from './Say'
import { STILL } from './thread'
import { ThreadView } from './ThreadView'
import { shownScore, smaller, startWords } from './words'
import './Start.css'

const PHOTO: ThreadPhoto = {
  id: 'demo',
  url: DEMO.originalUrl,
  thumbUrl: null,
  width: DEMO.width,
  height: DEMO.height,
  bytes: DEMO.bytes,
  alpha: false,
  files: DEMO.files,
  stop: DEMO.stop,
  measuring: false,
  rest: null,
  marks: [],
  heat: null,
}

/** The start page is the product: a photo with the thread on it, every size a real file this engine made. */
export function Start({ title, lead }: { title?: string; lead?: string }) {
  const [rest, setRest] = useState<string | null>(null)
  const [moment, setMoment] = useState(STILL)
  const [touched, setTouched] = useState(false)
  // Phones can't drop files, paste from a keyboard, or pick folders; offer what they can do.
  const touchOnly = window.matchMedia('(hover: none) and (pointer: coarse)').matches
  if (moment.pulling && !touched) setTouched(true)

  const at = moment.at[PHOTO.id] ?? null
  const file = DEMO.files.find((f) => f.key === at) ?? null
  const caught = fileOf(PHOTO, DEMO.stop)!
  const size = formatBytes(file?.bytes ?? DEMO.bytes)
  const words = startWords(moment, file, DEMO.bytes, touched)
  const more = moment.past
    ? `The last file that passed was ${formatBytes(caught.bytes)}. Below 80, side by side, it can show.`
    : touched && file
      ? `${formatBytes(DEMO.bytes)} became ${size}. Now one of yours. It never leaves this device.`
      : (lead ?? 'Then do it with your own images. They never leave this device.')

  return (
    <main className="start" data-pulling={moment.pulling} data-past={moment.past}>
      <ThreadView
        scene={{ mode: 'start', photos: [{ ...PHOTO, rest }], active: PHOTO.id, look: 1, showOriginal: false }}
        slider={{
          label: 'Size of the sample photo, pull down for smaller',
          now: DEMO.files.findIndex((f) => f.key === at) + 1,
          max: DEMO.files.length,
          text: file ? `${size}, ${smaller(DEMO.bytes, file.bytes)}, scores ${shownScore(file.score)} of 100${moment.past ? ', the loss shows' : ''}` : `${size}, the original`,
        }}
        hint={touched ? undefined : 'Pull down'}
        onRest={(_id, key) => {
          setTouched(true)
          setRest(key)
        }}
        onLook={() => {}}
        onOpen={() => {}}
        onMoment={setMoment}
      >
        <div className="read cap" data-ride="above">
          <strong className="num">{size}</strong>
          <span className="num">
            {file ? `${smaller(DEMO.bytes, file.bytes)}. Scores ${shownScore(file.score)}${moment.past ? ', needs 80' : ' of 100'}` : 'the original file'}
          </span>
        </div>
        <p className="under cap num" data-ride="below" aria-hidden="true">
          Original, {formatBytes(DEMO.bytes)}
        </p>
        <div className="words">
          <Say as="h1" live lines={words ?? (title ? [title] : ['Pull down to shrink this file.', 'It catches before the loss shows.'])} />
          <Say className="more" lines={[more]} />
          <div className="start-actions">
            <button type="button" className="go" onClick={() => pickFiles(false)}>
              Choose {touchOnly ? 'photos' : 'images'}
            </button>
            {!touchOnly && (
              <button type="button" className="cap" onClick={() => pickFiles(true)}>
                Choose a folder
              </button>
            )}
            <button type="button" className="cap" onClick={loadSamples}>
              Try two samples
            </button>
          </div>
        </div>
      </ThreadView>
    </main>
  )
}
