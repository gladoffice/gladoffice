// SPDX-License-Identifier: Apache-2.0
// A video's film post settings read from the document (docs/spec/motion/film-post.md,
// 10.1): every field clamped to its range, a field of the wrong type ignored, absent ones
// at their defaults; only a video document reads them. And the look's numbers and CSS (10.3).
// Pure.
import { fnv1a, mulberry32 } from '../animation/random'
import type { ArtboardDocument, FilmBloom, FilmSettings } from '../types'

/** a film's bloom, filled in: its keys sorted by time (11.8) */
export type Bloom = Required<Omit<FilmBloom, 'keys'>> & { keys: NonNullable<FilmBloom['keys']> }

/** the film post's settings, filled in (the loudness is the mix's: video.md, 4); bloom null: off */
export type Film = Required<Omit<FilmSettings, 'loudness' | 'bloom'>> & { bloom: Bloom | null }

/** each number's range and default */
export const FILM_RANGES = {
  shutter: [1, 360, 180],
  samples: [2, 16, 8],
  brightness: [0.5, 1.5, 1],
  contrast: [0.5, 1.5, 1],
  saturation: [0, 2, 1],
  temperature: [-1, 1, 0],
  grain: [0, 1, 0],
  vignette: [0, 1, 0],
} as const satisfies Record<
  Exclude<keyof FilmSettings, 'motionBlur' | 'loudness' | 'bloom'>,
  readonly number[]
>

/** the bloom's ranges and defaults (11.8); a key's value has the gain's range */
export const BLOOM_RANGES = {
  threshold: [0, 0.95, 0.6],
  radius: [2, 48, 12],
  gain: [0, 2, 0.2],
} as const satisfies Record<Exclude<keyof FilmBloom, 'keys'>, readonly number[]>
/** the most gain keys a bloom keeps */
export const BLOOM_KEYS = 64

export type FilmNumber = keyof typeof FILM_RANGES

export const FILM_DEFAULTS: Film = {
  motionBlur: true,
  bloom: null,
  ...(Object.fromEntries(Object.entries(FILM_RANGES).map(([k, r]) => [k, r[2]])) as Record<
    FilmNumber,
    number
  >),
}

/** the film settings `doc` plays with: a video's, clamped; any other kind's: none at all */
export function filmOf(doc: Pick<ArtboardDocument, 'kind' | 'film'>): Film {
  if (doc.kind !== 'video') return { ...FILM_DEFAULTS, motionBlur: false }
  const raw = (doc.film && typeof doc.film === 'object' ? doc.film : {}) as Record<string, unknown>
  const out: Film = { ...FILM_DEFAULTS }
  if (typeof raw.motionBlur === 'boolean') out.motionBlur = raw.motionBlur
  for (const [key, [lo, hi]] of Object.entries(FILM_RANGES) as [FilmNumber, readonly number[]][]) {
    const v = raw[key]
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = Math.min(hi!, Math.max(lo!, v))
  }
  out.samples = Math.round(out.samples)
  out.bloom = bloomOf(raw.bloom)
  return out
}

const clampTo = (v: unknown, [lo, hi, rest]: readonly number[]) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi!, Math.max(lo!, v)) : rest!

/** a file's bloom, clamped (11.8): null when absent or not an object */
function bloomOf(raw: unknown): Bloom | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const b = raw as Record<string, unknown>
  const keys = (Array.isArray(b.keys) ? b.keys : [])
    .filter(
      (k): k is { at: number; value: number; ease?: unknown } =>
        !!k && Number.isFinite(k.at) && Number.isFinite(k.value),
    )
    .map((k) => ({
      at: Math.max(0, k.at),
      value: clampTo(k.value, BLOOM_RANGES.gain),
      ...(typeof k.ease === 'string' ? { ease: k.ease } : {}),
    }))
    .sort((a, c) => a.at - c.at)
    .slice(0, BLOOM_KEYS)
  return {
    threshold: clampTo(b.threshold, BLOOM_RANGES.threshold),
    radius: clampTo(b.radius, BLOOM_RANGES.radius),
    gain: clampTo(b.gain, BLOOM_RANGES.gain),
    keys,
  }
}

/** whether the film has a look to draw over its frames (a grade, a wash, a vignette, grain) */
export const hasLook = (f: Film): boolean =>
  f.brightness !== 1 ||
  f.contrast !== 1 ||
  f.saturation !== 1 ||
  f.temperature !== 0 ||
  f.vignette > 0 ||
  f.grain > 0

// ── the look (11.3): shared by the export's canvas (export/video/look.ts) and the preview's CSS

/**
 * the temperature as channel gains (a white balance), multiplied over the frame: warm keeps
 * red and takes blue down by up to 40 % and green by 15 %, cool the other way round
 */
const GAIN_FAR = 0.4
const GAIN_MID = 0.15
/** the vignette: clear to VIGNETTE_INNER of the way to a corner, black at vignette × 0.7 there */
export const VIGNETTE_INNER = 0.45
const VIGNETTE_DARK = 0.7
/** the grain tile's side, px */
export const GRAIN_TILE = 256

/** the grade as one CSS / canvas filter; '' when it changes nothing */
export function gradeFilter(f: Film): string {
  const parts: string[] = []
  if (f.brightness !== 1) parts.push(`brightness(${f.brightness})`)
  if (f.contrast !== 1) parts.push(`contrast(${f.contrast})`)
  if (f.saturation !== 1) parts.push(`saturate(${f.saturation})`)
  return parts.join(' ')
}

/** the temperature's colour to multiply the frame by (CSS `rgb()`), or null */
export function wash(f: Film): string | null {
  if (!f.temperature) return null
  const k = Math.abs(f.temperature)
  const far = Math.round(255 * (1 - GAIN_FAR * k))
  const mid = Math.round(255 * (1 - GAIN_MID * k))
  return f.temperature > 0 ? `rgb(255,${mid},${far})` : `rgb(${far},${mid},255)`
}

/** the vignette's corner darkness (0: none) */
export const vignetteAlpha = (f: Film): number => f.vignette * VIGNETTE_DARK

/**
 * The grain tile's pixels (RGBA, GRAIN_TILE square): grey noise around mid grey from a
 * fixed seed, the same on every machine; `overlay` leaves mid grey unchanged
 */
export function grainPixels(): Uint8ClampedArray {
  const next = mulberry32(fnv1a('gladoffice-film-grain'))
  const out = new Uint8ClampedArray(GRAIN_TILE * GRAIN_TILE * 4)
  for (let i = 0; i < out.length; i += 4) {
    // three uniforms: close to a bell curve around mid grey
    const v = 128 + (next() + next() + next() - 1.5) * 120
    out[i] = out[i + 1] = out[i + 2] = v
    out[i + 3] = 255
  }
  return out
}

/** where frame `n`'s grain starts in the tile (tile px): a new place every frame */
export function grainOffset(n: number): [number, number] {
  const h = fnv1a(`grain:${n}`)
  return [h % GRAIN_TILE, (h >>> 8) % GRAIN_TILE]
}

/**
 * the grain's cell, output px: 3 at 1080 lines, 2 at 720 (one in 360 lines, 2026-11-16; was one
 * in 720): a coarser grain reads as film at a lower amount (film-post.md 11.6)
 */
export const grainCell = (shortSide: number): number => Math.max(1, Math.round(shortSide / 360))

/** the preview's grain frame at `ms` (the export counts its own frames) */
export const previewGrainFrame = (ms: number): number => Math.floor((Math.max(0, ms) * 30) / 1000)

/**
 * The look as CSS over a `width` × `height` screen (the preview stage, render --time):
 * the grade as the scenes' `filter`, then the wash, the vignette and the grain as layers
 * with their own blend modes; `tile` the grain tile as a URL (absent: no grain)
 */
export function filmCss(
  f: Film,
  frame: number,
  width: number,
  height: number,
  tile?: string,
): { filter: string; layers: string[] } {
  const box = 'position:absolute;inset:0;pointer-events:none;'
  const layers: string[] = []
  const w = wash(f)
  if (w) layers.push(`${box}background:${w};mix-blend-mode:multiply`)
  const v = vignetteAlpha(f)
  if (v > 0)
    layers.push(
      `${box}background:radial-gradient(ellipse farthest-corner at 50% 50%,rgba(0,0,0,0) ${VIGNETTE_INNER * 100}%,rgba(0,0,0,${v}) 100%)`,
    )
  if (f.grain > 0 && tile) {
    const cell = grainCell(Math.min(width, height))
    const [ox, oy] = grainOffset(frame)
    layers.push(
      `${box}background-image:url("${tile}");background-size:${GRAIN_TILE * cell}px;background-position:${-ox * cell}px ${-oy * cell}px;image-rendering:pixelated;opacity:${f.grain};mix-blend-mode:overlay`,
    )
  }
  return { filter: gradeFilter(f), layers }
}
