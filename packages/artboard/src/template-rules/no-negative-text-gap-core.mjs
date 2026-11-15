// SPDX-License-Identifier: Apache-2.0
/**
 * A text never covers the text above it (docs/spec/auto-layout.md, No negative text gaps).
 *
 * In an auto-layout column a text's top margin is its distance from the box of the text above.
 * A negative margin pulls it up into that box; harmless where the box above has room below its
 * ink (a big number's line height, a label tucked under it), but where the two texts' ink
 * meets, the lower one is drawn over the upper one (owner report, 2026-11-02: a hero subtitle
 * under a two-line title).
 *
 * `textPairs(t)` lists every in-flow text that follows another in-flow text in a column, with
 * the path of its `layout.margin.t`. `gapPlan(t, inks)` takes the drawn ink of every text
 * (tools/no-negative-text-gap.mjs measures it in the artboard harness, real fonts, design
 * width) and returns, for each pair whose ink meets, the margin that puts the designer's own
 * gap between the two inks: the median ink gap of the template's other pairs of the same two
 * roles, or else a gap from the type sizes. Pairs whose ink stays apart (or that are drawn
 * one over the other on purpose: a shadow, a backdrop glyph) are left as they are, and
 * recorded with their margin in scripts/text-gaps-measured.json; the validator flags
 * (`text-overlaps-previous`) every pulled-up text that is not in it
 * (`textOverlapFindings(t, measured)`).
 */

const r1 = (n) => Math.round(n * 10) / 10

/** the column's in-flow children (absolute and desktop-hidden children take no room) */
const inFlow = (els) => els.filter((e) => e && !e.layout?.absolute && !e.hidden)

/**
 * every text that follows a text in an auto-layout column: page index, the group's id, the
 * two texts and the path of the lower one's `layout.margin.t` (children walked in place)
 */
export function textPairs(t) {
  const out = []
  ;(t.pages ?? []).forEach((page, pi) => {
    const walk = (els, frame, path) => {
      if (frame?.autoLayout?.direction === 'column' && !frame.autoLayout.wrap) {
        const flow = inFlow(els)
        for (let k = 1; k < flow.length; k++) {
          const prev = flow[k - 1]
          const el = flow[k]
          if (prev.type !== 'text' || el.type !== 'text') continue
          const i = els.indexOf(el)
          out.push({
            page: pi,
            frame: frame.id ?? page.id,
            prev,
            el,
            margin: el.layout?.margin?.t ?? 0,
            path: [...path, i, 'layout', 'margin', 't'],
            elPath: [...path, i],
          })
        }
      }
      els.forEach((e, i) => {
        if (e?.type === 'group') walk(e.children ?? [], e, [...path, i, 'children'])
      })
    }
    walk(page.elements ?? [], page, ['pages', pi, 'elements'])
  })
  return out
}

/** the two texts' roles, the key of the template's own design gaps */
const roleKey = (p) => `${p.prev.role ?? '-'}>${p.el.role ?? '-'}`

/** an ink gap from the type: half the smaller text's size plus 0.15 of the larger's */
export const typeGap = (prev, el) =>
  Math.round(
    0.5 * Math.min(prev.fontSize, el.fontSize) + 0.15 * Math.max(prev.fontSize, el.fontSize),
  )

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

/** below this the two inks touch (sub-pixel rounding of the glyph outlines) */
export const MIN_INK_GAP = 1

/**
 * The ink gap between two texts from their drawn lines (`[top, bottom, left, right]` each):
 * the least distance from a line of the upper text down to a line of the lower one that
 * shares some of its width; null when no line of one is above or below a line of the other
 * (side by side, they cannot cover each other)
 */
export function inkGap(upper, lower) {
  let gap = null
  for (const a of upper ?? [])
    for (const b of lower ?? []) {
      if (Math.min(a[3], b[3]) - Math.max(a[2], b[2]) <= 0) continue
      const g = b[0] - a[1]
      if (gap === null || g < gap) gap = g
    }
  return gap
}

const shown = (s) => Array.from(String(s ?? '').replace(/\s+/g, ''))

/**
 * a pair drawn on purpose one over the other, given how deep their ink overlaps: a text and its
 * shadow (the same words), or a backdrop glyph (a few characters at three times the size or
 * more, or faded) with a text set well into it (at least 0.4 of the glyph's height)
 */
export function onPurpose(prev, el, overlap, inkHeight) {
  if (shown(prev.text).join('') === shown(el.text).join('')) return 'shadow'
  const glyph = (g, other) =>
    (shown(g.text).length <= 4 && g.fontSize >= 3 * other.fontSize) || (g.opacity ?? 1) < 0.5
  if (glyph(prev, el) && overlap >= 0.4 * inkHeight(prev)) return 'backdrop'
  if (glyph(el, prev) && overlap >= 0.4 * inkHeight(el)) return 'backdrop'
  return null
}

/**
 * The fixes for one template. `inks` maps a text's id to its drawn lines (page px, design
 * width) per page: `inks[pageIndex][id]`. Returns `{ fixes, kept }`: a fix is
 * `{ pair, inkGap, target, from, to, source }` (the ink gap now, the ink gap wanted, the
 * margin before and after, where the wanted gap came from); `kept` lists the pairs with a
 * negative margin left as they are, with the reason (`apart`, `side-by-side`, `shadow`,
 * `backdrop`).
 */
export function gapPlan(t, inks) {
  const pairs = textPairs(t)
  const gapOf = (p) => inkGap(inks[p.page]?.[p.prev.id], inks[p.page]?.[p.el.id])
  // the designer's own gaps: the template's pairs that no negative margin pulls together
  const designed = new Map()
  for (const p of pairs) {
    const g = gapOf(p)
    if (g === null || p.margin < 0 || g < MIN_INK_GAP) continue
    const k = roleKey(p)
    if (!designed.has(k)) designed.set(k, [])
    designed.get(k).push(g)
  }
  const fixes = []
  const kept = []
  for (const p of pairs) {
    if (p.margin >= 0) continue
    const drawn = inks[p.page] ?? {}
    if (!drawn[p.prev.id]?.length || !drawn[p.el.id]?.length) continue
    const g = gapOf(p)
    const inkHeight = (e) => Math.max(...drawn[e.id].map((l) => l[1] - l[0]))
    const why =
      g === null
        ? 'side-by-side'
        : g >= MIN_INK_GAP
          ? 'apart'
          : onPurpose(p.prev, p.el, -g, inkHeight)
    if (why) {
      kept.push({ pair: p, inkGap: g === null ? null : r1(g), why })
      continue
    }
    // the template's own gap between these two roles, kept within reach of the type sizes
    const own = designed.get(roleKey(p)) ?? []
    const fallback = typeGap(p.prev, p.el)
    const target = own.length
      ? Math.min(2 * fallback, Math.max(fallback / 2, median(own)))
      : fallback
    fixes.push({
      pair: p,
      inkGap: r1(g),
      target: r1(target),
      from: p.margin,
      to: r1(p.margin + target - /** @type {number} */ (g)),
      source: own.length ? `same roles ×${own.length}` : 'type sizes',
    })
  }
  return { fixes, kept }
}

/**
 * The edits a fix needs, as [path, value]: the desktop margin, and a breakpoint's own top
 * margin where it carried the old desktop value (the converter copies it, capped)
 */
export function fixEdits(fix) {
  const { pair, from, to } = fix
  const out = [[pair.path, to]]
  for (const bp of ['tablet', 'phone']) {
    const t = pair.el.responsive?.[bp]?.layout?.margin?.t
    if (t !== undefined && t < 0 && t >= from - 0.05)
      out.push([
        [...pair.elPath, 'responsive', bp, 'layout', 'margin', 't'],
        Math.min(to, bp === 'phone' ? 40 : 64),
      ])
  }
  return out
}

/** a pulled-up pair's key in the record of measured pairs: page id, the two ids, the margin */
export const pairKey = (t, p) => `${t.pages[p.page].id}/${p.prev.id}>${p.el.id}@${p.margin}`

/**
 * The validator's check (no browser): every text pulled up into the text above it (a
 * negative top margin) that tools/no-negative-text-gap.mjs has not measured apart, with that
 * margin (`measured`: the template's keys in scripts/text-gaps-measured.json)
 */
export function textOverlapFindings(t, measured = new Set()) {
  return textPairs(t)
    .filter((p) => p.margin < 0 && !measured.has(pairKey(t, p)))
    .map((p) => ({ page: p.page, id: p.el.id, prev: p.prev.id, margin: p.margin }))
}
