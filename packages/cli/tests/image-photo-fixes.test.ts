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
