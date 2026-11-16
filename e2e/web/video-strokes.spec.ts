// SPDX-License-Identifier: Apache-2.0
// Strokes drawn on natively in the video export (docs/spec/editors/design-animation.md, Video
// and animated GIF export › Strokes drawn on natively): a plain shape's Draw on or Route
// draw stroked by the compositor matches the frames captured as the player shows it. Runs
// against the artboard render harness (packages/artboard/dev/render.html at
// GLADOFFICE_RENDER_URL, docs/testing/e2e.md).
import { expect, test } from '@playwright/test'
import type { ArtboardDocument, ElementAnimation } from '../../packages/artboard/src/types'
import type { ShapeElement } from '../../packages/artboard/src/types'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import { ssim } from './video-frames-helpers'

const W = 960
const H = 540

const fx = (effect: string): ElementAnimation =>
  ({ effect, duration: 1000, delay: 0, trigger: 'auto', order: 0 }) as ElementAnimation

/**
 * one page holding one drawing shape, on a warm paper colour; `k` times the frame's size
 * (the export draws it at 1 / k)
 */
function strokeDoc(over: Partial<ShapeElement>, k = 1) {
  const doc = createDocument({ name: 'Strokes', width: W * k, height: H * k })
  doc.kind = 'deck'
  const page = createPage('#f4f0e6')
  page.elements = [
    createShape({
      id: 'drawing',
      x: 120 * k,
      y: 140 * k,
      width: 720 * k,
      height: 260 * k,
      fill: 'transparent',
      stroke: '#2d6cb0',
      strokeWidth: 6 * k,
      strokeCap: 'round',
      strokeJoin: 'round',
      animation: fx('draw-on'),
      ...over,
    }),
  ]
  doc.pages = [page]
  return doc
}

const AREA: [number, number, number, number] = [60, 60, 840, 420]
const TIMES = [100, 300, 500, 700, 950]

const cases: { name: string; doc: () => ArtboardDocument }[] = [
  {
    name: 'an open curve',
    doc: () =>
      strokeDoc({
        path: 'M0 50 Q12.5 0 25 50 Q37.5 100 50 50 Q62.5 0 75 50 Q87.5 100 100 50',
      }),
  },
  {
    name: 'an open curve drawn at half its page size',
    doc: () =>
      strokeDoc({ path: 'M0 50 Q12.5 0 25 50 Q37.5 100 50 50 Q62.5 0 75 50 Q87.5 100 100 50' }, 2),
  },
  {
    name: 'a closed filled outline',
    doc: () =>
      strokeDoc({
        path: 'M50 0 L61 35 L98 35 L68 57 L79 91 L50 70 L21 91 L32 57 L2 35 L39 35 Z',
        fill: '#f4c430',
        strokeJoin: 'miter',
        strokeCap: 'flat',
        strokeWidth: 8,
      }),
  },
  {
    name: 'an outline of several pieces',
    doc: () =>
      strokeDoc({
        path: 'M0 10 L100 10 M0 50 C30 20 70 80 100 50 M10 90 L90 90',
        strokeCap: 'flat',
      }),
  },
  {
    name: 'a flipped and turned shape',
    doc: () =>
      strokeDoc({
        path: 'M0 100 L30 0 L60 80 L100 20',
        flipH: true,
        rotation: 14,
        strokeCap: 'square',
        strokeJoin: 'bevel',
        opacity: 0.7,
      }),
  },
  {
    name: 'a route draw',
    doc: () =>
      strokeDoc({
        path: 'M0 90 C20 0 50 100 70 30 S95 10 100 60',
        animation: fx('route-draw'),
      }),
  },
]

for (const c of cases)
  test(`a plain shape's stroke drawn on natively matches the frames captured as the player shows it: ${c.name}`, async ({
    page,
  }) => {
    // the harness is a dev server: its first page compiles the export's modules
    test.setTimeout(480_000)
    await page.goto(
      new URL('render.html', process.env.GLADOFFICE_RENDER_URL ?? 'http://127.0.0.1:4400/').href,
    )
    await page.waitForFunction(() => typeof window.__videoFrames === 'function')
    const doc = c.doc()
    const run = (strokes: boolean) =>
      page.evaluate(([d, o]) => window.__videoFrames(d, o), [
        doc,
        { width: W, height: H, times: TIMES, area: AREA, glyphs: true, strokes },
      ] as const)
    const captured = await run(false)
    const drawn = await run(true)
    const [, , w, h] = AREA
    const scores = TIMES.map((_, i) => ssim(drawn.frames[i]!, captured.frames[i]!, w, h))
    console.log(
      c.name,
      scores.map((s) => s.toFixed(4)).join(' '),
      `${drawn.ms | 0} ms vs ${captured.ms | 0} ms`,
    )
    for (const s of scores) expect(s).toBeGreaterThanOrEqual(0.98)
    // it draws: the first moment is not the last
    expect(ssim(drawn.frames[0]!, drawn.frames.at(-1)!, w, h)).toBeLessThan(0.98)
  })
