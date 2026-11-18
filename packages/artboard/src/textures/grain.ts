// SPDX-License-Identifier: Apache-2.0
// Film grain and halftone dots over a picture or a whole page (docs/spec/editors/design-styles.md,
// Grain and halftone). Pure: the same markup on the canvas, in every picture of the page, in the
// website and in the SVG export; seeded, so every export draws the same grain.

/** a static print texture over a picture or a page */
export interface Grain {
  /** film: grey noise laid over with `overlay`; halftone: a 45° dot screen, `multiply` */
  kind: 'film' | 'halftone'
  /** 0–1: how strongly it shows (the layer's opacity) */
  amount: number
  /** px: film, the grain's cell (0.5–8); halftone, the dots' pitch (2–48) */
  size: number
}

/** what takes a grain: a picture element and a page */
export interface Grainy {
  /** a print texture over it (design-styles.md, Grain and halftone) */
  grain?: Grain
}

export const GRAIN_KINDS = ['film', 'halftone'] as const
export const GRAIN_SIZE: Record<Grain['kind'], readonly [number, number, number]> = {
  film: [0.5, 8, 1.5],
  halftone: [2, 48, 8],
}
/** the noise's seed: the same grain on every machine and in every export */
const SEED = 7

/** a grain from a file or an op: clamped to its ranges, or undefined when it is not one */
export function cleanGrain(raw: unknown): Grain | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const g = raw as Record<string, unknown>
  const kind = GRAIN_KINDS.find((k) => k === g.kind)
  if (!kind || typeof g.amount !== 'number' || !Number.isFinite(g.amount)) return undefined
  const [lo, hi, size] = GRAIN_SIZE[kind]
  const own = typeof g.size === 'number' && Number.isFinite(g.size) ? g.size : size
  const amount = Math.min(1, Math.max(0, g.amount))
  return amount > 0 ? { kind, amount, size: Math.min(hi, Math.max(lo, own)) } : undefined
}

/** `target`'s grain as `cleanGrain` keeps it, or none */
export function keepGrain(target: Grainy): void {
  const grain = cleanGrain(target.grain)
  if (grain) target.grain = grain
  else delete target.grain
}

/** how the texture mixes with what lies under it */
export const grainBlend = (g: Grain): 'overlay' | 'multiply' =>
  g.kind === 'film' ? 'overlay' : 'multiply'

const n = (v: number) => String(Math.round(v * 1000) / 1000)

/**
 * The texture as an SVG of its own (`id`: unique in the page), filling `box` (page px; absent:
 * 100 % of where it is placed). Laid in a page's SVG (`laid`, the default with a box) it
 * carries its blend and amount; otherwise the caller lays it over with `grainBlend` at `amount`.
 */
export function grainSvg(
  g: Grain,
  id: string,
  box?: { x: number; y: number; w: number; h: number },
  laid = !!box,
): string {
  const at = box
    ? `x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}"`
    : 'width="100%" height="100%"'
  const style = laid ? ` style="mix-blend-mode:${grainBlend(g)}" opacity="${n(g.amount)}"` : ''
  const body =
    g.kind === 'film'
      ? `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="${n(0.7 / g.size)}" numOctaves="2" seed="${SEED}" stitchTiles="stitch"/><feColorMatrix values="0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0 0 0 0 1"/></filter><rect width="100%" height="100%" filter="url(#${id})"/>`
      : `<pattern id="${id}" width="${n(g.size)}" height="${n(g.size)}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="${n(g.size / 2)}" cy="${n(g.size / 2)}" r="${n(g.size * 0.3)}" fill="#000"/></pattern><rect width="100%" height="100%" fill="url(#${id})"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" ${at}${style} aria-hidden="true">${body}</svg>`
}
