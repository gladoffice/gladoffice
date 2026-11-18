// SPDX-License-Identifier: Apache-2.0
// Lines between two points, strokes drawn on over a range and arcs with a fading end, as
// `render` draws them with the editor's own PageRenderer (docs/spec/agent-editors.md,
// Fields; motion/build-foundation.md, Draw range; editors/design-formatting.md, Stroke fade).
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

/** a 600 × 500 white video scene with the elements and animations the ops add */
function scene(ops: unknown[]): string {
  const base: ArtboardDocument = {
    ...createDocument({ width: 600, height: 500 }),
    kind: 'video',
  }
  base.pages[0]!.advanceAfter = 3000
  base.pages[0]!.background = '#ffffff'
  const out = applyDesignOps(base, ops)
  if ('failure' in out) throw new Error(out.failure.error)
  const file = join(tempDir(), 'strokes.glad')
  writeFileSync(file, serializeDesign(out.doc))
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
      scene([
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
})
