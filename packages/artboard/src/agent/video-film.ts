// SPDX-License-Identifier: Apache-2.0
/**
 * The film op of the video op group (docs/spec/motion/film-post.md, 11.5): a video's motion
 * blur, grade, vignette and grain, set field by field (null: back to the default), and how
 * `design read` shows them. DOM-free and Node-free.
 */
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import type { ArtboardDocument, FilmSettings } from '../types'
import { FILM_RANGES, type FilmNumber } from '../video/film'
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
      sharp: z
        .array(elementId)
        .optional()
        .describe('the elements never motion-blurred (text that must stay crisp); [] none'),
    })
    .strict()
    .describe(
      'The whole film: motion blur, one grade (brightness, contrast, saturation, temperature), vignette and grain over every frame, the loudness of its sound; null resets a field',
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
    else if (v !== undefined) film[key] = v
  if (Object.keys(film).length) doc.film = film as FilmSettings
  else delete doc.film
  return { op: name }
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
]
