import { BUDGET, Pixels, type Wanted } from './pixels'
import { fileAt, fileOf, heightOf, reachOf, stepFrom, type Span, type ThreadFile, type ThreadPhoto } from './pull'

export interface ThreadScene {
  /** One photo to try, one to work on, or several side by side. */
  mode: 'start' | 'stage' | 'folder'
  photos: ThreadPhoto[]
  active: string
  /** Index of the look the photos hang at; -1 with a byte limit. */
  look: number
  showOriginal: boolean
}

/** What the words around the thread depend on. */
export interface Moment {
  pulling: boolean
  /** The active photo hangs on a file smaller than its goal allows. */
  past: boolean
  /** Pulled against the catch, not yet past it. */
  taut: boolean
  /** Taut, and this pull ends there: the next one can go past. */
  firm: boolean
  /** File at the thread, per photo; null = the original. */
  at: Record<string, string | null>
  /** Folder: photos whose thread has caught during this pull. */
  caught: number
  /** Presses of the down key against the catch so far. */
  tries: number
  /** Of the photo's own pixels, in percent. */
  zoom: number
}

export const STILL: Moment = { pulling: false, past: false, taut: false, firm: false, at: {}, caught: 0, tries: 0, zoom: 100 }

export interface ThreadHandlers {
  onRest(id: string, key: string | null): void
  onLook(index: number): void
  onOpen(id: string): void
  onMoment(moment: Moment): void
}

/** What scrolls by itself; the thread leaves it alone. */
const ROWS = '[popover], .tray, .totals-scroll'

/** A phone on its side; the stylesheets ask the same question. */
const SHORT = '(max-height: 500px) and (min-width: 600px)'

/** One photo with everything that moves. */
interface Cell {
  photo: ThreadPhoto
  span: Span
  x: number
  w: number
  toW: number
  /** Window pixels per image pixel, before zooming. */
  s: number
  toS: number
  z: number
  toZ: number
  /** The point of the photo in the middle, 0..1. */
  cx: number
  cy: number
  /** Height the thread is tied at, how far its middle is pulled below that, and where along it. */
  pin: number
  bend: number
  bendV: number
  ax: number
  fallV: number
  falling: boolean
  whip: boolean
  held: boolean
  hot: boolean
  /** How far the finished file has run down over the original after a pull, 0..1. */
  wash: number
  file: ThreadFile | null
  /** The last file whose pixels were there to draw. */
  shown: ThreadFile | null
}

interface Press {
  x: number
  y: number
  raw: number
  onRing: boolean
  touch: boolean
  mode: '' | 'pull' | 'pan'
  cx: number
  cy: number
}

/** The thread of the photo on screen, for the keyboard shortcuts. */
export const openThread: { current: Thread | null } = { current: null }

/** Neutral, so the photo is the only colour (tokens.css has the same one). */
const GROUND = '#7a7a7a'
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
/** The ring lags further behind the hand the harder it is pulled: this is the resistance. */
const give = (d: number) => 78 * (1 - Math.exp(-d / 95))
const buzz = (ms: number) => navigator.userActivation?.hasBeenActive && navigator.vibrate?.(ms)

/**
 * The control and the proof in one: a thread across the photo whose height is the file size. Above it lies the
 * finished file, below it, while it is held, the original. It catches where the loss would start to show, and gives
 * only to a harder pull. This class owns the canvas, the motion and the gestures; the words around it are React's,
 * placed by their data-ride, data-mark and data-photo attributes.
 */
export class Thread {
  #root: HTMLElement
  #canvas: HTMLCanvasElement
  #lens: HTMLCanvasElement
  #on: ThreadHandlers
  #scene: ThreadScene = { mode: 'stage', photos: [], active: '', look: 1, showOriginal: false }
  #cells: Cell[] = []
  #pixels = new Pixels(() => this.#wake())
  #checks: CanvasPattern | null = null
  #calm = matchMedia('(prefers-reduced-motion: reduce)')
  #listening = new AbortController()
  #resize: ResizeObserver

  #W = 0
  #H = 0
  #dpr = 1
  #top = 0
  #bottom = 0
  #phone = false
  /** A phone on its side: hardly any height. */
  #short = false
  /** Height of the buttons along the bottom edge. */
  #bar = 0

  #pull: { raw: number; x: number; cell: Cell; touch: boolean; caught: boolean; asked: number } | null = null
  #past = false
  #touched = false
  /** How far the loupe is open, and whether it hangs above the ring for lack of room. */
  #open = 0
  #flip = 0
  #peek = 0
  #tries = 0
  #triesTimer = 0
  #settle = 0
  #settled = ''
  #raf = 0
  #last = 0
  #moment = STILL

  #press: Press | null = null
  #fingers = new Map<number, PointerEvent>()
  #pinch = 0
  #lastTap = 0
  #wheelEnd = 0
  /** The pull began at the catch: only such a pull can go past it. */
  #fromCatch = false
  #hint = 0

  constructor(parts: { root: HTMLElement; canvas: HTMLCanvasElement; lens: HTMLCanvasElement }, on: ThreadHandlers) {
    this.#root = parts.root
    this.#canvas = parts.canvas
    this.#lens = parts.lens
    this.#on = on
    const { signal } = this.#listening
    const listen = <K extends keyof HTMLElementEventMap>(type: K, handle: (event: HTMLElementEventMap[K]) => void) =>
      this.#root.addEventListener(type, handle, { signal, passive: false })
    listen('pointerdown', (e) => this.#down(e))
    listen('pointermove', (e) => this.#move(e))
    listen('pointerup', (e) => this.#up(e))
    listen('pointercancel', (e) => this.#up(e))
    listen('pointerleave', () => this.#hover(-1))
    listen('wheel', (e) => this.#wheel(e))
    this.#resize = new ResizeObserver(() => {
      this.#layout()
      for (const c of this.#cells) [c.w, c.s] = [c.toW, c.toS]
      this.#wake()
    })
    this.#resize.observe(this.#root)
    // The thread is tugged a few times on the start page, so it reads as something to pull.
    let tugs = 0
    this.#hint = window.setInterval(() => {
      if (this.#touched || this.#scene.mode !== 'start' || tugs++ > 3) return window.clearInterval(this.#hint)
      if (this.#calm.matches) return
      this.#active.bendV = 620
      this.#wake()
    }, 2600)
  }

  destroy(): void {
    this.#listening.abort()
    this.#resize.disconnect()
    cancelAnimationFrame(this.#raf)
    window.clearInterval(this.#hint)
    for (const timer of [this.#peek, this.#triesTimer, this.#settle, this.#wheelEnd]) window.clearTimeout(timer)
    this.#raf = -1
    this.#pixels.want([])
  }

  update(scene: ThreadScene): void {
    const before = this.#scene
    this.#scene = scene
    if (before.mode !== scene.mode || before.active !== scene.active) {
      this.#pull = null
      this.#press = null
      this.#past = false
      this.#tries = 0
      for (const c of this.#cells) [c.toZ, c.hot, c.held] = [1, false, false]
    }
    const known = new Map(this.#cells.map((c) => [c.photo.id, c]))
    const next = scene.photos.map((photo) => {
      const old = known.get(photo.id)
      known.delete(photo.id)
      return old ? this.#renew(old, photo) : this.#newCell(photo)
    })
    // Photos that left the scene close like the rest open; the frame loop forgets them once they are gone.
    this.#cells = [...known.values(), ...next]
    this.#layout()
    this.#fetch()
    this.#wake()
  }

  /** Arrow keys walk the finished files. At the catch it takes three presses to go past, and a held key never does. */
  nudge(dir: 1 | -1, repeat = false): void {
    const { mode, look, photos } = this.#scene
    this.#touched = true
    if (mode === 'folder') {
      const marks = photos[0]?.marks.length ?? 0
      if (look + dir >= 0 && look + dir < marks) this.#on.onLook(look + dir)
      return
    }
    const c = this.#active
    const { rest, stop } = c.photo
    const next = stepFrom(c.photo, rest, dir)
    window.clearTimeout(this.#peek)
    this.#peek = window.setTimeout(() => {
      this.#peek = 0
      this.#wake()
    }, 1800)
    if (dir > 0 && rest === stop && next !== stop && (repeat || ++this.#tries < 3)) {
      if (!this.#calm.matches && !repeat) [c.bend, c.bendV] = [20 * this.#tries, 420 * this.#tries]
      window.clearTimeout(this.#triesTimer)
      this.#triesTimer = window.setTimeout(() => {
        this.#tries = 0
        this.#wake()
      }, 2500)
    } else {
      this.#tries = 0
      this.#rest(c, next)
    }
    this.#wake()
  }

  /** The original (up), or the catch and from there the smallest file (down). */
  toEnd(dir: 1 | -1): void {
    const c = this.#active
    const { rest, stop, files } = c.photo
    if (this.#scene.mode === 'folder') return
    this.#touched = true
    this.#rest(c, dir < 0 ? null : rest === stop || stop === null || this.#isPast(c) ? (files.at(-1)?.key ?? null) : stop)
    this.#wake()
  }

  /** 100%, and from there the whole photo. */
  zoom(): void {
    if (this.#scene.mode !== 'stage') return
    const c = this.#active
    this.#zoomTo(Math.abs(c.toZ / this.#actualZ(c) - 1) < 0.01 ? this.#wholeZ(c) : this.#actualZ(c), this.#W / 2, this.#H / 2)
  }

  #zoomTo(z: number, x: number, y: number): void {
    if (this.#scene.mode !== 'stage') return
    const c = this.#active
    if (z > c.toZ) this.#aim(c, x, y)
    c.toZ = z
    this.#layout()
    this.#wake()
  }

  /* ---- Cells ---- */

  get #active(): Cell {
    return this.#cells.find((c) => c.photo.id === this.#scene.active) ?? this.#cells[0]
  }

  #newCell(photo: ThreadPhoto): Cell {
    const falls = photo.stop !== null && photo.rest === photo.stop && !this.#calm.matches
    return {
      photo,
      span: { top: 0, bottom: 1, reach: 1 },
      x: 0,
      w: 0,
      toW: 0,
      s: 0,
      toS: 0,
      z: 1,
      toZ: 1,
      cx: 0.5,
      cy: 0.5,
      pin: -1,
      bend: 0,
      bendV: 0,
      ax: 0.5,
      fallV: 0,
      falling: falls,
      whip: false,
      held: false,
      hot: false,
      wash: falls ? 0 : 1,
      file: null,
      shown: null,
    }
  }

  #renew(c: Cell, photo: ThreadPhoto): Cell {
    // The first answer: the thread drops until it catches.
    if (c.photo.stop === null && photo.stop !== null && photo.rest === photo.stop && c.photo.rest === null && !this.#pull && !this.#calm.matches) {
      c.falling = true
      c.fallV = 0
      c.wash = 0
    }
    c.photo = photo
    c.file = c.file && (fileOf(photo, c.file.key) ?? c.file)
    return c
  }

  #stopY = ({ photo, span }: Cell) => {
    const stop = fileOf(photo, photo.stop)
    return stop ? heightOf(photo, stop, span) : photo.measuring ? span.bottom : span.top
  }
  #restY = (c: Cell) => heightOf(c.photo, fileOf(c.photo, c.photo.rest), c.span)

  #isPast(c: Cell): boolean {
    const rest = fileOf(c.photo, c.photo.rest)
    if (!rest || c.photo.measuring) return false
    return rest.bytes < (fileOf(c.photo, c.photo.stop)?.bytes ?? c.photo.bytes)
  }

  /** Whether there is anything to pull to past the catch. */
  #canPass({ photo }: Cell): boolean {
    const limit = Math.min(photo.bytes, fileOf(photo, photo.stop)?.bytes ?? photo.bytes)
    return !photo.measuring && photo.files.some((f) => f.bytes < limit)
  }

  #rest(c: Cell, key: string | null): void {
    if (key === c.photo.rest) return
    c.photo = { ...c.photo, rest: key }
    if (this.#isPast(c) && !this.#calm.matches && !this.#pull) c.bendV = 300
    this.#on.onRest(c.photo.id, key)
  }

  /* ---- Layout ---- */

  #layout(): void {
    const { clientWidth: W, clientHeight: H } = this.#root
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    if (W === 0 || H === 0) return
    if (this.#canvas.width !== Math.round(W * dpr) || this.#canvas.height !== Math.round(H * dpr)) {
      this.#canvas.width = Math.round(W * dpr)
      this.#canvas.height = Math.round(H * dpr)
    }
    ;[this.#W, this.#H, this.#dpr] = [W, H, dpr]
    this.#phone = W <= 720
    this.#short = matchMedia(SHORT).matches
    const { mode } = this.#scene
    const [phone, short] = [this.#phone, this.#short]
    // Room for the size above the thread's highest place, and for the ring, the words and the buttons under its
    // lowest. Not while pulling: the words change with the pull, and would move the scale under the hand.
    if (!this.#pull) {
      const height = (what: string) => this.#root.querySelector<HTMLElement>(what)?.offsetHeight ?? 0
      this.#bar = height('.bar')
      const words = short ? this.#bar + 80 : mode === 'start' ? (phone ? height('.words') + 80 : 176) : this.#bar + (phone ? 185 : mode === 'folder' ? 160 : 120)
      this.#top = short ? 104 : Math.min(phone ? 158 : 168, H * 0.4)
      this.#bottom = Math.max(this.#top + (short ? 40 : 120), H - words)
      // Beside the words there, not over them.
      if (mode === 'start' && !this.#touched) for (const c of this.#cells) c.ax = short ? 0.68 : 0.5
    }

    const inScene = new Set(this.#scene.photos.map((p) => p.id))
    const visible = (c: Cell) => inScene.has(c.photo.id) && (mode === 'folder' || c.photo.id === this.#scene.active)
    const share = (c: Cell) => (visible(c) ? (c.hot ? 1.7 : 1) : 0)
    const total = this.#cells.reduce((sum, c) => sum + share(c), 0)
    const folderReach = Math.max(...this.#scene.photos.map((p) => reachOf(p, 0.4)), 0.4)
    const first = this.#cells.every((c) => c.w === 0)
    for (const c of this.#cells) {
      c.toW = total === 0 ? 0 : (W * share(c)) / total
      if (c.toW > 0) c.toS = this.#scaleOf(c)
      if (first) c.w = c.toW
      if (c.s === 0) c.s = c.toS
      c.span = this.#spanOf(c, mode === 'folder' ? folderReach : reachOf(c.photo, 2))
      if (c.pin < 0) c.pin = c.falling ? c.span.top : this.#restY(c)
    }
  }

  /** The window minus the bars at its top and bottom. */
  #room(): [top: number, bottom: number] {
    return [this.#phone ? 48 : 52, this.#H - this.#bar]
  }

  #scaleOf({ photo: { width, height }, toW }: Cell): number {
    const cover = Math.max(toW / width, this.#H / height)
    if (this.#scene.mode === 'start') return cover
    // Slightly enlarged is fine to fill the window; a small image keeps its size instead of going soft.
    if (this.#scene.mode === 'folder') return Math.min(cover, 2)
    const [top, bottom] = this.#room()
    const whole = Math.min(toW / width, (bottom - top) / height, 1)
    const seen = (toW * this.#H) / (width * height * cover ** 2)
    const tall = height * whole > this.#H * 0.6
    return cover <= 1.5 && (seen >= (this.#short ? 0.5 : 0.72) || !tall) ? cover : whole
  }

  #wholeZ({ photo: { width, height }, toS }: Cell): number {
    const [top, bottom] = this.#room()
    return Math.min(1, this.#W / width / toS, (bottom - top) / height / toS)
  }

  /** One image pixel on one screen pixel: what the looks are measured for, and what the blind test calls 100%. */
  #actualZ = ({ toS }: Cell) => 1 / (toS * (window.devicePixelRatio || 1))

  /** A photo shown whole gets the thread's whole way on it, so that the seam is always on the picture. */
  #spanOf(c: Cell, reach: number): Span {
    const span = { top: this.#top, bottom: this.#bottom, reach }
    if (this.#scene.mode !== 'stage') return span
    const [top, bottom] = this.#room()
    const h = c.photo.height * c.toS * c.toZ
    if (h > bottom - top + 1) return span
    const y = top + (bottom - top - h) / 2
    const from = Math.max(span.top, y)
    const to = Math.min(span.bottom, y + h)
    const short = Math.max(0, 200 - (to - from)) / 2
    return { top: Math.max(span.top, from - short), bottom: Math.min(span.bottom, to + short), reach }
  }

  /** Where the photo lies in the window now. */
  #rect(c: Cell): { x: number; y: number; s: number; w: number; h: number } {
    const s = c.s * c.z
    const w = c.photo.width * s
    const h = c.photo.height * s
    const [top, bottom] = this.#room()
    const x = w <= c.w ? (c.w - w) / 2 : clamp(c.w / 2 - c.cx * w, c.w - w, 0)
    const y = h <= bottom - top ? top + (bottom - top - h) / 2 : h <= this.#H ? (this.#H - h) / 2 : clamp(this.#H / 2 - c.cy * h, this.#H - h, 0)
    return { x: c.x + x, y, s, w, h }
  }

  /* ---- Pictures ---- */

  #fetch(): void {
    const folder = this.#scene.mode === 'folder'
    const seen = this.#cells.filter((c) => c.toW > 0).sort((a, b) => Number(b === this.#active) - Number(a === this.#active))
    const list: Wanted[] = seen.flatMap(({ photo }) => (photo.thumbUrl ? { url: photo.thumbUrl, area: 262_144, atLeast: 262_144 } : []))
    const share = folder ? Math.max(5e5, BUDGET / (seen.length * 4)) : BUDGET / 3
    const add = (photo: ThreadPhoto, url: string | null | undefined, atLeast: number) => {
      const area = photo.width * photo.height
      if (url) list.push({ url, area: folder ? Math.min(area, share) : area, atLeast })
    }
    for (const c of seen) {
      add(c.photo, c.photo.url, share)
      add(c.photo, (c.file ?? fileOf(c.photo, c.photo.rest))?.url, share)
    }
    for (const c of seen) {
      add(c.photo, c.shown?.url, 2e6)
      if (c.photo.heat) list.push({ url: c.photo.heat, area: 1e6, atLeast: 1e6 })
      const near = (f: ThreadFile) => Math.abs(heightOf(c.photo, f, c.span) - c.pin)
      // The samples nobody has touched yet need only the file on show, not every size on the thread.
      if (this.#scene.mode === 'start' && !this.#touched) continue
      for (const file of c.photo.files.filter((f) => f.bytes < c.photo.bytes).sort((a, b) => near(a) - near(b))) add(c.photo, file.url, 2e6)
    }
    this.#pixels.want(list)
  }

  /* ---- Motion ---- */

  #wake(): void {
    if (this.#raf !== 0) return
    this.#last = performance.now()
    this.#raf = requestAnimationFrame((now) => this.#frame(now))
  }

  #frame(now: number): void {
    const dt = Math.min(0.033, (now - this.#last) / 1000) || 0.016
    this.#last = now
    const calm = this.#calm.matches
    const { mode } = this.#scene
    let busy = false
    const ease = calm ? 1 : 1 - Math.exp(-dt / 0.11)
    const towards = (from: number, to: number, close: number) => (Math.abs(to - from) < close ? to : from + (to - from) * ease)
    for (const c of this.#cells) {
      c.w = towards(c.w, c.toW, 0.4)
      c.s = towards(c.s, c.toS, c.toS / 500)
      c.z = towards(c.z, c.toZ, 0.004)
      if (c.w !== c.toW || c.s !== c.toS || c.z !== c.toZ) busy = true
    }
    this.#cells = this.#cells.filter((c) => c.w > 0 || this.#scene.photos.some((p) => p.id === c.photo.id))
    const open = (this.#pull || this.#peek) && mode !== 'folder' ? 1 : 0
    this.#open += (open - this.#open) * (calm ? 1 : 1 - Math.exp(-dt / 0.06))
    if (Math.abs(open - this.#open) < 0.01) this.#open = open
    if (this.#open !== open) busy = true

    const scale = this.#W / (this.#cells.reduce((sum, c) => sum + c.w, 0) || 1)
    let x = 0
    for (const c of this.#cells) {
      c.w *= scale
      c.x = x
      x += c.w
      if (c.w > 0.5 && this.#step(c, dt)) busy = true
    }
    if (this.#cells.length > 0) {
      this.#draw()
      this.#drawLens(this.#active)
      this.#place()
    }
    this.#tell()
    // The files around the thread are held at full size once it stays somewhere.
    const settled = this.#cells.map((c) => c.file?.key).join()
    if (settled !== this.#settled) {
      this.#settled = settled
      window.clearTimeout(this.#settle)
      this.#settle = window.setTimeout(() => this.#fetch(), 140)
    }
    this.#raf = 0
    if (busy || this.#pull) this.#raf = requestAnimationFrame((next) => this.#frame(next))
  }

  /** Moves one photo's thread; true while it is still moving. */
  #step(c: Cell, dt: number): boolean {
    const calm = this.#calm.matches
    const pull = this.#pull
    const free = this.#past && this.#scene.mode !== 'folder'
    const stop = this.#stopY(c)
    const before = c.pin
    const goal = pull ? (free ? Math.min(pull.raw, c.span.bottom) : Math.min(pull.raw, stop)) : this.#restY(c)
    if (c.falling && !pull) {
      c.fallV += 2600 * dt
      c.pin = Math.min(goal, c.pin + c.fallV * dt)
      if (c.pin >= goal) {
        c.bendV = Math.min(900, c.fallV * 0.7)
        c.falling = false
        c.fallV = 0
      }
    } else c.pin += (goal - c.pin) * (calm ? 1 : 1 - Math.exp(-dt / (pull ? 0.028 : 0.075)))
    if (Math.abs(goal - c.pin) < 0.3) c.pin = goal
    const over = pull ? Math.max(0, pull.raw - (free ? c.pin : stop)) : 0
    if (pull && over > 0.5 && !c.whip) c.bend += (give(over) - c.bend) * (calm ? 1 : 1 - Math.exp(-dt / 0.02))
    else if (calm) [c.bend, c.bendV] = [0, 0]
    else {
      for (let i = 0; i < 4; i++) {
        c.bendV += (-1900 * c.bend - 10 * c.bendV) * (dt / 4)
        c.bend += c.bendV * (dt / 4)
      }
    }
    if (Math.abs(c.bend) < 0.15 && Math.abs(c.bendV) < 4) [c.bend, c.bendV, c.whip] = [0, 0, false]
    const wash = pull || c.falling ? 0 : 1
    c.wash = pull || calm ? wash : c.falling ? 0 : Math.min(1, c.wash + dt / 0.5)
    c.file = !pull && !c.falling && c.pin === goal ? fileOf(c.photo, c.photo.rest) : fileAt(c.photo, c.pin, c.span)
    return c.falling || c.bend !== 0 || c.bendV !== 0 || c.pin !== goal || c.wash !== wash || c.pin !== before
  }

  #tell(): void {
    const { mode, photos } = this.#scene
    const c = this.#active as Cell | undefined
    const pull = this.#pull
    const taut = pull !== null && c !== undefined && !this.#past && pull.raw - this.#stopY(c) > 6
    const moment: Moment = {
      pulling: pull !== null,
      past: c !== undefined && mode !== 'folder' && (pull ? this.#past : this.#isPast(c)),
      taut,
      firm: taut && !this.#fromCatch,
      at: Object.fromEntries(this.#cells.filter((cell) => cell.toW > 0).map((cell) => [cell.photo.id, cell.file?.key ?? null])),
      caught: pull && mode === 'folder' ? this.#cells.filter((cell) => cell.toW > 0 && pull.raw > this.#stopY(cell) + 2).length : 0,
      tries: this.#tries,
      zoom: c && mode === 'stage' ? Math.round(100 * (c.toZ / this.#actualZ(c))) : 100,
    }
    const was = this.#moment
    const same =
      (['pulling', 'past', 'taut', 'firm', 'caught', 'tries', 'zoom'] as const).every((k) => was[k] === moment[k]) &&
      Object.keys(was.at).length === Object.keys(moment.at).length &&
      photos.every((p) => was.at[p.id] === moment.at[p.id])
    if (same) return
    this.#moment = moment
    this.#on.onMoment(moment)
  }

  /* ---- Drawing ---- */

  /** Tied at both edges, pulled at one point: held it is a taut V, let go it swings as a curve. */
  #run(path: Path2D, c: Cell, dy = 0): void {
    const y = c.pin + dy
    const right = c.x + c.w
    const ax = c.x + c.w * c.ax
    const round = this.#pull ? Math.min(30, c.w * 0.2) : Math.min(c.w * c.ax, c.w * (1 - c.ax))
    const l = ax - round
    const r = ax + round
    path.lineTo(l, y + c.bend * ((l - c.x) / (ax - c.x)))
    path.quadraticCurveTo(ax, y + c.bend * (this.#pull ? 1.12 : 1.9), r, y + c.bend * ((right - r) / (right - ax)))
    path.lineTo(right, y)
  }

  /** White with a dark casing: readable on any photo. */
  #ink(ctx: CanvasRenderingContext2D, path: Path2D, width: number, dash?: [number, number]): void {
    ctx.lineCap = dash ? 'butt' : 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = 'rgb(0 0 0 / .62)'
    ctx.lineWidth = width + 3.5
    if (dash) {
      ctx.setLineDash([dash[0] + 4, dash[1] - 4])
      ctx.lineDashOffset = 2
    }
    ctx.stroke(path)
    ctx.lineDashOffset = 0
    if (dash) ctx.setLineDash(dash)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = width
    ctx.stroke(path)
    ctx.setLineDash([])
  }

  /** One version of the photo in a frame; false when its pixels are not there yet. */
  #put(ctx: CanvasRenderingContext2D, photo: ThreadPhoto, file: ThreadFile | null, x: number, y: number, w: number, h: number): boolean {
    const bitmap = file ? this.#pixels.get(file.url) : (this.#pixels.get(photo.url) ?? this.#pixels.get(photo.thumbUrl))
    if (!bitmap) return false
    if (photo.alpha) {
      ctx.fillStyle = this.#checkers(ctx)
      ctx.fillRect(x, y, w, h)
    }
    ctx.drawImage(bitmap, x, y, w, h)
    return true
  }

  #checkers(ctx: CanvasRenderingContext2D): CanvasPattern | string {
    if (!this.#checks) {
      const tile = document.createElement('canvas')
      tile.width = tile.height = 24
      const draw = tile.getContext('2d')!
      draw.fillStyle = '#b4b4b4'
      draw.fillRect(0, 0, 24, 24)
      draw.fillStyle = '#c6c6c6'
      draw.fillRect(0, 0, 12, 12)
      draw.fillRect(12, 12, 12, 12)
      this.#checks = ctx.createPattern(tile, 'repeat')
    }
    return this.#checks ?? '#bdbdbd'
  }

  #drawPhoto(ctx: CanvasRenderingContext2D, c: Cell): void {
    const { photo } = c
    const { x, y, w, h } = this.#rect(c)
    const H = this.#H
    ctx.save()
    ctx.beginPath()
    ctx.rect(c.x, 0, c.w + 0.5, H)
    ctx.clip()
    this.#put(ctx, photo, null, x, y, w, h)
    if (!this.#scene.showOriginal && c.file) {
      // Above the thread the finished file, below it the original; let go, and the file runs down over the rest.
      const edge = new Path2D()
      const down = c.wash * (H - c.pin + 90)
      edge.moveTo(c.x, 0)
      edge.lineTo(c.x, c.pin + down)
      this.#run(edge, c, down)
      edge.lineTo(c.x + c.w, 0)
      ctx.clip(edge)
      if (this.#put(ctx, photo, c.file, x, y, w, h)) c.shown = c.file
      else if (c.shown) this.#put(ctx, photo, c.shown, x, y, w, h)
      const heat = this.#pixels.get(photo.heat)
      if (heat && !this.#pull) {
        ctx.fillStyle = 'rgb(0 0 0 / .4)'
        ctx.fillRect(x, y, w, h)
        ctx.globalAlpha = 0.75
        ctx.drawImage(heat, x, y, w, h)
      }
    }
    ctx.restore()
  }

  #draw(): void {
    const ctx = this.#canvas.getContext('2d', { alpha: false })!
    const dpr = this.#dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingQuality = 'high'
    ctx.fillStyle = GROUND
    ctx.fillRect(0, 0, this.#W, this.#H)
    const seen = this.#cells.filter((c) => c.w > 0.5)
    for (const c of seen) this.#drawPhoto(ctx, c)
    if (this.#scene.showOriginal || seen.length === 0) return
    const c = this.#active
    if (this.#scene.mode === 'stage') {
      const ticks = new Path2D()
      for (const f of c.photo.files) {
        if (f.bytes >= c.photo.bytes) continue
        const y = heightOf(c.photo, f, c.span)
        ticks.moveTo(0, y)
        ticks.lineTo(12, y)
      }
      this.#ink(ctx, ticks, 2)
    }
    const line = new Path2D()
    line.moveTo(seen[0].x, seen[0].pin)
    for (const s of seen) {
      line.lineTo(s.x, s.pin)
      this.#run(line, s)
    }
    const torn = this.#scene.mode !== 'folder' && (this.#pull ? this.#past : this.#isPast(c))
    if (!torn) return this.#ink(ctx, line, this.#pull ? Math.max(1.3, 2.5 - c.bend / 60) : 2.5)
    this.#ink(ctx, line, 2.5, [15, 13])
    // What is left of the thread still hangs where it was tied.
    const y = this.#stopY(c)
    const W = this.#W
    const stubs = new Path2D()
    stubs.moveTo(0, y)
    stubs.quadraticCurveTo(W * 0.1, y + 1, W * 0.125, y + 30)
    stubs.moveTo(W, y)
    stubs.quadraticCurveTo(W * 0.9, y + 1, W * 0.875, y + 30)
    this.#ink(ctx, stubs, 2)
  }

  /** While the thread is held its ring opens into a loupe on the seam: the finished file above, the original below. */
  #drawLens(c: Cell): void {
    const el = this.#lens
    el.hidden = this.#open < 0.02 || this.#scene.showOriginal
    if (el.hidden) return
    const [W, H, dpr, open] = [this.#W, this.#H, this.#dpr, this.#open]
    const small = this.#phone || this.#short
    const big = small ? 70 : 104
    const r = 17 + (big - 17) * open
    const { x: px, y: py, s } = this.#rect(c)
    const m = Math.max(3, s * 2.5)
    const tx = c.x + c.w * c.ax
    const ty = c.pin + c.bend
    const ix = (tx - px) / s
    const iy = (ty - py) / s
    const touch = this.#pull?.touch ?? false
    const words = [...this.#root.querySelectorAll('.say .l > span')].map((l) => l.getBoundingClientRect())
    const under = ty + 23 + 2 * big
    const above = !small && (under + 10 > H || words.some((l) => under > l.top - this.#offsetTop() && tx - big < l.right)) ? 1 : 0
    this.#flip += this.#calm.matches ? above - this.#flip : (above - this.#flip) * 0.22
    // Beside the finger, not under it.
    const x = tx + (touch ? (tx > W / 2 ? -1 : 1) * (big + 34) * open : 0)
    const y = ty - 23 - r + (Math.min(ty + 23 + r, H - r - 14) - ty + 23 + r) * (1 - this.#flip)
    const half = big + 40
    if (el.width !== half * 2 * dpr) el.width = el.height = half * 2 * dpr
    el.style.width = el.style.height = `${half * 2}px`
    el.style.transform = `translate(${x - half}px,${y - half}px)`
    const ctx = el.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, (half - x) * dpr, (half - y) * dpr)
    ctx.clearRect(x - half, y - half, half * 2, half * 2)
    ctx.imageSmoothingQuality = 'high'
    const circle = new Path2D()
    circle.arc(x, y, r, 0, 7)
    const marks = new Path2D()
    for (const d of [-1, 1]) {
      marks.moveTo(x + d * (r + 1), y)
      marks.lineTo(x + d * (r + 13 * open), y)
    }
    if (!touch && y - r > ty + 3) {
      marks.moveTo(tx, ty + 3)
      marks.lineTo(x, y - r)
    }
    if (y + r < ty - 3) {
      marks.moveTo(tx, ty - 3)
      marks.lineTo(x, y + r)
    }
    this.#ink(ctx, marks, 3)
    const { photo } = c
    const at = [x - ix * m, y - iy * m, photo.width * m, photo.height * m] as const
    ctx.save()
    ctx.clip(circle)
    ctx.fillStyle = GROUND
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
    this.#put(ctx, photo, null, ...at)
    ctx.beginPath()
    ctx.rect(x - r, y - r, 2 * r, r)
    ctx.clip()
    if (c.file && !this.#put(ctx, photo, c.file, ...at) && c.shown) this.#put(ctx, photo, c.shown, ...at)
    ctx.restore()
    this.#ink(ctx, circle, 3.5)
  }

  /** Moves the words that ride the thread. */
  #place(): void {
    const c = this.#active
    const folder = this.#scene.mode === 'folder'
    const slices = this.#cells.filter((cell) => cell.toW > 0)
    const holder = folder ? (this.#cells.find((cell) => cell.held && cell.toW > 0) ?? slices[slices.length >> 1] ?? c) : c
    const find = (what: string) => this.#root.querySelector<HTMLElement>(what)
    const ring = find('[data-ride=ring]')
    if (ring) {
      ring.style.transform = `translate(${holder.x + holder.w * holder.ax}px, ${holder.pin + holder.bend}px)`
      ring.dataset.open = String(this.#open > 0.02)
    }
    const above = find('[data-ride=above]')
    if (above) above.style.transform = `translateY(calc(${Math.max(c.pin, 0) - 6}px - 100%))`
    const below = find('[data-ride=below]')
    if (below) below.style.transform = `translateY(${c.pin + 6}px)`
    let lowest = -Infinity
    for (const mark of this.#root.querySelectorAll<HTMLElement>('[data-mark]')) {
      const y = Math.max(lowest + 38, heightOf(c.photo, fileOf(c.photo, mark.dataset.mark!), c.span))
      mark.style.transform = `translateY(calc(${y}px - 50%))`
      lowest = y
    }
    if (!folder) return
    for (const el of this.#root.querySelectorAll<HTMLElement>('[data-photo]')) {
      const cell = this.#cells.find((s) => s.photo.id === el.dataset.photo)
      const [size, name] = el.children as unknown as HTMLElement[]
      if (!cell) continue
      el.style.left = `${cell.x}px`
      el.style.width = `${cell.w}px`
      size.style.transform = `translateY(calc(${cell.pin - 4}px - 100%))`
      name.style.transform = `translateY(${cell.pin + (this.#phone && cell === holder ? 62 : 4)}px)`
    }
  }

  /* ---- Pulling ---- */

  /** Pixels past the catch before the thread gives. */
  get #limit(): number {
    return this.#phone || this.#short ? 105 : 135
  }

  #grab(x: number, touch: boolean): void {
    const folder = this.#scene.mode === 'folder'
    const c = (folder && this.#cells.find((o) => x >= o.x && x < o.x + o.w)) || this.#active
    for (const o of this.#cells) {
      o.held = o === c
      o.falling = false
      if (folder && o !== c) o.ax = 0.5
    }
    this.#past = !folder && this.#isPast(c)
    this.#fromCatch = !folder && !this.#past && Math.abs(c.pin - this.#stopY(c)) < 3
    this.#pull = { raw: c.pin, x, cell: c, touch, caught: false, asked: -1 }
    this.#tries = 0
    this.#touched = true
    this.#wake()
  }

  #drag(raw: number, x: number): void {
    const pull = this.#pull
    if (!pull) return
    const { cell: c } = pull
    const { mode, look } = this.#scene
    const { top, bottom } = c.span
    pull.raw = clamp(raw, top, bottom + 160)
    pull.x = x
    c.ax = clamp((x - c.x) / c.w, 0.08, 0.92)
    if (mode === 'folder') {
      const slices = this.#cells.filter((o) => o.toW > 0)
      const lowest = Math.max(...slices.map(this.#stopY))
      // Pulled through this look's catch: every photo drops to the next one.
      if (look >= 0 && look < 2 && pull.asked !== look && pull.raw > lowest + this.#limit) {
        pull.asked = look
        buzz(18)
        this.#on.onLook(look + 1)
      }
      return
    }
    const stop = this.#stopY(c)
    if (this.#past && pull.raw < stop) this.#past = false
    else if (!this.#past && this.#fromCatch && pull.raw > stop + this.#limit && this.#canPass(c)) {
      this.#past = true
      c.whip = true
      c.bendV = 500
      buzz(22)
    }
    const caught = !this.#past && pull.raw > stop
    if (caught && !pull.caught) buzz(8)
    pull.caught = caught
  }

  #release(): void {
    const pull = this.#pull
    if (!pull) return
    const { cell: c } = pull
    if (this.#scene.mode === 'folder') {
      const slices = this.#cells.filter((o) => o.toW > 0)
      const off = (i: number) =>
        slices.reduce((sum, o) => sum + Math.abs(heightOf(o.photo, fileOf(o.photo, o.photo.marks[i] ?? null), o.span) - o.pin), 0)
      const { look } = this.#scene
      for (const o of slices) o.wash = 0
      this.#pull = null
      if (look >= 0) {
        const nearest = [0, 1, 2].reduce((a, i) => (off(i) < off(a) ? i : a), look)
        if (nearest !== look) this.#on.onLook(nearest)
      }
    } else {
      const stop = this.#stopY(c)
      const y = this.#past ? pull.raw : Math.min(pull.raw, stop)
      const file = !this.#past && pull.raw >= stop && c.photo.stop ? c.photo.stop : (fileAt(c.photo, y, c.span)?.key ?? null)
      this.#pull = null
      c.wash = 0
      this.#rest(c, file)
      this.#past = false
    }
    this.#wake()
  }

  /* Pointers: down pulls, sideways moves the photo, two fingers or a double click look closer. */

  #down(e: PointerEvent): void {
    const target = e.target as Element
    const onRing = target.closest('[data-ride=ring]') !== null
    const { mode } = this.#scene
    if (e.button !== 0 || this.#cells.length === 0) return
    if (!onRing && target.closest(`button, input, label, a, ${ROWS}`)) return
    // On the start page a finger scrolls the page; only the ring pulls.
    if (mode === 'start' && e.pointerType === 'touch' && !onRing) return
    if (document.activeElement instanceof HTMLElement && !onRing) document.activeElement.blur()
    this.#root.setPointerCapture(e.pointerId)
    this.#fingers.set(e.pointerId, e)
    if (this.#fingers.size === 2 && mode === 'stage') {
      this.#release()
      this.#press = null
      this.#pinch = 0
      return
    }
    const { cx, cy } = this.#active
    this.#press = { x: e.clientX, y: e.clientY, raw: 0, onRing, touch: e.pointerType === 'touch', mode: '', cx, cy }
  }

  #move(e: PointerEvent): void {
    const { mode } = this.#scene
    if (!this.#press && this.#fingers.size === 0 && mode === 'folder' && !this.#phone && e.pointerType === 'mouse') {
      this.#hover((e.target as Element).closest(`button:not([data-photo]), ${ROWS}`) ? -1 : e.clientX)
    }
    if (!this.#fingers.has(e.pointerId)) return
    this.#fingers.set(e.pointerId, e)
    const c = this.#active
    if (this.#fingers.size === 2) {
      const [a, b] = [...this.#fingers.values()]
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      if (this.#pinch) this.#scaleBy(d / this.#pinch, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2)
      this.#pinch = d
      return
    }
    const press = this.#press
    if (!press) return
    const dx = e.clientX - press.x
    const dy = e.clientY - press.y
    if (press.mode === '') {
      if (Math.hypot(dx, dy) < 6) return
      const nearThread = Math.abs(press.y - this.#offsetTop() - c.pin) < 26
      const sideways = Math.abs(dx) > Math.abs(dy)
      press.mode = mode === 'folder' || press.onRing ? 'pull' : (c.toZ > 1 && !nearThread) || sideways ? 'pan' : 'pull'
      if (press.mode === 'pull') {
        this.#grab(press.x, press.touch)
        press.raw = this.#pull!.raw
      }
    }
    if (press.mode === 'pull') return this.#drag(press.raw + dy, e.clientX)
    const { w, h } = this.#rect(c)
    c.cx = this.#within(press.cx - dx / w, c.w / w)
    c.cy = this.#within(press.cy - dy / h, this.#H / h)
    this.#wake()
  }

  #up(e: PointerEvent): void {
    if (!this.#fingers.delete(e.pointerId)) return
    const press = this.#press
    this.#press = null
    if (!press) return
    if (press.mode === 'pull') return this.#release()
    if (press.mode !== '' || e.type === 'pointercancel' || press.onRing) return
    if (this.#scene.mode === 'folder') {
      const c = this.#cells.find((o) => e.clientX >= o.x && e.clientX < o.x + o.w)
      if (c) this.#on.onOpen(c.photo.id)
      return
    }
    if (e.timeStamp - this.#lastTap < 320) {
      const c = this.#active
      this.#zoomTo(c.toZ > 1.01 ? 1 : Math.max(2, this.#actualZ(c)), e.clientX, e.clientY)
      this.#lastTap = 0
    } else this.#lastTap = e.timeStamp
  }

  #hover(x: number): void {
    let changed = false
    for (const c of this.#cells) {
      const hot = x >= 0 && this.#scene.mode === 'folder' && x >= c.x && x < c.x + c.w
      if (hot !== c.hot) [c.hot, changed] = [hot, true]
    }
    if (!changed) return
    this.#layout()
    this.#wake()
  }

  #wheel(e: WheelEvent): void {
    const { mode } = this.#scene
    // The start page scrolls, and so do the menus and the rows along the bottom.
    if (mode === 'start' || this.#cells.length === 0 || (e.target as Element).closest(ROWS)) return
    e.preventDefault()
    const c = this.#active
    if (e.ctrlKey) {
      if (mode === 'stage') this.#scaleBy(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY)
      return
    }
    if (this.#press) return
    const unit = e.deltaMode ? 18 : 1
    if (mode === 'stage' && c.toZ > 1.01) {
      const { w, h } = this.#rect(c)
      c.cx = this.#within(c.cx + (e.deltaX * unit) / w, c.w / w)
      c.cy = this.#within(c.cy + (e.deltaY * unit) / h, this.#H / h)
      return this.#wake()
    }
    if (!this.#pull) this.#grab(mode === 'folder' ? e.clientX : c.x + c.w * c.ax, false)
    const pull = this.#pull!
    let raw = pull.raw + e.deltaY * unit * 0.5
    if (!this.#past && !this.#fromCatch) {
      const catches = mode === 'folder' ? Math.max(...this.#cells.filter((o) => o.toW > 0).map(this.#stopY)) : this.#stopY(c)
      raw = Math.min(raw, catches + this.#limit * 0.6)
    }
    this.#drag(raw, pull.x)
    window.clearTimeout(this.#wheelEnd)
    this.#wheelEnd = window.setTimeout(() => this.#release(), 170)
  }

  #offsetTop = () => this.#root.getBoundingClientRect().top

  /** Keeps the middle where the window still ends inside the photo; `view` is the share of it the window shows. */
  #within = (at: number, view: number) => (view >= 1 ? 0.5 : clamp(at, view / 2, 1 - view / 2))

  #aim(c: Cell, x: number, y: number): void {
    const rect = this.#rect(c)
    c.cx = clamp((x - rect.x) / rect.w, 0, 1)
    c.cy = clamp((y - rect.y) / rect.h, 0, 1)
  }

  /** Zooms by a factor with the point under the fingers held still. */
  #scaleBy(factor: number, x: number, y: number): void {
    const c = this.#active
    const before = this.#rect(c)
    const [u, v] = [(x - before.x) / before.w, (y - before.y) / before.h]
    c.z = c.toZ = clamp(c.z * factor, Math.min(this.#wholeZ(c), this.#actualZ(c)), Math.max(6, 3 / c.toS))
    const { w, h } = this.#rect(c)
    c.cx = this.#within(u + (c.w / 2 - (x - c.x)) / w, c.w / w)
    c.cy = this.#within(v + (this.#H / 2 - y) / h, this.#H / h)
    this.#layout()
    this.#wake()
  }
}
