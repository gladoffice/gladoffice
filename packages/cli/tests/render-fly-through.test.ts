// SPDX-License-Identifier: Apache-2.0
// `render --transitions` draws a fly-through's move as the video export draws it
// (docs/spec/fly-through.md, 5, render; 2.7).
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { createDocument, createShape } from '@gladoffice/artboard/utils/factory'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { findBrowser } from '../src/formats/diagrams'
import { serializeDesign } from '../src/formats/design'
import { designPageScript } from '../src/resources'
import { run, tempDir } from './helpers'

const W = 400
const H = 224
const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0

/** a 400 × 224 video of two 2 s scenes on a depth road; the move into the second takes 1 s */
async function roadVideo(): Promise<string> {
  const doc: ArtboardDocument = { ...createDocument({ width: W, height: H }), kind: 'video' }
  const scene = (id: string, color: string, x: number) => ({
    ...doc.pages[0]!,
    id,
    advanceAfter: 2000,
    background: 'transparent',
    elements: [{ ...createShape({ x, y: 50, width: 120, height: 120 }), fill: color }],
  })
  doc.pages = [scene('one', '#ff3030', 40), scene('two', '#30c0ff', 240)]
  doc.flyThrough = {
    kind: 'road',
    theme: 'neon',
    stops: { two: { duration: 1000, ease: 'linear' } },
  }
  const file = join(tempDir(), 'road.glad')
  writeFileSync(file, await serializeDesign(doc))
  return file
}

/** the frame at `time` ms on the video's clock, its moves drawn */
async function frame(file: string, time: number): Promise<Uint8Array> {
  const r = await run([
    'render',
    file,
    '--out',
    tempDir(),
    '--time',
    String(time),
    '--transitions',
    '--scale',
    '1',
    '--json',
  ])
  expect(r.code, r.stdout).toBe(0)
  const png = PNG.sync.read(readFileSync(r.json().detail.files[0].path))
  expect([png.width, png.height]).toEqual([W, H])
  return png.data
}

/** the mean difference of two RGBA pictures of the same size, over R, G and B (0–255) */
function diff(a: Uint8Array, b: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < a.length; i += 4)
    for (let c = 0; c < 3; c++) sum += Math.abs(a[i + c]! - b[i + c]!)
  return sum / ((a.length / 4) * 3)
}

describe.skipIf(!findBrowser() || !hasFfmpeg)('the fly-through in render', () => {
  // the page script bundled once up front: on a busy machine bundling it can outlast the
  // browser's launch timeout of the first render
  beforeAll(() => designPageScript().then(() => undefined), 300_000)

  it("a rendered frame mid-move differs from both rest frames and matches the export's frame", async () => {
    const file = await roadVideo()
    const rest1 = await frame(file, 1000)
    const mid = await frame(file, 2500)
    const rest2 = await frame(file, 3500)
    // the app's own video export of the same moment
    const dir = tempDir()
    const out = join(dir, 'road.mp4')
    const r = await run(['convert', file, '--to', 'mp4', '--out', out, '--no-sound', '--json'], {
      cwd: dir,
    })
    expect(r.code, r.stdout).toBe(0)
    const raw = spawnSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-ss',
        '2.5',
        '-i',
        out,
        '-frames:v',
        '1',
        '-vf',
        `scale=${W}:${H}`,
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        '-',
      ],
      { maxBuffer: 64 * 1024 * 1024 },
    )
    const exported = new Uint8Array(raw.stdout)
    expect(exported.length).toBe(W * H * 4)
    const fromRest = Math.min(diff(mid, rest1), diff(mid, rest2))
    const fromExport = diff(mid, exported)
    const numbers = `mid–rest ${fromRest.toFixed(1)}, mid–export ${fromExport.toFixed(1)}`
    // the move is drawn: neither scene at rest
    expect(fromRest, numbers).toBeGreaterThan(8)
    // and as the export draws it, within the MP4's and the scaling's error
    expect(fromExport, numbers).toBeLessThan(Math.min(10, fromRest / 2))
  }, 600_000)

  it("a rendered frame mid-move fades a revealing scene's body and is black under a transparent fill", async () => {
    // a fixed camera without a backdrop draws nothing of its own: only the scenes paint
    const doc: ArtboardDocument = { ...createDocument({ width: W, height: H }), kind: 'video' }
    const scene = (id: string, elements: ArtboardDocument['pages'][number]['elements']) => ({
      ...doc.pages[0]!,
      id,
      advanceAfter: 2000,
      background: 'transparent',
      elements,
    })
    const heading = { ...createShape({ x: 40, y: 50, width: 120, height: 120 }), fill: '#ff3030' }
    const body = { ...createShape({ x: 240, y: 50, width: 120, height: 120 }), fill: '#30c0ff' }
    doc.pages = [scene('one', []), scene('two', [{ ...heading, role: 'heading' as const }, body])]
    doc.flyThrough = {
      kind: 'fixed',
      stops: { two: { duration: 1000, ease: 'linear', reveal: true } },
    }
    const file = join(tempDir(), 'reveal.glad')
    writeFileSync(file, await serializeDesign(doc))
    // 40 % into the move: scene two shows at 40 %, its body still hidden by zoom reveal
    const px = await frame(file, 2400)
    const at = (x: number, y: number) => [...px.slice((y * W + x) * 4, (y * W + x) * 4 + 3)]
    const [r, g, b] = at(100, 110)
    expect(r, 'the heading stays').toBeGreaterThan(60)
    expect(Math.max(g!, b!)).toBeLessThan(30)
    expect(Math.max(...at(300, 110)), 'the body is hidden').toBeLessThan(30)
    expect(Math.max(...at(5, 5)), 'black where nothing paints').toBeLessThan(10)
  }, 300_000)
})
