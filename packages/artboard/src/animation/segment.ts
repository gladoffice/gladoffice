// SPDX-License-Identifier: Apache-2.0
// Text segmentation for the text effects (docs/spec/motion.md, 1.9 and 9.9): words and
// graphemes through Intl.Segmenter; scripts that shape across letters are never split
// inside a word; punctuation stays with the word before it.

/** a piece of the text: `w` is the word it belongs to, −1 for spaces between words */
interface TextSegment {
  s: string
  w: number
}

/**
 * The text as consecutive segments (joined, they are the text again). `word` and `line`
 * give one segment per word (lines are found by layout, at play time); `grapheme` one per
 * grapheme, except in words of a shaping script, which stay whole.
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML, so it
 * must not reference anything outside its own body.
 */
export function segmentText(text: string, by: string): TextSegment[] {
  const Seg = typeof Intl !== 'undefined' ? (Intl as { Segmenter?: unknown }).Segmenter : null
  type Part = { segment: string; isWordLike?: boolean }
  const split = (t: string, granularity: string): Part[] => {
    if (Seg) {
      const s = new (Seg as new (l: string, o: object) => { segment(t: string): Iterable<Part> })(
        'und',
        { granularity },
      )
      return Array.from(s.segment(t))
    }
    if (granularity === 'grapheme') return Array.from(t).map((c) => ({ segment: c }))
    return (t.match(/\s+|[^\s]+/g) || []).map((p) => ({ segment: p, isWordLike: /\S/.test(p) }))
  }
  // Arabic, Syriac, Thaana, N'Ko, the Indic scripts, Sinhala, Thai, Lao, Tibetan, Myanmar,
  // Khmer, Mongolian, Arabic presentation forms
  const SHAPING =
    /[\u0600-\u08ff\u0900-\u0dff\u0e00-\u0eff\u0f00-\u0fff\u1000-\u109f\u1780-\u18af\ufb50-\ufdff\ufe70-\ufeff]/
  // opening brackets and quotes, currency signs, ¿ and ¡: they lead the word after them
  const OPENING = /^[\p{Ps}\p{Pi}\p{Sc}\u00a1\u00bf]+$/u
  const out: TextSegment[] = []
  let word = -1
  let open = false
  let lead = false
  for (const p of split(text, 'word')) {
    const blank = !/\S/.test(p.segment)
    if (blank) {
      out.push({ s: p.segment, w: -1 })
      open = false
      lead = false
      continue
    }
    const opening = !p.isWordLike && OPENING.test(p.segment)
    // punctuation joins the word before it; a word joins the opening mark before it
    const join = lead || (!p.isWordLike && open && !opening)
    lead = opening
    if (!join) word++
    open = true
    const pieces =
      by === 'grapheme' && !SHAPING.test(p.segment)
        ? split(p.segment, 'grapheme').map((g) => g.segment)
        : [p.segment]
    if (join && by !== 'grapheme') out[out.length - 1]!.s += p.segment
    else for (const s of pieces) out.push({ s, w: word })
  }
  return out
}

let latest: { text: string; by: string; segs: TextSegment[] } | undefined

/** the segments an effect animates (spaces left out); a timeline asks for a text's several times */
export function animatedSegments(text: string, by: string): TextSegment[] {
  if (latest?.text !== text || latest.by !== by)
    latest = { text, by, segs: segmentText(text, by).filter((s) => s.w >= 0) }
  return latest.segs
}

/** the segmenter's source, embedded in exported HTML with the runtime pieces */
export const SEGMENT_SOURCE = segmentText.toString()
