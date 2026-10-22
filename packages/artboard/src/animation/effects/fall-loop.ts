// SPDX-License-Identifier: Apache-2.0
// Falling sprites (docs/spec/motion.md, 2.9 and 9.10): a loop of seeded sprites across the
// element's box: `snow`, `petals`, `leaves`, `bubbles` (they rise), slow `confetti`, or
// `stars` that twinkle in place. Each sprite falls once or twice a period, so the loop is
// seamless; it fades in at the top of the box and out at the bottom, sways once a fall and
// turns (paper and leaves turn over too).
import type { MotionKeyframe } from '../frame'
import type { MotionEffect, Piece } from '../registry'
import { mulberry32 } from '../random'
import { CONFETTI_COLORS } from './confetti'
import { colorsOf, round } from './kit-b2'

interface Kind {
  look: Piece['look']
  /** the sprite's longer side, px at 1080 p, and its other side as a share of it */
  size: [number, number]
  ratio: number
  colors: string[]
  /** degrees a fall turns, and whether it turns over as paper does */
  spin: number
  flutter?: true
  up?: true
}

const KINDS: Record<string, Kind> = {
  snow: { look: 'dot', size: [4, 10], ratio: 1, colors: ['#ffffff'], spin: 0 },
  petals: {
    look: 'petal',
    size: [9, 15],
    ratio: 0.7,
    colors: ['#f9c5d1', '#fbd3e0', '#f4a7bb'],
    spin: 360,
    flutter: true,
  },
  leaves: {
    look: 'leaf',
    size: [12, 20],
    ratio: 0.6,
    colors: ['#d9822b', '#c8553d', '#a3b04a', '#e0a458'],
    spin: 360,
    flutter: true,
  },
  bubbles: { look: 'bubble', size: [6, 18], ratio: 1, colors: ['#ffffff'], spin: 0, up: true },
  confetti: {
    look: 'paper',
    size: [8, 13],
    ratio: 0.6,
    colors: CONFETTI_COLORS,
    spin: 720,
    flutter: true,
  },
  stars: { look: 'spark', size: [6, 14], ratio: 1, colors: ['#fff6c9'], spin: 0 },
}

/** where in a fall a sprite has keyframes: faded in, swaying, faded out */
const FALL = [0, 0.06, 0.25, 0.5, 0.75, 0.94, 1]

export const fallLoop: MotionEffect = {
  id: 'fall-loop',
  kind: 'loop',
  duration: 8000,
  easing: 'linear',
  params: { kind: 'snow', count: 40, colors: '' },
  keyframes: () => [],
  pieces: ({ box, page, params, seed }) => {
    const rand = mulberry32(seed)
    const between = (a: number, b: number) => a + (b - a) * rand()
    const kind = KINDS[String(params.kind)] ?? KINDS.snow!
    const colors = colorsOf(params.colors, kind.colors)
    // at most 64 pieces a step (timeline.ts)
    const count = Math.max(0, Math.min(64, Math.round(Number(params.count) || 0)))
    const unit = page.height / 1080
    const out: Piece[] = []
    for (let i = 0; i < count; i++) {
      const w = round(between(kind.size[0], kind.size[1]) * unit, 10)
      const h = round(w * kind.ratio, 10)
      const color = colors[i % colors.length]!
      const x0 = round(between(0, 1) * (box.width - w))
      if (params.kind === 'stars') {
        // a twinkle once or twice a period at seeded moments
        const at = round(between(0, 0.7), 1e3)
        const off = { opacity: 0.25, scale: 0.4 }
        out.push({
          look: kind.look,
          x: x0,
          y: round(between(0, 1) * (box.height - h)),
          w,
          h,
          color,
          kf: [
            { o: 0, ...off },
            { o: at, ...off },
            { o: round(at + 0.15, 1e3), opacity: 1, scale: 1 },
            { o: round(at + 0.3, 1e3), ...off },
            { o: 1, ...off },
          ],
        })
        continue
      }
      // falls a period: 1 or 2; where in a fall it starts; its drift, sway and turn
      const m = rand() < 0.6 ? 1 : 2
      const phase = 0.001 + 0.998 * rand()
      const drift = between(-0.1, 0.1) * box.width
      const sway = between(4, 14) * unit
      const r0 = between(0, 360)
      const span = box.height - h
      const at = (f: number): Omit<MotionKeyframe, 'o'> => ({
        x: round(drift * f + sway * Math.sin(2 * Math.PI * f)),
        y: round(kind.up ? span * (1 - f) : span * f),
        ...(kind.spin ? { rotate: round(r0 + kind.spin * f) } : {}),
        ...(kind.flutter ? { ry: round(720 * f) } : {}),
        opacity: f <= 0 || f >= 1 ? 0 : f < 0.06 || f > 0.94 ? 0.5 : 1,
      })
      const kf: MotionKeyframe[] = [{ o: 0, ...at(phase) }]
      // each fall that the period cuts: its keyframes inside the period
      for (let j = 0; j <= m; j++)
        for (const f of FALL) {
          const u = (j - phase + f) / m
          if (u > 0 && u < 1) kf.push({ o: round(u, 1e5), ...at(f) })
        }
      kf.push({ o: 1, ...at(phase) })
      kf.sort((a, b) => a.o - b.o)
      out.push({ look: kind.look, x: x0, y: 0, w, h, color, kf })
    }
    return out
  },
  reduced: 'none',
  pptx: null,
  video: 'exact; the sprites are drawn over the element',
}
