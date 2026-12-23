import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import encodeJpeg from '@jsquash/jpeg/encode.js'
import encodePng from '@jsquash/png/encode.js'
import './compress'

/** Smooth colour with some texture: big enough to have a quality curve, small enough to encode in milliseconds. */
function picture(width: number, height: number, alpha = 255): ImageData {
  const image = new ImageData(width, height)
  for (let i = 0; i < width * height; i++) {
    const [x, y] = [i % width, Math.floor(i / width)]
    const texture = ((x * 7919 + y * 104729) % 9) - 4
    image.data.set([x * 1.5 + texture, y * 1.5 + texture, 160 - x + texture, x < width / 2 ? alpha : 255], i * 4)
  }
  return image
}

let dir = ''
const run = async (...args: string[]) => {
  const child = Bun.spawn(['bun', join(import.meta.dir, 'crispcompress.ts'), ...args], {
    cwd: dir,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
  })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { out, err, code }
}
/** Straight from the codecs: our own encoder would mark them as finished. */
const save = async (path: string, image: ImageData) =>
  writeFile(join(dir, path), new Uint8Array(await (path.endsWith('.jpg') ? encodeJpeg(image, { quality: 100 }) : encodePng(image))))

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crispcompress-'))
  await mkdir(join(dir, 'in/sub'), { recursive: true })
  await Promise.all([
    save('in/photo.jpg', picture(160, 120)),
    save('in/photo.png', picture(160, 120)),
    save('in/sub/clear.png', picture(100, 80, 0)),
    writeFile(join(dir, 'in/notes.txt'), 'not an image'),
    writeFile(join(dir, 'broken.jpg'), new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 3])),
  ])
})
afterAll(() => rm(dir, { recursive: true, force: true }))

describe('--out', () => {
  test('keeps the tree, keeps same-named sources apart, and writes only what it lists', async () => {
    const { out, code } = await run('in', '--out', 'out', '--format', 'webp', '--json')
    expect(code).toBe(0)
    expect((await readdir(join(dir, 'out'), { recursive: true })).sort()).toEqual(['photo.jpg.webp', 'photo.png.webp', 'sub', 'sub/clear.webp'])
    const rows = JSON.parse(out)
    expect(rows).toHaveLength(3)
    for (const { outputs } of rows) {
      const [output] = outputs
      expect(output.met).toBe(true)
      expect(output.score).toBeGreaterThanOrEqual(80)
      expect((await stat(join(dir, 'out', output.path))).size).toBe(output.bytes)
    }
  })

  test('respects a byte limit, and resizes', async () => {
    const { out } = await run('in/photo.jpg', '--out', 'small', '--format', 'webp', '--max-size', '2kb', '--max-edge', '80', '--widths', '40,500', '--json')
    const [{ outputs }] = JSON.parse(out)
    expect(outputs.map((o: { path: string; width: number; height: number }) => [o.path, o.width, o.height])).toEqual([
      ['photo.webp', 80, 60],
      ['photo-40.webp', 40, 30],
    ])
    for (const output of outputs) expect(output.bytes).toBeLessThanOrEqual(2048)
  })

  test('a limit nothing meets gives the smallest result, says so and fails', async () => {
    const { out, code } = await run('in/photo.jpg', '--out', 'tiny', '--max-size', '10b', '--max-edge', '100', '--json')
    const [{ outputs }] = JSON.parse(out)
    expect(outputs[0]).toMatchObject({ width: 100, met: false })
    expect(outputs[0].format).not.toBe('original')
    expect(code).toBe(1)
  })

  test('same-named files from different folders: one is written, the others are errors', async () => {
    const folders = ['1', '2', '3', '4']
    for (const name of folders) {
      await mkdir(join(dir, 'same', name), { recursive: true })
      await save(`same/${name}/x.png`, picture(40, 30))
    }
    const { out, code } = await run(...folders.map((name) => `same/${name}`), '--out', 'one', '--format', 'webp', '--json')
    expect(JSON.parse(out).filter((row: { error?: string }) => !row.error)).toHaveLength(1)
    expect(code).toBe(1)
  })

  test('never overwrites a source', async () => {
    const before = await Bun.file(join(dir, 'in/photo.jpg')).bytes()
    const { err, code } = await run('in/photo.jpg', '--out', 'in', '--format', 'jpeg')
    expect(code).toBe(1)
    expect(err).toContain('overwrite an original')
    expect(await Bun.file(join(dir, 'in/photo.jpg')).bytes()).toEqual(before)
  })

  test('reports a broken file and still does the others', async () => {
    const { out, err, code } = await run('broken.jpg', 'in/photo.jpg', '--out', 'rest', '--format', 'webp')
    expect(code).toBe(1)
    expect(err).toContain('broken.jpg')
    expect(out).toContain('photo.webp')
  })

  test('refuses a JPEG that was only half downloaded', async () => {
    const whole = await readFile(join(dir, 'in/photo.jpg'))
    await writeFile(join(dir, 'half.jpg'), whole.subarray(0, whole.length / 2))
    // Something after the end of the picture is normal: phones store a second one there.
    await writeFile(join(dir, 'more.jpg'), new Uint8Array([...whole, 1, 2, 3]))
    const { out, err, code } = await run('half.jpg', 'more.jpg', '--out', 'halves', '--format', 'webp')
    expect(code).toBe(1)
    expect(err).toContain('half.jpg: the file is cut off')
    expect(out).toContain('more.webp')
    expect(await readdir(join(dir, 'halves'))).toEqual(['more.webp'])
  })
})

describe('--check', () => {
  test('fails on a wasteful image, passes on its own output, and writes nothing', async () => {
    const wasteful = await run('in/photo.jpg', '--check')
    expect(wasteful.code).toBe(1)
    expect(wasteful.out).toContain('1 of 1 image could be smaller')

    await run('in/photo.jpg', '--out', 'done', '--format', 'jpeg')
    const before = await readdir(join(dir, 'done'))
    const finished = await run('done', '--check')
    expect(finished.out).toContain('none worth compressing again')
    expect(finished.code).toBe(0)
    expect(await readdir(join(dir, 'done'))).toEqual(before)
  })
})

test('--check leaves animations and empty folders alone; --out does not pretend to have done them', async () => {
  await mkdir(join(dir, 'moving'))
  await mkdir(join(dir, 'empty'))
  const png = new Uint8Array(await encodePng(picture(20, 20)))
  // An animation control chunk right after the header is what makes a PNG an animation.
  const control = [0, 0, 0, 8, 0x61, 0x63, 0x54, 0x4c, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0]
  await writeFile(join(dir, 'moving/spinner.png'), new Uint8Array([...png.slice(0, 33), ...control, ...png.slice(33)]))
  const check = await run('moving', '--check')
  expect(check.out).toContain('skipped, animations')
  expect(check.code).toBe(0)
  expect((await run('moving', '--out', 'still')).code).toBe(1)
  expect((await run('empty', '--check')).code).toBe(0)
})

test('explains wrong options', async () => {
  for (const args of [['in'], ['in', '--check', '--out', 'x'], ['in', '--check', '--format', 'bmp'], ['in', '--check', '--max-size', '0'], ['in', '--out', 'x', '--format', 'png,png8'], ['nowhere', '--check'], []]) {
    const { err, code } = await run(...args)
    expect(code).toBe(2)
    expect(err).toContain('crispcompress --help')
  }
})
