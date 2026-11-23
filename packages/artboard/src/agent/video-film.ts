// SPDX-License-Identifier: Apache-2.0
/**
 * The film op of the video op group (docs/spec/motion/film-post.md, 11.5): a video's motion
 * blur, grade, vignette and grain, set field by field (null: back to the default), and how
 * `design read` shows them. DOM-free and Node-free.
 */
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import type { ArtboardDocument, FilmBloom, FilmSettings } from '../types'
import { BLOOM_KEYS, BLOOM_RANGES, FILM_RANGES, type FilmNumber } from '../video/film'
import { LOUDNESS_MAX, LOUDNESS_MIN } from '../video/duck'
import { forEachElement } from '../utils/pages'
import { element, elementId, type OpRecord } from './op-common'

const WHAT: Record<FilmNumber, string> = {
  shutter: 'degrees of a frame the shutter is open (180: half a frame)',
  samples: 'the most sub-frame pictures a fast layer is averaged from',
  brightness: 'the grade over every frame',
  contrast: 'the grade, a multiple',
  saturation: 'the grade, a multiple (0 black and white)',
  temperature: 'warm (+) or cool (-) light, a fraction of the full shift',
  grain: 'film grain, new every frame (0.04-0.1; more costs export time)',
  vignette: 'darker corners',
}

const number = (key: FilmNumber) => {
  const [lo, hi, rest] = FILM_RANGES[key]
  const n = key === 'samples' ? z.number().int() : z.number()
  return n
    .min(lo)
    .max(hi)
    .nullable()
    .optional()
    .describe(`${lo}-${hi}, default ${rest}: ${WHAT[key]}`)
}

const [GAIN_LO, GAIN_HI] = BLOOM_RANGES.gain
const bloomNumber = (key: keyof typeof BLOOM_RANGES, what: string) => {
  const [lo, hi, rest] = BLOOM_RANGES[key]
  return z.number().min(lo).max(hi).optional().describe(`${lo}-${hi}, default ${rest}: ${what}`)
}

/** a film's bloom (docs/spec/motion/film-post.md, 11.8) */
const BLOOM = z
  .object({
    threshold: bloomNumber('threshold', 'a channel brighter than this glows'),
    radius: bloomNumber('radius', "the glow's blur, px of a 1080-line frame"),
    gain: bloomNumber('gain', '× the glow added over the frame (0.15-0.25 a film look)'),
    keys: z
      .array(
        z
          .object({
            at: z.number().min(0).describe('ms on the film clock'),
            value: z
              .number()
              .min(GAIN_LO)
              .max(GAIN_HI)
              .describe(`× the glow then, ${GAIN_LO}-${GAIN_HI}`),
            ease: z.string().optional().describe('easing to the next key; default linear'),
          })
          .strict(),
      )
      .max(BLOOM_KEYS)
      .optional()
      .describe('the gain keyframed (replaces gain); [] removes the keys'),
  })
  .strict()

export const FILM_SCHEMAS = {
  setFilm: z
    .object({
      op: z.literal('setFilm'),
      motionBlur: z
        .boolean()
        .nullable()
        .optional()
        .describe('motion blur of fast moves in the MP4/WebM export, default true'),
      ...(Object.fromEntries(
        (Object.keys(FILM_RANGES) as FilmNumber[]).map((k) => [k, number(k)]),
      ) as Record<FilmNumber, ReturnType<typeof number>>),
      loudness: z
        .number()
        .min(LOUDNESS_MIN)
        .max(LOUDNESS_MAX)
        .nullable()
        .optional()
        .describe(
          `the export's mix normalised to this LUFS (${LOUDNESS_MIN} to ${LOUDNESS_MAX}; -14 for the platforms), true peak at most -1 dBTP; null: off`,
        ),
      bloom: BLOOM.nullable()
        .optional()
        .describe(
          'a glow from the bright parts of every frame, two levels; the fields given merge into it; null: off',
        ),
      sharp: z
        .array(elementId)
        .optional()
        .describe('the elements never motion-blurred (text that must stay crisp); [] none'),
    })
    .strict()
    .describe(
      'The whole film: motion blur, one grade (brightness, contrast, saturation, temperature), vignette, grain and bloom over every frame, the loudness of its sound; null resets a field',
    ),
}

export type FilmOp = z.infer<typeof FILM_SCHEMAS.setFilm>

export const isFilmOp = (op: { op: string }): op is FilmOp => op.op in FILM_SCHEMAS

export function applyFilmOp(doc: ArtboardDocument, op: FilmOp): OpRecord {
  const { op: name, sharp, ...patch } = op
  if (!Object.keys(patch).length && !sharp) throw new OpError('give a field to change')
  if (sharp) {
    const keep = new Set(sharp.map((id) => element(doc, id).el))
    for (const page of doc.pages)
      forEachElement(page, (el) => {
        if (keep.has(el)) el.motionBlur = false
        else delete el.motionBlur
      })
  }
  const film: Record<string, unknown> = { ...doc.film }
  for (const [key, v] of Object.entries(patch))
    if (v === null) delete film[key]
    else if (key === 'bloom' && v) film.bloom = bloomPatch(doc.film?.bloom, v as FilmBloom)
    else if (v !== undefined) film[key] = v
  if (Object.keys(film).length) doc.film = film as FilmSettings
  else delete doc.film
  return { op: name }
}

/** the bloom with the fields given merged in; `keys: []` removes its keys */
function bloomPatch(old: FilmBloom | undefined, patch: FilmBloom): FilmBloom {
  const out: FilmBloom = { ...old, ...patch }
  if (patch.keys && !patch.keys.length) delete out.keys
  return out
}

/** the film settings in `design read`, and the elements kept sharp, when the video has any */
export function filmSummary(doc: ArtboardDocument) {
  const sharp: string[] = []
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      if (el.motionBlur === false) sharp.push(el.id)
    })
  if (!doc.film && !sharp.length) return {}
  return { film: { ...doc.film, ...(sharp.length ? { sharp } : {}) } }
}

export const FILM_NOTES = [
  'setFilm: one look for the whole film so photos and drawn shapes sit in one world: a light grade (contrast 1.05-1.15, saturation 0.85-1.1, temperature ±0.1-0.3), vignette 0.2-0.4, grain 0.04-0.1. Motion blur is on by default (fast moves smear as on film); an element that must stay crisp goes in sharp.',
  'setFilm bloom: glowing light over the whole film (neon, light lines, a bright product on dark) in one cheap pass, never blur on shapes: {threshold 0.5-0.7, gain 0.15-0.25}; lower gain when a saturated colour washes out. A flash lifts it for a moment: keys [{at: hit, value: 0.2}, {at: hit+33, value: 0.28, ease: "ease-out"}, {at: hit+230, value: 0.2}].',
]
