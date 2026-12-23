#!/usr/bin/env node
import { once } from 'node:events'
import { appendFileSync } from 'node:fs'
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import { availableParallelism, totalmem } from 'node:os'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { isMainThread, parentPort, Worker } from 'node:worker_threads'
import { formatBytes, savings } from '../src/engine/format-bytes.ts'
import { getFormat, getLook, LOOKS, outputPath, type FormatId, type Goal, type LookId } from '../src/engine/formats.ts'
import { compress, Unsupported, type Compressed, type Job } from './compress.ts'

const HELP = `Makes the smallest copy of each image that still looks the same.

  crispcompress <files or folders> --out <folder>
  crispcompress <files or folders> --check

  --out <folder>      where the copies go; the folder tree is kept
  --check             write nothing; fail when an image could be a third smaller or more
  --look <look>       flicker, stare (default) or glance: how closely people will look
  --format <list>     avif, webp, jpeg, png, png8, jxl. Default: the smallest one per image
                      (with --check: the format the image already has)
  --max-size <size>   the best-looking file within a limit such as 200kb, instead of a look
  --max-edge <px>     shrink images whose longest side is over this
  --widths <list>     also write smaller widths, such as 480,960
  --json              print the results as JSON
`

const FORMAT_NAMES: Record<string, FormatId> = {
  avif: 'avif',
  webp: 'webp',
  jpeg: 'jpeg',
  jpg: 'jpeg',
  png: 'png',
  png8: 'png-lossy',
  jxl: 'jxl',
}
const IMAGE = /\.(jpe?g|png|webp|avif|heic|heif|jxl)$/i
/**
 * --check lets smaller savings pass. Our own files are recognised, but one another tool compressed well also shrinks
 * again by 10 to 35%, at the cost of a second loss. JPEGs saved at quality 80 to 95 shrink by 40 to 55%.
 */
const WORTH_IT = 1 / 3

class UsageError extends Error {}

function wholeNumber(name: string, value: string): number {
  if (!/^[1-9]\d*$/.test(value)) throw new UsageError(`${name} takes a whole number, not "${value}"`)
  return Number(value)
}

function byteCount(value: string): number {
  const match = /^(\d+(?:\.\d+)?)\s*(b|kb|mb)?$/i.exec(value)
  const bytes = match ? Math.floor(Number(match[1]) * { b: 1, kb: 1000, mb: 1_000_000 }[(match[2] ?? 'b').toLowerCase()]!) : 0
  if (bytes < 1) throw new UsageError(`--max-size takes a size such as 200kb, not "${value}"`)
  return bytes
}

const listOf = (value: string) => value.split(',').map((part) => part.trim())

function readOptions(args: string[]) {
  let parsed
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        out: { type: 'string', short: 'o' },
        check: { type: 'boolean', default: false },
        look: { type: 'string' },
        format: { type: 'string' },
        'max-size': { type: 'string' },
        'max-edge': { type: 'string' },
        widths: { type: 'string' },
        json: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    })
  } catch (error) {
    throw new UsageError((error as Error).message)
  }
  const { values, positionals: paths } = parsed
  if (values.help) return null
  if (paths.length === 0) throw new UsageError('Name at least one image or folder')
  if (values.check === (values.out !== undefined)) throw new UsageError('Use either --out <folder> or --check')
  if (values.check && values.widths) throw new UsageError('--widths only works with --out')
  if (values.look && values['max-size']) throw new UsageError('Use either --look or --max-size')
  const look = (values.look ?? 'stare') as LookId
  if (!LOOKS.some((l) => l.id === look)) throw new UsageError(`--look is flicker, stare or glance, not "${look}"`)
  const formats = values.format && values.format !== 'auto' ? listOf(values.format.toLowerCase()) : null
  const unknown = formats?.find((name) => !Object.hasOwn(FORMAT_NAMES, name))
  if (unknown !== undefined) throw new UsageError(`Unknown format "${unknown}"`)
  if (formats?.includes('png') && formats.includes('png8')) throw new UsageError('png and png8 would write the same file: choose one')

  const goal: Goal = values['max-size'] ? { kind: 'fit', maxBytes: byteCount(values['max-size']) } : { kind: 'look', look }
  const job: Omit<Job, 'file'> = {
    formats: formats ? [...new Set(formats.map((name) => FORMAT_NAMES[name]))] : values.check && !values.format ? 'same' : 'auto',
    goal,
    resize: values['max-edge'] ? { maxEdge: wholeNumber('--max-edge', values['max-edge']) } : null,
    widths: values.widths ? [...new Set(listOf(values.widths).map((w) => wholeNumber('--widths', w)))] : [],
  }
  return { paths, out: values.out, json: values.json, job }
}

interface Source {
  file: string
  /** Inside the output folder, with '/' between folders. */
  path: string
}

async function findImages(paths: string[], out: string | undefined): Promise<Source[]> {
  const found = new Map<string, Source>()
  const outDir = out === undefined ? null : resolve(out)
  const add = (file: string, path: string) => found.has(file) || found.set(file, { file, path: path.split(sep).join('/') })
  const walk = async (dir: string, root: string) => {
    // Earlier output inside a source folder is not a source.
    if (dir === outDir) return
    for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) await walk(path, root)
      else if (entry.isFile() && IMAGE.test(entry.name)) add(path, relative(root, path))
    }
  }
  for (const path of paths) {
    const info = await stat(path).catch(() => null)
    if (!info) throw new UsageError(`There is nothing at ${path}`)
    if (info.isDirectory()) await walk(resolve(path), resolve(path))
    else add(resolve(path), basename(path))
  }
  return [...found.values()]
}

type Reply = { ok: true; result: Compressed } | { ok: false; error: string; unsupported?: boolean }
type Done = Source & Reply

async function compressAll(sources: Source[], job: Omit<Job, 'file'>, onDone: (done: Done) => Promise<void>): Promise<void> {
  const queue = [...sources]
  // shortcut: allows 2.5 GB each, what a 24 megapixel AVIF takes; go by each image's size if larger ones run out.
  const lanes = Math.min(queue.length, 8, Math.max(1, Math.min(availableParallelism() - 1, Math.floor(totalmem() / 2.5e9))))
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      let worker: Worker | null = null
      for (let source = queue.shift(); source; source = queue.shift()) {
        worker ??= new Worker(fileURLToPath(import.meta.url))
        let reply: Reply
        try {
          worker.postMessage({ ...job, file: source.file } satisfies Job)
          ;[reply] = (await once(worker, 'message')) as [Reply]
        } catch (error) {
          // The worker itself died, usually out of memory. The next image gets a new one.
          reply = { ok: false, error: (error as Error).message }
          worker = null
        }
        await onDone({ ...source, ...reply })
      }
      await worker?.terminate()
    }),
  )
}

/** Writes one image's files. Two sources never share an output, and no source is ever overwritten. */
async function makeWriter(sources: Source[], out: string) {
  const stem = (path: string) => path.slice(0, path.length - extname(path).length).toLowerCase()
  const stems = Map.groupBy(sources, (s) => stem(s.path))
  const identity = async (file: string) => {
    const info = await stat(file).catch(() => null)
    return info && `${info.dev}:${info.ino}`
  }
  const originals = new Set(await Promise.all(sources.map((s) => identity(s.file))))
  const written = new Set<string>()

  return async (source: Source, { outputs }: Compressed): Promise<string[]> => {
    // photo.jpg next to photo.png: keep the extension in the name, so both survive as .avif.
    const base = stems.get(stem(source.path))!.length > 1 ? `${source.path}.x` : source.path
    const paths: string[] = []
    for (const output of outputs) {
      const suffix = output.resizedTo === null ? '' : `-${output.resizedTo}`
      const path = output.format === null ? source.path : outputPath(base, { format: output.format, goal: { kind: 'lossless' } }, { suffix })
      const target = join(out, path)
      // Claimed before anything is awaited: other images are being written at the same time.
      if (written.has(target.toLowerCase())) throw new Error(`another image already became ${path}`)
      written.add(target.toLowerCase())
      const existing = await identity(target)
      if (existing && originals.has(existing)) throw new Error('that would overwrite an original: choose another --out folder')
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, output.bytes)
      paths.push(path)
    }
    return paths
  }
}

interface Row {
  file: string
  error?: string
  /** --check only: why this image was left out. */
  skipped?: string
  bytes?: number
  width?: number
  height?: number
  tooBig?: boolean
  outputs?: { path?: string; format: string; bytes: number; width: number; height: number; quality: number | null; score: number; met: boolean }[]
}

const percent = (from: number, to: number) => {
  const saved = Math.min(99, Math.round(savings(from, to) * 100))
  return saved > 0 ? `-${saved}%` : saved < 0 ? `+${-saved}%` : 'same size'
}

function describe(row: Row, goal: Goal): string[] {
  if (row.error) return [`${row.file}: ${row.error}`]
  if (row.skipped) return [`${row.file}: skipped, ${row.skipped}`]
  return row.outputs!.map((o) => {
    const size = `${formatBytes(row.bytes!)} -> ${formatBytes(o.bytes)}`
    if (o.format === 'original') return `${row.file}  ${formatBytes(o.bytes)}  ${o.met ? 'already as small as it gets' : 'over the limit, and nothing smaller was found'}`
    const missed = o.met ? '' : goal.kind === 'fit' ? '  over the limit' : `  does not reach ${getLook((goal as { look: LookId }).look).label}`
    return `${o.path ?? row.file}  ${size}  ${percent(row.bytes!, o.bytes)}  ${o.format}, scores ${Math.max(0, Math.round(o.score))}${missed}`
  })
}

async function main(): Promise<number> {
  const options = readOptions(process.argv.slice(2))
  if (!options) {
    console.log(HELP)
    return 0
  }
  const { paths, out, json, job } = options
  const sources = await findImages(paths, out)
  if (sources.length === 0) {
    if (out !== undefined) throw new UsageError('No images found there')
    console.log(json ? '[]' : 'No images found there')
    return 0
  }

  const write = out === undefined ? null : await makeWriter(sources, out)
  const rows = new Map<string, Row>()
  await compressAll(sources, job, async (done) => {
    const file = relative(process.cwd(), done.file)
    let row: Row
    try {
      if (!done.ok) {
        // An image this tool can't improve is no reason to fail a check. An output that is missing is.
        rows.set(done.file, (row = { file, [done.unsupported && !write ? 'skipped' : 'error']: done.error }))
        if (!json) for (const line of describe(row, job.goal)) console[row.error ? 'error' : 'log'](line)
        return
      }
      const { result } = done
      const written = await write?.(done, result)
      const main = result.outputs.filter((o) => o.resizedTo === null)
      const smallest = Math.min(...main.filter((o) => o.met).map((o) => o.bytes.length))
      row = {
        file,
        bytes: result.sourceBytes,
        width: result.width,
        height: result.height,
        ...(!write && {
          tooBig: job.goal.kind === 'fit' ? result.sourceBytes > job.goal.maxBytes : savings(result.sourceBytes, smallest) >= WORTH_IT,
        }),
        outputs: result.outputs.map(({ bytes, format, width, height, quality, score, met }, i) => ({
          ...(written && { path: written[i] }),
          format: format ? getFormat(format).label : 'original',
          bytes: bytes.length,
          width,
          height,
          quality,
          score,
          met,
        })),
      }
    } catch (error) {
      row = { file, error: (error as Error).message }
    }
    rows.set(done.file, row)
    if (json || (row.tooBig === false && !row.error)) return
    for (const line of describe(row, job.goal)) console[row.error ? 'error' : 'log'](line)
  })

  const ordered = sources.map((s) => rows.get(s.file)!)
  const failed = ordered.filter((r) => r.error).length
  const skipped = ordered.filter((r) => r.skipped).length
  const tooBig = ordered.filter((r) => r.tooBig)
  const missed = write && job.goal.kind === 'fit' ? ordered.filter((r) => r.outputs?.some((o) => !o.met)).length : 0
  const measured = write ? ordered.filter((r) => r.outputs) : tooBig
  const before = measured.reduce((sum, r) => sum + r.bytes!, 0)
  const after = measured.reduce((sum, r) => sum + r.outputs![0].bytes, 0)
  const images = (n: number) => `${n} image${n === 1 ? '' : 's'}`
  const summary = write
    ? `${images(measured.length)}: ${formatBytes(before)} -> ${formatBytes(after)}${before > 0 ? `, ${percent(before, after)}` : ''}`
    : tooBig.length > 0
      ? `${tooBig.length} of ${images(ordered.length)} could be smaller: ${formatBytes(before)} -> ${formatBytes(after)}`
      : `${images(ordered.length - failed - skipped)} checked, none worth compressing again`
  const failures = [failed > 0 && `${images(failed)} could not be processed`, missed > 0 && `${images(missed)} could not be made to fit the limit`]
    .filter(Boolean)
    .join(', ')

  if (json) console.log(JSON.stringify(ordered, null, 2))
  else for (const line of ['', summary, failures].filter((l, i) => i === 0 || l)) console.log(line)
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = ordered.filter((r) => r.error || r.skipped || write || r.tooBig).flatMap((r) => describe(r, job.goal))
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### CrispCompress\n\n${summary}\n${failures && `\n${failures}\n`}${lines.length > 0 ? `\n\`\`\`text\n${lines.join('\n')}\n\`\`\`\n` : ''}\n`)
  }
  return failed > 0 || tooBig.length > 0 || missed > 0 ? 1 : 0
}

if (isMainThread) {
  main().then(
    (code) => (process.exitCode = code),
    (error: unknown) => {
      console.error(error instanceof UsageError ? `${error.message}\n\ncrispcompress --help shows every option.` : error)
      process.exitCode = 2
    },
  )
} else {
  parentPort!.on('message', async (job: Job) => {
    let reply: Reply
    try {
      reply = { ok: true, result: await compress(job) }
    } catch (error) {
      reply = { ok: false, // The decoders also throw things that are not errors.
        error: error instanceof Error ? error.message : 'the file is damaged, or of a kind this tool can’t read, such as CMYK', unsupported: error instanceof Unsupported }
    }
    parentPort!.postMessage(reply)
  })
}
