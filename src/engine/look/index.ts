import type { Scorer } from './types'

export type { Scorer }

/** Exports of crates/look (built by scripts/build-wasm.sh). Pointers past 2 GB arrive negative. */
interface LookWasm {
  memory: WebAssembly.Memory
  alloc(length: number): number
  dealloc(pointer: number, length: number): void
  create(rgba: number, width: number, height: number): number
  destroy(look: number): void
  score(look: number, rgba: number): number
  diff_map(look: number, rgba: number, out: number): void
}

/** Source pixels per side of a heat map cell; crates/look/src/lib.rs has the same constant. */
const CELL = 8

let ready: Promise<void> | undefined
let wasm: LookWasm | undefined

/** Loads the scorer once; without an argument it fetches look.wasm. After a failure the next call tries again. */
export function initLook(source?: BufferSource | WebAssembly.Module): Promise<void> {
  return (ready ??= load(source).catch((error: unknown) => {
    ready = undefined
    throw error
  }))
}

async function load(source?: BufferSource | WebAssembly.Module): Promise<void> {
  const module =
    source === undefined ? await fetchModule() : source instanceof WebAssembly.Module ? source : await WebAssembly.compile(source)
  wasm = (await WebAssembly.instantiate(module)).exports as unknown as LookWasm
}

async function fetchModule(): Promise<WebAssembly.Module> {
  const response = await fetch(new URL('./look.wasm', import.meta.url))
  if (!response.ok) throw new Error(`Could not load the quality scorer (HTTP ${response.status})`)
  // Streaming compilation rejects any other type, and some hosts serve .wasm with a wrong one.
  return response.headers.get('content-type') === 'application/wasm'
    ? WebAssembly.compileStreaming(response)
    : WebAssembly.compile(await response.arrayBuffer())
}

export function createScorer(rgba: Uint8ClampedArray, width: number, height: number): Scorer {
  if (!wasm) throw new Error('createScorer needs initLook() first')
  const { memory, alloc, dealloc, create, destroy, score, diff_map } = wasm
  const bytes = width * height * 4

  // No cleanup on failure: the wasm only fails by trapping, and then its worker is replaced (see pool.ts).
  function withPixels<T>(pixels: Uint8ClampedArray, run: (pointer: number) => T): T {
    if (!(width > 0 && height > 0) || pixels.length !== bytes) {
      throw new RangeError(`Expected ${width}×${height} RGBA pixels, got ${pixels.length} bytes`)
    }
    const pointer = alloc(bytes) >>> 0
    new Uint8Array(memory.buffer).set(pixels, pointer)
    const result = run(pointer)
    dealloc(pointer, bytes)
    return result
  }

  let look = withPixels(rgba, (pointer) => create(pointer, width, height))
  const alive = () => {
    if (!look) throw new Error('This scorer was freed')
    return look
  }

  return {
    score: (changed) => withPixels(changed, (pointer) => score(alive(), pointer)),
    diffMap: (changed) => {
      const columns = Math.ceil(width / CELL)
      const rows = Math.ceil(height / CELL)
      const data = withPixels(changed, (pointer) => {
        const out = alloc(columns * rows) >>> 0
        diff_map(alive(), pointer, out)
        const map = new Uint8Array(memory.buffer, out, columns * rows).slice()
        dealloc(out, columns * rows)
        return map
      })
      return { data, width: columns, height: rows }
    },
    free: () => {
      if (look) destroy(look)
      look = 0
    },
  }
}
