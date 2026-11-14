// SPDX-License-Identifier: Apache-2.0
// Text effects in the video export drawn from pictures of the text taken once (docs/spec/
// editors.md, Video and animated GIF export › Frames): the frames match the ones captured
// as the player shows them, frame by frame. Runs against the artboard render harness
// (packages/artboard/dev/render.html at GLADOFFICE_RENDER_URL, AGENTS.md, Commands).
import { expect, test } from '@playwright/test'
import type { ArtboardDocument, ElementAnimation } from '../../packages/artboard/src/types'
import { createDocument, createPage, createText } from '../../packages/artboard/src/utils/factory'

declare global {
  interface Window {
    __videoFrames: (
      doc: ArtboardDocument,
      opts: {
        width: number
        height: number
        times: number[]
        area: [number, number, number, number]
        glyphs: boolean
      },
    ) => Promise<{ frames: number[][]; ms: number }>
  }
}

const W = 960
const H = 540

const fx = (effect: string, over: Partial<ElementAnimation> = {}): ElementAnimation =>
  ({ effect, duration: 1200, delay: 0, trigger: 'auto', order: 0, ...over }) as ElementAnimation

/** one page of text moving by `effect`, on white */
function textDoc(effect: ElementAnimation, over: Parameters<typeof createText>[0] = {}) {
  const doc = createDocument({ name: 'Glyphs', width: W, height: H })
  doc.kind = 'deck'
  const page = createPage('#ffffff')
  page.elements = [
    createText({
      id: 'title',
      text: 'Pictures of words rise into their lines',
      x: 80,
      y: 120,
      width: 800,
      height: 300,
      fontSize: 72,
      color: '#14161a',
      animation: effect,
      ...over,
    }),
  ]
  doc.pages = [page]
  return doc
}

/** the mean structural similarity of two RGBA areas' luminance, over 8 × 8 windows */
function ssim(a: number[], b: number[], w: number, h: number): number {
  const luma = (d: number[]) => {
    const out = new Float64Array(w * h)
    for (let i = 0; i < w * h; i++)
      out[i] = 0.299 * d[i * 4]! + 0.587 * d[i * 4 + 1]! + 0.114 * d[i * 4 + 2]!
    return out
  }
  const x = luma(a)
  const y = luma(b)
  const c1 = (0.01 * 255) ** 2
  const c2 = (0.03 * 255) ** 2
  let sum = 0
  let n = 0
  for (let by = 0; by + 8 <= h; by += 4)
    for (let bx = 0; bx + 8 <= w; bx += 4) {
      let mx = 0
      let my = 0
      for (let j = 0; j < 8; j++)
        for (let i = 0; i < 8; i++) {
          mx += x[(by + j) * w + bx + i]!
          my += y[(by + j) * w + bx + i]!
        }
      mx /= 64
      my /= 64
      let vx = 0
      let vy = 0
      let cov = 0
      for (let j = 0; j < 8; j++)
        for (let i = 0; i < 8; i++) {
          const dx = x[(by + j) * w + bx + i]! - mx
          const dy = y[(by + j) * w + bx + i]! - my
          vx += dx * dx
          vy += dy * dy
          cov += dx * dy
        }
      vx /= 63
      vy /= 63
      cov /= 63
      sum += ((2 * mx * my + c1) * (2 * cov + c2)) / ((mx * mx + my * my + c1) * (vx + vy + c2))
      n++
    }
  return sum / n
}

const AREA: [number, number, number, number] = [40, 60, 880, 420]

const cases: {
  name: string
  doc: () => ArtboardDocument
  times: number[]
  /** the lowest SSIM by browser, where it is not 0.99 */
  min?: Record<string, number>
}[] = [
  {
    name: 'text rise by line',
    doc: () => textDoc(fx('text-rise')),
    times: [100, 300, 500, 800, 1100],
  },
  {
    name: 'text rise by word',
    doc: () => textDoc(fx('text-rise', { split: 'word' } as Partial<ElementAnimation>)),
    times: [100, 300, 500, 800, 1100],
  },
  {
    name: 'text pop by word',
    doc: () => textDoc(fx('text-pop')),
    times: [100, 300, 500, 800, 1100],
  },
  {
    name: 'tracking in, centred, over two lines',
    doc: () => textDoc(fx('track-in', { duration: 900 }), { align: 'center' }),
    times: [60, 200, 400, 600, 850],
    // WebKit draws text at a fractional place with its own rasterisation, which a picture
    // moved by the same fraction does not reproduce: the graphemes land within 1 px of the
    // player's (mean 0.4 px, ink equal), SSIM 0.9858-0.9882 (2026-11-14; Chromium 0.993-0.996).
    // Before the pictures' places were measured with the capture's spans in place it was
    // 0.979-0.984 with graphemes up to 2.2 px off (editors.md, Frames)
    min: { webkit: 0.985 },
  },
]

for (const c of cases)
  test(`${c.name} drawn from its glyphs matches the frames captured as the player shows it`, async ({
    page,
    browserName,
  }) => {
    // the harness is a dev server: its first page compiles the export's modules
    test.setTimeout(480_000)
    await page.goto(
      new URL('render.html', process.env.GLADOFFICE_RENDER_URL ?? 'http://127.0.0.1:4400/').href,
    )
    await page.waitForFunction(() => typeof window.__videoFrames === 'function')
    const doc = c.doc()
    const run = (glyphs: boolean) =>
      page.evaluate(([d, o]) => window.__videoFrames(d, o), [
        doc,
        { width: W, height: H, times: c.times, area: AREA, glyphs },
      ] as const)
    const captured = await run(false)
    const drawn = await run(true)
    const [, , w, h] = AREA
    const scores = c.times.map((_, i) => ssim(drawn.frames[i]!, captured.frames[i]!, w, h))
    console.log(
      c.name,
      scores.map((s) => s.toFixed(4)).join(' '),
      `${drawn.ms | 0} ms vs ${captured.ms | 0} ms`,
    )
    for (const s of scores) expect(s).toBeGreaterThanOrEqual(c.min?.[browserName] ?? 0.99)
    // it moves: the first moment is not the last
    expect(ssim(drawn.frames[0]!, drawn.frames.at(-1)!, w, h)).toBeLessThan(0.98)
  })
