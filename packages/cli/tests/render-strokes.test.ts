// SPDX-License-Identifier: Apache-2.0
// Lines between two points, strokes drawn on over a range and arcs with a fading end, as
// `render` draws them with the editor's own PageRenderer (docs/spec/agent-editors.md,
// Fields; motion/build-foundation.md, Draw range; editors/design-formatting.md, Stroke fade).
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { createDocument } from '@gladoffice/artboard/utils/factory'
import { applyDesignOps } from '@gladoffice/artboard/agent/design-ops'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { findBrowser } from '../src/formats/diagrams'
import { serializeDesign } from '../src/formats/design'
import { run, tempDir } from './helpers'

/** a 600 × 500 white video scene with the elements and animations the ops add, played linearly */
async function scene(ops: unknown[]): Promise<string> {
  const base: ArtboardDocument = {
    ...createDocument({ width: 600, height: 500 }),
    kind: 'video',
  }
  base.pages[0]!.advanceAfter = 3000
  base.pages[0]!.background = '#ffffff'
  const out = applyDesignOps(base, ops)
  if ('failure' in out) throw new Error(out.failure.error)
  // linear (the ops take the effect's own easing), so half the run is half the stroke
  for (const el of out.doc.pages[0]!.elements)
    for (const a of el.animations ?? (el.animation ? [el.animation] : [])) a.easing = 'linear'
  const file = join(tempDir(), 'strokes.glad')
  writeFileSync(file, await serializeDesign(out.doc))
  return file
}

/** the frame `time` ms into `file` (the page at rest without it) */
async function frame(file: string, time?: number): Promise<PNG> {
  const args = ['render', file, '--out', tempDir(), '--json']
  if (time !== undefined) args.push('--time', String(time))
  const r = await run(args)
  expect(r.code, r.stdout).toBe(0)
  return PNG.sync.read(readFileSync(r.json().detail.files[0].path))
}

/** the darkest channel mean of the pixels within 2 px of page point (x, y) (255 white) */
function tone(png: PNG, x: number, y: number): number {
  const sx = png.width / 600
  let min = 255
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const px = Math.round((x + dx) * sx)
      const py = Math.round((y + dy) * sx)
      const i = (py * png.width + px) * 4
      min = Math.min(min, (png.data[i]! + png.data[i + 1]! + png.data[i + 2]!) / 3)
    }
  return min
}

/** the points along the segment (x1, y1)–(x2, y2) at the shares `at` */
const along = (x1: number, y1: number, x2: number, y2: number, at: number[]) =>
  at.map((t) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t] as const)

const RAY = { type: 'line', id: 'ray', x1: 100, y1: 100, x2: 500, y2: 400 }

describe.skipIf(!findBrowser())('lines, ranges and arcs as render draws them', () => {
  it('a line from (100, 100) to (500, 400) is drawn along the diagonal only', async () => {
    const png = await frame(
      await scene([
        { op: 'addElement', page: 0, element: { ...RAY, stroke: '#000000', strokeWidth: 6 } },
      ]),
    )
    for (const [x, y] of along(100, 100, 500, 400, [0.05, 0.25, 0.5, 0.75, 0.95]))
      expect(tone(png, x, y), `${x},${y}`).toBeLessThan(80)
    // the box's other corners and the middle of its sides stay white
    for (const [x, y] of [
      [500, 100],
      [100, 400],
      [300, 100],
      [500, 250],
    ] as const)
      expect(tone(png, x, y), `${x},${y}`).toBeGreaterThan(240)
  }, 180_000)

  it("draw-on at half its run draws half the line's length", async () => {
    // a horizontal line from x 100 to 500, drawn on linearly over 1 s with no fill wait
    const file = await scene([
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'line',
          id: 'l',
          x1: 100,
          y1: 250,
          x2: 500,
          y2: 250,
          stroke: '#000000',
          strokeWidth: 8,
        },
      },
      {
        op: 'addAnimation',
        id: 'l',
        effect: 'draw-on',
        trigger: 'auto',
        duration: 1000,

        params: { fill: 0 },
      },
    ])
    const half = await frame(file, 500)
    for (const x of [110, 200, 280]) expect(tone(half, x, 250), `${x}`).toBeLessThan(80)
    for (const x of [320, 400, 490]) expect(tone(half, x, 250), `${x}`).toBeGreaterThan(240)
  }, 180_000)

  it('draw-on from 0.2 to 0.8 draws only that stretch', async () => {
    const file = await scene([
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'line',
          id: 'l',
          x1: 100,
          y1: 250,
          x2: 500,
          y2: 250,
          stroke: '#000000',
          strokeWidth: 8,
        },
      },
      {
        op: 'addAnimation',
        id: 'l',
        effect: 'draw-on',
        trigger: 'auto',
        duration: 1000,

        params: { fill: 0, from: 0.2, to: 0.8, direction: 'center' },
      },
    ])
    // before it starts nothing, half-way the middle 30 %, after it the stretch 180..420 held
    const mid = await frame(file, 500)
    for (const x of [250, 300, 350]) expect(tone(mid, x, 250), `${x}`).toBeLessThan(80)
    for (const x of [150, 220, 380, 450]) expect(tone(mid, x, 250), `${x}`).toBeGreaterThan(240)
    const end = await frame(file, 2000)
    for (const x of [190, 300, 410]) expect(tone(end, x, 250), `${x}`).toBeLessThan(80)
    for (const x of [120, 170, 430, 480]) expect(tone(end, x, 250), `${x}`).toBeGreaterThan(240)
  }, 180_000)

  it("an arc's stroke fades out over its last part", async () => {
    // the upper half of a circle round (300, 300), radius 200, from 9 o'clock to 3 o'clock
    const file = await scene([
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'shape',
          id: 'bow',
          shapeId: 'arc',
          x: 100,
          y: 100,
          width: 400,
          height: 400,
          startAngle: 180,
          endAngle: 0,
          stroke: '#000000',
          strokeWidth: 16,
          strokeFade: 0.5,
        },
      },
    ])
    const png = await frame(file)
    // solid over its first half (9 o'clock to 12), fading after, gone at its end
    const at = (deg: number) => {
      const a = (deg * Math.PI) / 180
      return tone(png, 300 + 200 * Math.cos(a), 300 + 200 * Math.sin(a))
    }
    expect(at(185)).toBeLessThan(60)
    expect(at(250)).toBeLessThan(60)
    const fading = [290, 315, 340].map(at)
    expect(fading[0]!).toBeLessThan(fading[1]!)
    expect(fading[1]!).toBeLessThan(fading[2]!)
    expect(at(358)).toBeGreaterThan(235)
    // the pie's centre and the lower half stay white
    expect(tone(png, 300, 300)).toBeGreaterThan(240)
    expect(at(60)).toBeGreaterThan(240)
  }, 180_000)

  it('an arc draws on with a range', async () => {
    const file = await scene([
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'shape',
          id: 'bow',
          shapeId: 'arc',
          x: 100,
          y: 100,
          width: 400,
          height: 400,
          startAngle: 180,
          endAngle: 0,
          stroke: '#000000',
          strokeWidth: 16,
        },
      },
      {
        op: 'addAnimation',
        id: 'bow',
        effect: 'draw-on',
        trigger: 'auto',
        duration: 1000,

        params: { fill: 0 },
      },
    ])
    const half = await frame(file, 500)
    const at = (deg: number) => {
      const a = (deg * Math.PI) / 180
      return tone(half, 300 + 200 * Math.cos(a), 300 + 200 * Math.sin(a))
    }
    // half its length: 9 o'clock to 12
    expect(at(200)).toBeLessThan(60)
    expect(at(260)).toBeLessThan(60)
    expect(at(290)).toBeGreaterThan(240)
    expect(at(340)).toBeGreaterThan(240)
  }, 180_000)
})

describe('lines and arcs pass the CLI design check', () => {
  it('a level line between two points and a PowerPoint preset arc are valid', async () => {
    const file = await scene([
      { op: 'addElement', page: 0, element: { ...RAY, y2: 100 } },
      {
        op: 'addElement',
        page: 0,
        element: { type: 'shape', shapeId: 'arc', startAngle: 180, endAngle: 0 },
      },
    ])
    const r = await run(['design', 'check', file, '--json'])
    const issues = r.json().detail.issues as { level: string; message: string }[]
    expect(issues.filter((i) => i.level === 'error')).toEqual([])
  })
})

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0

/** a glowing red diagonal ray, drawn on over 1 s, on a 600 × 500 black scene of 2 s */
async function glowingRay(): Promise<string> {
  return await scene([
    { op: 'setBackground', page: 0, fill: '#000000' },
    { op: 'setSceneLength', page: 0, length: 2000 },
    {
      op: 'addElement',
      page: 0,
      element: { ...RAY, stroke: '#ff3b3b', strokeWidth: 4 },
    },
    { op: 'setEffects', id: 'ray', glow: { color: '#ff3b3b', size: 12 } },
    { op: 'addAnimation', id: 'ray', effect: 'draw-on', trigger: 'auto', params: { fill: 0 } },
  ])
}

/** the red and green of the pixel at page point (x, y) of an RGBA picture `w` px wide */
const rg = (data: Uint8Array, w: number, scale: number, x: number, y: number) => {
  const i = (Math.round(y * scale) * w + Math.round(x * scale)) * 4
  return [data[i]!, data[i + 1]!] as const
}

/** points beside the ray a quarter along it, `d` px off it on its normal */
const beside = (d: number) => {
  const [mx, my] = [200, 175]
  const n = [-0.6, 0.8] // the unit normal of (400, 300)
  return [mx + n[0]! * d, my + n[1]! * d] as const
}

describe.skipIf(!findBrowser())("a diagonal line's glow", () => {
  it("a diagonal line's glow shows beside it in render", async () => {
    // mid-draw: the line drawn natively by the compositor, as the player draws it
    const png = await frame(await glowingRay(), 700)
    // 7 px off the line (outside its 4 px stroke): the glow's red, no green
    const [r, g] = rg(png.data, png.width, png.width / 600, ...beside(7))
    expect(r).toBeGreaterThan(40)
    expect(g).toBeLessThan(r / 2)
    // far off: the black ground
    expect(rg(png.data, png.width, png.width / 600, ...beside(60))[0]).toBeLessThan(10)
  }, 180_000)
})

describe.skipIf(!findBrowser() || !hasFfmpeg)("a diagonal line's glow in the MP4", () => {
  it("a diagonal line's glow shows beside it in the MP4 (the compositor's native stroke)", async () => {
    const file = await glowingRay()
    const dir = tempDir()
    const out = join(dir, 'ray.mp4')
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
        '1.8',
        '-i',
        out,
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        '-',
      ],
      { maxBuffer: 64 * 1024 * 1024 },
    )
    const width = r.json().detail.width as number
    const data = new Uint8Array(raw.stdout)
    expect(data.length).toBeGreaterThan(0)
    const [red, green] = rg(data, width, width / 600, ...beside(7))
    expect(red).toBeGreaterThan(40)
    expect(green).toBeLessThan(red / 2)
    expect(rg(data, width, width / 600, ...beside(60))[0]).toBeLessThan(16)
  }, 300_000)
})
