// SPDX-License-Identifier: Apache-2.0
/**
 * Motion rules of the template and design validator (validate-rules.mjs imports them): the
 * text effects' parameters and a video's film settings. Plain JavaScript without Node APIs,
 * shared with the browser.
 */

/** the text effects' parameters and their ranges (docs/spec/motion.md, 9.35) */
const TEXT_PARAM_RANGES = { stagger: [0, 500], distance: [0, 300], blur: [0, 40] }

/** what is wrong with a text effect's parameters, or with a word swap, or null (9.35) */
export function textMotionProblem(a, type) {
  const p = a.params ?? {}
  const inRange = (v, lo, hi) => v === undefined || (Number.isFinite(v) && v >= lo && v <= hi)
  if (a.effect === 'text-rise' || a.effect === 'text-blur' || a.effect === 'text-pop') {
    for (const [k, [lo, hi]] of Object.entries(TEXT_PARAM_RANGES))
      if (!inRange(p[k], lo, hi)) return `${a.effect} params.${k} must be a number in ${lo}–${hi}`
    return null
  }
  if (a.effect !== 'word-swap') return null
  if (type !== 'text') return 'word-swap is for text boxes'
  if (p.words !== undefined) {
    if (typeof p.words !== 'string') return 'word-swap params.words must be text'
    if (p.words.split('|').filter((w) => w.trim()).length > 12)
      return 'word-swap params.words: at most 12 words, separated by |'
  }
  if (!inRange(p.swap, 100, 1000)) return 'word-swap params.swap must be ms in 100–1000'
  if (!inRange(p.stagger, 0, 500)) return 'word-swap params.stagger must be ms in 0–500'
  if (p.split !== undefined && p.split !== 'none' && p.split !== 'grapheme')
    return 'word-swap params.split must be none or grapheme'
  return null
}

// a video's film settings (FILM_RANGES in packages/artboard/src/video/film.ts;
// docs/spec/motion/film-post.md, 10.1)
const FILM_RANGES = {
  shutter: [1, 360],
  samples: [2, 16],
  brightness: [0.5, 1.5],
  contrast: [0.5, 1.5],
  saturation: [0, 2],
  temperature: [-1, 1],
  grain: [0, 1],
  vignette: [0, 1],
}

/** what is wrong with a document's or template's `film` (none when absent) */
export function filmProblems(film) {
  if (film === undefined) return []
  if (!film || typeof film !== 'object' || Array.isArray(film))
    return ['film must be an object of film settings (docs/spec/motion/film-post.md)']
  const out = []
  for (const [key, v] of Object.entries(film)) {
    const range = FILM_RANGES[key]
    if (key === 'motionBlur') {
      if (typeof v !== 'boolean') out.push('film.motionBlur must be true or false')
    } else if (!range) out.push(`film: unknown field "${key}"`)
    else if (
      !(Number.isFinite(v) && v >= range[0] && v <= range[1]) ||
      (key === 'samples' && !Number.isInteger(v))
    )
      out.push(`film.${key} must be a number in ${range[0]}–${range[1]}`)
  }
  return out
}
