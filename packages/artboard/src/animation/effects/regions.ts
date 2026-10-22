// SPDX-License-Identifier: Apache-2.0
// Lead light and paint fill (docs/spec/motion.md, 2.6, 2.7 and 9.17): regions of the
// element taking their colour one after another. Each region (a seeded Voronoi cell of the
// box) is an overlay whose backdrop filter changes the element under it (darkened glass;
// line art); the overlays fade out in turn, so the region shows as designed. Overlays are
// removed when the step ends: the element is as designed.
import { mulberry32 } from '../random'
import type { EffectContext, MotionEffect } from '../registry'
import type { OverlayPlan } from '../pieces'
import { lossy, num } from './kit'
import { cssOf, polygonOf, voronoi, type Cell } from './kit-sig'

/** the share of the run a region takes to change */
const TURN = 0.08

/**
 * The regions' overlays: each covers its cell with `filter` as a backdrop filter until its
 * moment (`start` + its place in `order` across the rest of the run), then fades out.
 */
function regionOverlays(cells: Cell[], order: number[], filter: string, start: number) {
  const span = Math.max(0.01, 1 - start - TURN)
  return order.map((index, k): OverlayPlan => {
    const at = start + (span * k) / Math.max(1, order.length - 1)
    const end = Math.min(1, at + TURN)
    return {
      // a pixel over its neighbours: no hairline between regions (9.20)
      st: `inset:0;clip-path:${polygonOf(cells[index]!.pts, 1)};backdrop-filter:${filter};-webkit-backdrop-filter:${filter}`,
      kf: [
        { offset: 0, opacity: 1 },
        { offset: Math.round(at * 1e4) / 1e4, opacity: 1, easing: cssOf('settle') },
        { offset: Math.round(end * 1e4) / 1e4, opacity: 0 },
        { offset: 1, opacity: 0 },
      ],
    }
  })
}

/** the cells of an element and their aspect */
const cellsOf = ({ box, seed }: EffectContext, count: number) =>
  voronoi(seed, count, Math.max(0.05, box.width) / Math.max(0.05, box.height))

export const leadLight: MotionEffect = {
  id: 'lead-light',
  kind: 'entrance',
  duration: 1600,
  easing: 'settle',
  params: { panes: 12 },
  // dark glass fades in; as the panes light, the whole brightens past its own and settles
  keyframes: () => [
    { o: 0, opacity: 0, bright: 1 },
    { o: 0.2, opacity: 1 },
    { o: 0.3, bright: 1 },
    { o: 0.85, bright: 1.18 },
    { o: 1, bright: 1 },
  ],
  runtime: (ctx) => {
    const cells = cellsOf(ctx, Math.max(2, Math.min(40, num(ctx.params.panes, 12))))
    // panes light in a seeded order
    const rand = mulberry32(ctx.seed ^ 0x51ed)
    const order = cells.map((_, i) => i)
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      ;[order[i], order[j]] = [order[j]!, order[i]!]
    }
    return { ov: regionOverlays(cells, order, 'brightness(.28) saturate(.4)', 0.3) }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'the panes are overlays: drawn from the player frame by frame',
}

export const paintFill: MotionEffect = {
  id: 'paint-fill',
  kind: 'entrance',
  duration: 1600,
  easing: 'settle',
  params: { line: 0.35, regions: 10 },
  keyframes: () => [
    { o: 0, opacity: 0 },
    { o: 0.2, opacity: 1 },
  ],
  runtime: (ctx) => {
    const cells = cellsOf(ctx, Math.max(2, Math.min(40, num(ctx.params.regions, 10))))
    // the largest region first
    const order = cells.map((_, i) => i).sort((a, b) => cells[b]!.area - cells[a]!.area || a - b)
    // a threshold at `line`: darker is ink, lighter is paper
    const line = Math.max(0.05, Math.min(0.95, num(ctx.params.line, 0.35)))
    const filter = `grayscale(1) brightness(${Math.round((0.5 / line) * 100) / 100}) contrast(12)`
    return { ov: regionOverlays(cells, order, filter, 0.3) }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'the regions are overlays: drawn from the player frame by frame',
}
