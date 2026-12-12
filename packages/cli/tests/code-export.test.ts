// SPDX-License-Identifier: Apache-2.0
// Code elements in headless exports (docs/spec/code-layer.md, 8): drawn by their own code in
// the sandboxed code page only with --run-code, else their posters. A local Chrome draws them;
// skipped where there is none (or, for the GIF's frames, no ffmpeg).
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { createDocument, createPage } from '@gladoffice/artboard/utils/factory'
import { codeSrc, createCode } from '@gladoffice/artboard/code/model'
import { findBrowser } from '../src/formats/diagrams'
import { run, tempDir, writeGladFile } from './helpers'

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0

// red before half a second, blue after; a seeded green square in the corner
const SCRIPT = `const { ctx, width, height } = glad
glad.render = (t) => {
  ctx.fillStyle = t < 0.5 ? '#ff0000' : '#0000ff'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = 'rgb(0,' + Math.floor(glad.random() * 255) + ',0)'
  ctx.fillRect(0, 0, width / 4, height / 4)
}`

async function codeFile(dir: string): Promise<string> {
  const doc = createDocument({ name: 'Code', width: 160, height: 90 })
  doc.pages[0]!.elements = [
    { ...createCode({ width: 160, height: 90 }), id: 'code1', src: codeSrc(SCRIPT) },
  ]
  return writeGladFile(join(dir, 'code.glad'), doc)
}

/** the middle pixel's RGB of each frame of a GIF, 16 × 9 */
function middles(gif: string): number[][] {
  const out = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-i', gif, '-vf', 'scale=16:9', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { maxBuffer: 1 << 24 },
  )
  expect(out.status, String(out.stderr)).toBe(0)
  const frame = 16 * 9 * 3
  const at = (4 * 16 + 12) * 3
  return Array.from({ length: out.stdout.length / frame }, (_, i) => [
    ...out.stdout.subarray(i * frame + at, i * frame + at + 3),
  ])
}

const gif = (dir: string, file: string, out: string, extra: string[] = []) =>
  run(
    [
      'convert',
      file,
      '--to',
      'gif',
      '--fps',
      '10',
      '--seconds-per-page',
      '1',
      '--out',
      join(dir, out),
      '--json',
      ...extra,
    ],
    { cwd: dir },
  )

const red = (p: number[]) => p[0]! > 200 && p[2]! < 60
const blue = (p: number[]) => p[2]! > 200 && p[0]! < 60

describe.skipIf(!findBrowser())('code elements in headless exports', () => {
  it.skipIf(!hasFfmpeg)(
    "--run-code exports the code's own frames, the same each time",
    async () => {
      const dir = tempDir()
      const file = await codeFile(dir)
      const first = await gif(dir, file, 'a.gif', ['--run-code'])
      expect(first.code, first.stdout + first.stderr).toBe(0)
      expect(first.json().warnings ?? []).not.toContainEqual(
        expect.objectContaining({ code: 'code_not_run' }),
      )
      const frames = middles(join(dir, 'a.gif'))
      expect(red(frames[0]!), String(frames[0])).toBe(true)
      expect(blue(frames.at(-1)!), String(frames.at(-1))).toBe(true)
      const second = await gif(dir, file, 'b.gif', ['--run-code'])
      expect(second.code, second.stdout + second.stderr).toBe(0)
      expect(readFileSync(join(dir, 'b.gif')).equals(readFileSync(join(dir, 'a.gif')))).toBe(true)
    },
    240_000,
  )

  it.skipIf(!hasFfmpeg)(
    'without --run-code the export shows the poster and warns code_not_run',
    async () => {
      const dir = tempDir()
      const r = await gif(dir, await codeFile(dir), 'a.gif')
      expect(r.code, r.stdout + r.stderr).toBe(0)
      expect(r.json().warnings).toContainEqual(expect.objectContaining({ code: 'code_not_run' }))
      // no poster: the grey stand-in box
      for (const p of middles(join(dir, 'a.gif'))) expect(red(p) || blue(p)).toBe(false)
    },
    120_000,
  )

  it('render --time --run-code draws the code at that moment', async () => {
    const dir = tempDir()
    const file = await codeFile(dir)
    expect(red((await rendered(dir, file, 200)).pixel)).toBe(true)
    expect(blue((await rendered(dir, file, 800)).pixel)).toBe(true)
  }, 120_000)

  it('render --transitions --run-code draws the outgoing scene by its code too', async () => {
    const dir = tempDir()
    const doc = { ...createDocument({ name: 'Code', width: 160, height: 90 }), kind: 'video' }
    const scene = createPage()
    doc.pages[0]!.elements = [
      { ...createCode({ width: 160, height: 90 }), id: 'code1', src: codeSrc(SCRIPT) },
    ]
    doc.pages = [
      { ...doc.pages[0]!, advanceAfter: 1000 },
      { ...scene, advanceAfter: 1000, transition: { effect: 'fade', duration: 600 } },
    ]
    const file = await writeGladFile(join(dir, 'scenes.glad'), doc)
    // early in the fade: the white scene over the first one's code, blue by then
    const { pixel, warnings } = await rendered(dir, file, 1100, ['--transitions'])
    expect(warnings).not.toContainEqual(expect.objectContaining({ code: 'code_not_run' }))
    expect(pixel[2]!).toBeGreaterThan(200)
    expect(pixel[0]!).toBeLessThan(200)
  }, 120_000)
})

/** `render --time --run-code`: a pixel right of the middle, and the warnings */
async function rendered(dir: string, file: string, time: number, extra: string[] = []) {
  const out = join(dir, `t${time}`)
  const r = await run(
    ['render', file, '--time', String(time), '--run-code', '--out', out, '--json', ...extra],
    { cwd: dir },
  )
  expect(r.code, r.stdout + r.stderr).toBe(0)
  const path = (r.json().detail.files as { path: string }[])[0]!.path
  const png = PNG.sync.read(readFileSync(path))
  const i = (Math.round(png.height / 2) * png.width + Math.round((png.width * 3) / 4)) * 4
  return {
    pixel: [...png.data.subarray(i, i + 3)],
    warnings: (r.json().warnings ?? []) as { code: string }[],
  }
}
