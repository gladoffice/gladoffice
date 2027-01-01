// SPDX-License-Identifier: Apache-2.0
// The photo fixes on the command line (docs/spec/image-editor.md, Blur Background and Remove
// Scratches & Dust): blurBackground runs the cut-out model in this process.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { cutoutModelDir } from '../src/resources'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

const W = 96
const H = 64

/** writes a W × H PNG whose pixel (x, y) is `paint(x, y)` */
function png(dir: string, name: string, paint: (x: number, y: number) => number[]): string {
  const p = new PNG({ width: W, height: H })
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) p.data.set(paint(x, y), (y * W + x) * 4)
  const path = join(dir, name)
  writeFileSync(path, PNG.sync.write(p))
  return path
}

const pixel = (path: string, x: number, y: number) => {
  const p = PNG.sync.read(readFileSync(path))
  return [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)]
}

const opsFile = (dir: string, ops: unknown[]) => {
  const path = join(dir, 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return path
}

describe('photo fixes on the command line', () => {
  it('image apply removes scratches from a file', async () => {
    const dir = tempDir()
    // a soft gradient with a dark scratch across it and two light specks
    const ground = (x: number, y: number) => [120 + x, 100 + y, 90, 255]
    const path = png(dir, 'old.png', (x, y) =>
      Math.abs(y - 10 - x / 2) < 1 || (x - 20) ** 2 + (y - 50) ** 2 < 3
        ? [30, 30, 30, 255]
        : (x - 70) ** 2 + (y - 15) ** 2 < 3
          ? [250, 250, 250, 255]
          : ground(x, y),
    )
    const out = join(dir, 'fixed.png')
    const ops = opsFile(dir, [{ op: 'removeScratches' }])
    const r = await cli(['image', 'apply', path, '--ops', ops, '--out', out], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(JSON.parse(r.stdout).detail.records[0]).toBe('removeScratches on #0')
    // the marks take the ground's colours again
    for (const [x, y] of [
      [40, 30],
      [20, 50],
      [70, 15],
    ] as const) {
      const [r0, g0, b0] = pixel(out, x, y)
      const [r1, g1, b1] = ground(x, y)
      expect(
        Math.abs(r0! - r1!) + Math.abs(g0! - g1!) + Math.abs(b0! - b1!),
        `${x},${y}`,
      ).toBeLessThan(30)
    }
  }, 120_000)

  it('image apply replaces a sky and smooths skin', async () => {
    const dir = tempDir()
    // a sky over brown land, and a picture of a sky of one colour
    const view = png(dir, 'view.png', (x, y) =>
      y < 40 ? [110 + y, 170, 235, 255] : [90 + ((x * 7 + y * 5) % 11), 70, 40, 255],
    )
    const dusk = png(dir, 'dusk.png', () => [200, 40, 160, 255])
    const out = join(dir, 'new.png')
    const ops = opsFile(dir, [
      { op: 'smoothSkin', amount: 50 },
      { op: 'replaceSky', picture: dusk, layer: 0 },
    ])
    const r = await cli(['image', 'apply', view, '--ops', ops, '--out', out], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(JSON.parse(r.stdout).detail.records).toEqual([
      'skin of #0 smoothed as layer #1, the skin its mask',
      "sky of #0 replaced: group #3 of the land's tone (Levels) and the masked sky",
    ])
    expect(pixel(out, 48, 5)).toEqual([200, 40, 160, 255])
    expect(pixel(out, 48, 60)[2]).toBeLessThan(80)
    // no sky: refused, nothing written
    const none = join(dir, 'none.png')
    const lawn = png(dir, 'lawn.png', () => [60, 140, 50, 255])
    const sky = opsFile(dir, [{ op: 'replaceSky', sky: 'sunset' }])
    const refused = await cli(['image', 'apply', lawn, '--ops', sky, '--out', none], dir)
    expect(refused.code).toBe(1)
    expect(refused.stdout).toContain('no sky was found in #0')
  }, 120_000)

  it.skipIf(!cutoutModelDir())(
    'image apply blurs the background with the cut-out model',
    async () => {
      const dir = tempDir()
      // a red disc on one-pixel black and white columns
      const path = png(dir, 'disc.png', (x, y) =>
        (x - 48) ** 2 + (y - 32) ** 2 < 18 ** 2
          ? [200, 30, 40, 255]
          : x % 2
            ? [255, 255, 255, 255]
            : [0, 0, 0, 255],
      )
      const out = join(dir, 'blurred.png')
      const ops = opsFile(dir, [{ op: 'blurBackground', blur: 8 }])
      const r = await cli(['image', 'apply', path, '--ops', ops, '--out', out], dir)
      expect(r.code, r.stdout + r.stderr).toBe(0)
      expect(JSON.parse(r.stdout).detail.records[0]).toBe('background blurred in #0')
      // the columns far from the disc turn grey; the disc's middle keeps its colour
      expect(Math.abs(pixel(out, 4, 4)[0]! - pixel(out, 5, 4)[0]!)).toBeLessThan(60)
      expect(pixel(out, 48, 32)).toEqual([200, 30, 40, 255])
    },
    120_000,
  )
})
