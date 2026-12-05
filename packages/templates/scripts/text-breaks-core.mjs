// SPDX-License-Identifier: MIT
/**
 * Texts that break where they should not, as a rendered page shows them (report only):
 *   breaks-number  a line break inside a number ("1,284,00" / "0")
 *   breaks-word    a line break inside a word (letters of a script that spaces its words)
 *   overflows-box  the lines are taller than a box that cannot grow, or, for a text that
 *                  does not wrap, wider than its box
 *   grows-box      the lines are taller than the stored box of a text whose box grows with
 *                  its text (the editor grows it, so it shows no fault unless it meets
 *                  something: that is an overlaps-text finding)
 *   overlaps-text  the ink of a line meets the ink of another text's line
 * tools/text-breaks.mjs renders the pages and collects the raw facts in the page; this
 * module decides what is a problem, so it is pure and unit-testable.
 */

/**
 * scripts whose lines may break between any two characters (no spaces between words), and
 * the CJK punctuation and fullwidth forms written with them
 */
const BREAKS_ANYWHERE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\u3000-\u303f\uff00-\uffef]/u
/** after these a line may break, so a break there is no fault */
const BREAK_AFTER = /[-‐‑–—/­]/

/**
 * What a line break between two neighbouring characters of one unspaced run breaks:
 * `'number'` when a digit is on either side, `'word'` when both are letters of a script that
 * spaces its words, undefined when the break is allowed (after a hyphen or a slash, between
 * characters of a script written without spaces) or breaks nothing.
 */
export function breakKind(before, after) {
  if (BREAK_AFTER.test(before)) return undefined
  if (BREAKS_ANYWHERE.test(before) || BREAKS_ANYWHERE.test(after)) return undefined
  if (/\p{Nd}/u.test(before) || /\p{Nd}/u.test(after)) return 'number'
  if (/\p{L}/u.test(before) && /\p{L}/u.test(after)) return 'word'
  return undefined
}

/** a text of a box that grows with its text may stay this much taller than the box, fraction */
const AUTO_SLACK = 0.12

/**
 * What a text's rendered lines break (one record of `collect` in tools/text-breaks.mjs):
 * `breaks` = `[{ before, after, token }]` (the characters either side of each line break
 * that has no space between them, and the unspaced run round it), `contentH` and `boxH` the
 * heights of the lines and the box, `scrollW` and `clientW` the widths, `auto` whether the box
 * grows with its text, `wraps` whether the text wraps at all.
 */
export function boxProblems(r) {
  const out = []
  const seen = new Set()
  for (const b of r.breaks ?? []) {
    const kind = breakKind(b.before, b.after)
    if (!kind || seen.has(b.token)) continue
    seen.add(b.token)
    out.push({
      kind: `breaks-${kind}`,
      detail: `"${b.token}" breaks between "${b.before}" and "${b.after}"`,
    })
  }
  const slack = r.auto ? Math.max(2, r.boxH * AUTO_SLACK) : 2
  if (r.contentH > r.boxH + slack)
    out.push({
      kind: r.auto ? 'grows-box' : 'overflows-box',
      detail: `lines ${Math.round(r.contentH)} px in a box of ${Math.round(r.boxH)} px`,
    })
  else if (r.wraps === false && r.scrollW > r.clientW + 2)
    out.push({
      kind: 'overflows-box',
      detail: `line ${Math.round(r.scrollW)} px wide in a box of ${Math.round(r.clientW)} px`,
    })
  return out
}

/** the ink of two lines overlaps by at least this many px across and this fraction of the shorter line */
const OVERLAP_PX = 3
const OVERLAP_FRACTION = 0.3
/** a text this faint (opacity chain) is a backdrop, not a text that collides */
const FAINT = 0.4
/** a text turned more than this many degrees has no useful upright ink box */
const TURNED = 5

/**
 * The texts whose ink meets another text's: `texts` = `[{ id, text, opacity, turn, lines }]`
 * with `lines` the ink boxes `[top, bottom, left, right]` of each line. Copies of one text
 * (a shadow, an echo), faint texts and turned ones are left out. Each pair is listed once, on
 * both texts.
 */
export function overlapProblems(texts) {
  const live = texts.filter((t) => t.opacity >= FAINT && Math.abs(t.turn ?? 0) <= TURNED)
  const same = (a, b) => a.text.trim().toLowerCase() === b.text.trim().toLowerCase()
  const out = []
  for (let i = 0; i < live.length; i++)
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i]
      const b = live[j]
      if (same(a, b)) continue
      const hit = a.lines.some((la) =>
        b.lines.some((lb) => {
          const across = Math.min(la[3], lb[3]) - Math.max(la[2], lb[2])
          const down = Math.min(la[1], lb[1]) - Math.max(la[0], lb[0])
          const shorter = Math.min(la[1] - la[0], lb[1] - lb[0])
          return across >= OVERLAP_PX && shorter > 0 && down >= OVERLAP_FRACTION * shorter
        }),
      )
      if (!hit) continue
      out.push({
        id: a.id,
        kind: 'overlaps-text',
        with: b.id,
        detail: `meets "${b.text.slice(0, 40)}" (${b.id})`,
      })
      out.push({
        id: b.id,
        kind: 'overlaps-text',
        with: a.id,
        detail: `meets "${a.text.slice(0, 40)}" (${a.id})`,
      })
    }
  return out
}
