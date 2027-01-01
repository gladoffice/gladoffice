// SPDX-License-Identifier: Apache-2.0
import { SHRINK_STEPS } from '../text/autofit'
import { NO_LINE_END, NO_LINE_START } from '../text/line-breaker'
import {
  CJK_RE,
  HEADING_ROLES,
  keptToBox,
  LAYOUT_WIDE,
  layoutText,
  minimumSize,
  push,
  quote,
  r1,
  seen,
  type Ctx,
  type TextInfo,
} from './critic-base'
import { leftoverIn } from './design-review'
import type { FixOp } from './critic-types'

/** the box at another width, its text staying where its alignment puts it */
function widened(el: TextInfo['el'], width: number): FixOp[] {
  const by = width - el.width
  const dx = el.align === 'center' ? -by / 2 : el.align === 'right' ? -by : 0
  return [{ op: 'resize', id: el.id, width }, ...(dx ? [{ op: 'move', id: el.id, dx }] : [])]
}

export function checkOverflow(c: Ctx, t: TextInfo): void {
  const el = t.el
  const L = c.opts.layouter
  const tol = Math.max(2, 0.25 * Math.min(...t.paras.map((p) => p.lineHeight)))
  if (el.autoHeight === false && t.height > el.height + tol) {
    let need = t.height
    if (el.autofit === 'shrink') {
      const [fontScale, lnSpcReduction] = SHRINK_STEPS[SHRINK_STEPS.length - 1]!
      need = layoutText({ ...el, fontScale, lnSpcReduction }, L).height
    }
    const smaller = Math.max(6, Math.floor(el.fontSize * Math.sqrt(el.height / need)))
    if (need > el.height + tol)
      push(c, {
        check: 'overflow',
        severity: 'error',
        ids: [el.id],
        box: [t.item.box[0], t.item.box[1], el.width, Math.max(el.height, t.height)],
        message: `text needs ${Math.ceil(need)} px but its box is ${Math.round(el.height)} px tall${el.autofit === 'shrink' ? ', even at the smallest shrink step' : ''}`,
        fix: `make the box ${Math.ceil(need)} px tall (or autoHeight), shorten the text, or set fontSize ${smaller}`,
        tries: [
          [{ op: 'resize', id: el.id, height: Math.ceil(need) }],
          [{ op: 'updateElement', id: el.id, set: { fontSize: smaller } }],
        ],
      })
  }
  for (const p of t.paras) {
    if (el.wrap === false) {
      if (p.width > p.room + 1)
        push(c, {
          check: 'overflow',
          severity: 'error',
          ids: [el.id],
          box: [t.item.box[0], t.item.box[1], Math.max(el.width, p.width), el.height],
          message: `a line that does not wrap is ${Math.ceil(p.width)} px wide in a ${Math.round(p.room)} px box`,
          fix: `widen the box to ${Math.ceil(p.width + el.width - p.room)} px or turn wrap on`,
          tries: [
            widened(el, Math.ceil(p.width + el.width - p.room)),
            [{ op: 'updateElement', id: el.id, set: { wrap: true } }],
          ],
        })
      continue
    }
    // the longest words: one wider than the box breaks inside the word
    const words = p.text.split(/\s+/).filter((w) => w.length > 3 && !CJK_RE.test(w))
    const longest = [...new Set(words)].sort((a, b) => b.length - a.length).slice(0, 2)
    const font = p.runs[0]?.font
    if (!font) continue
    for (const word of longest) {
      const wide = L.layout(
        [{ text: word, font, letterSpacing: p.runs[0]!.letterSpacing }],
        LAYOUT_WIDE,
      ).width
      // a box narrower than about two letters: the word stacks a letter or two a line
      if (wide > p.room + 1 && p.room < 2.5 * (wide / [...word].length)) {
        push(c, {
          check: 'overflow',
          severity: 'error',
          ids: [el.id],
          box: t.ink,
          message: `"${word.slice(0, 40)}" wraps a letter or two a line in a ${Math.round(p.room)} px box (it is ${Math.ceil(wide)} px wide)`,
          fix: `widen the box to ${Math.ceil(wide + el.width - p.room)} px, lower the font size or the letter spacing`,
          tries: [widened(el, Math.ceil(wide + el.width - p.room))],
        })
        break
      }
      if (wide > p.room + 1) {
        push(c, {
          check: 'overflow',
          severity: 'warn',
          ids: [el.id],
          box: t.ink,
          message: `"${word.slice(0, 40)}" is ${Math.ceil(wide)} px wide in a ${Math.round(p.room)} px box, so it breaks inside the word`,
          fix: `widen the box to ${Math.ceil(wide + el.width - p.room)} px or lower the font size`,
          tries: [widened(el, Math.ceil(wide + el.width - p.room))],
        })
        break
      }
    }
  }
}

/** tracking past half an em: the letters read one by one, not as words */
const WIDE_SPACING = 0.5

export function checkSpacing(c: Ctx, t: TextInfo): void {
  if (t.spacing <= WIDE_SPACING) return
  push(c, {
    check: 'letter-spacing',
    severity: 'warn',
    ids: [t.el.id],
    box: t.ink,
    message: `letter spacing ${+t.spacing.toFixed(2)} em puts the letters ${Math.round(t.spacing * t.maxSize)} px apart, so they read one by one`,
    fix: 'letterSpacing is a share of the font size: spaced capitals take 0.05 to 0.3',
    tries: [[{ op: 'updateElement', id: t.el.id, set: { letterSpacing: 0.3 } }]],
  })
}

export function checkOffPage(c: Ctx, t: TextInfo): void {
  if (t.item.turned) return
  const shown = seen(t.item, c.opts.estimate ? keptToBox(t, t.ink) : t.ink)
  if (!shown) return
  const [x, y, w, h] = shown
  // a swipe row's later cards are swiped into view
  const side = t.item.swipe ? 0 : Math.max(-x, x + w - c.W)
  const out = Math.max(side, -y, y + h - c.H)
  // back inside, with a small margin
  const m = 0.02 * Math.min(c.W, c.H)
  const inward = (at: number, size: number, page: number) =>
    at < 0 ? m - at : at + size > page ? page - m - (at + size) : 0
  const [dx, dy] = [t.item.swipe ? 0 : inward(x, w, c.W), inward(y, h, c.H)].map(Math.round)
  if (out > 2)
    push(c, {
      check: 'off-page',
      severity: 'error',
      ids: [t.el.id],
      box: t.ink,
      message: `text runs ${Math.ceil(out)} px past the page edge (page ${c.W}×${c.H})`,
      fix: 'move or resize the box inside the page, or shorten the text',
      tries: [[{ op: 'move', id: t.el.id, dx, dy }]],
    })
}

/** visible text that is a note to the maker, not content */
export function checkLeftover(c: Ctx, t: TextInfo): void {
  const m = leftoverIn(t.text)
  if (!m) return
  push(c, {
    check: 'leftover',
    severity: 'error',
    ids: [t.el.id],
    box: t.ink,
    message: `the text "${quote(t.text)}" contains "${m}", a note to the maker, not content`,
    fix: 'replace it with real content; image prompts go to the user in your answer, never on the page',
  })
}

export function checkSmall(c: Ctx, t: TextInfo): void {
  if (t.item.opacity < 0.35 || t.el.role === 'blank') return
  const min = minimumSize(c, t.el.role)
  if (t.minSize >= min - 0.01) return
  push(c, {
    check: 'small-text',
    severity: t.minSize < 0.75 * min ? 'error' : 'warn',
    ids: [t.el.id],
    box: t.ink,
    message: `${r1(t.minSize)} px text is small for ${c.kind === 'deck' ? 'a slide' : c.kind === 'site' ? 'a web page' : c.kind === 'app' ? 'a phone screen' : 'this design'} (at least ${r1(min)} px)`,
    fix: `set fontSize to ${Math.ceil(min)} or more`,
    tries: [[{ op: 'updateElement', id: t.el.id, set: { fontSize: Math.ceil(min) } }]],
  })
}

/** the last line's content: one word, or one CJK character with its punctuation */
function lonely(line: string): boolean {
  const s = line.trim()
  if (!s) return false
  if (CJK_RE.test(s)) {
    const core = [...s].filter(
      (ch) => !NO_LINE_START.has(ch) && !NO_LINE_END.has(ch) && !/\s|\p{P}/u.test(ch),
    )
    return core.length === 1
  }
  return !/\s/.test(s) && s.length <= 14
}

export function checkOrphans(c: Ctx, t: TextInfo, bodySize: number): void {
  if (t.el.wrap === false) return
  const role = HEADING_ROLES.has(t.el.role ?? '')
  // CJK headings draw balanced (bridge.ts): no lone character in any current browser
  if (t.cjk && role) return
  const heading = !t.cjk && (role || t.maxSize >= 1.5 * bodySize)
  for (const p of t.paras) {
    if (p.lines.length < 2 || !lonely(p.lines[p.lines.length - 1]!)) continue
    const latinWords = p.text.trim().split(/\s+/).length
    if (!t.cjk && latinWords < 4) continue
    // the widening that pulls it up, within a fifth of the box
    let widen: number | undefined
    for (const extra of [0.04, 0.08, 0.12, 0.2]) {
      const w = p.room * (1 + extra)
      if (c.opts.layouter.layout(p.runs, w).lines.length < p.lines.length) {
        widen = Math.ceil(p.room * extra)
        break
      }
    }
    const last = p.lines[p.lines.length - 1]!.trim()
    push(c, {
      check: 'orphan',
      severity: heading ? 'warn' : 'info',
      ids: [t.el.id],
      box: [t.ink[0], t.ink[1] + t.ink[3] - p.lineHeight, t.ink[2], p.lineHeight],
      message: `"${last}" stands alone on the last line`,
      fix: widen
        ? `widen the box by ${widen} px, or shorten the text`
        : 'shorten the text, or break the line earlier by hand',
      ...(widen ? { tries: [widened(t.el, t.el.width + widen)] } : {}),
    })
    return
  }
}

export function checkKinsoku(c: Ctx, t: TextInfo): void {
  if (!t.cjk) return
  for (const [pi, p] of t.paras.entries())
    for (const [i, line] of p.lines.entries()) {
      const s = line.trim()
      if (!s) continue
      const first = [...s][0]!
      const last = [...s].at(-1)!
      const startBad = (i > 0 || pi > 0) && NO_LINE_START.has(first) && CJK_RE.test(p.text)
      const endBad = (i < p.lines.length - 1 || pi < t.paras.length - 1) && NO_LINE_END.has(last)
      if (!startBad && !endBad) continue
      push(c, {
        check: 'kinsoku',
        severity: 'warn',
        ids: [t.el.id],
        box: t.ink,
        message: startBad
          ? `line ${i + 1} starts with "${first}"`
          : `line ${i + 1} ends with "${last}"`,
        fix:
          i === 0 && startBad
            ? 'remove the manual line break before the punctuation'
            : 'move the line break (keep punctuation with its character), or adjust the box width',
      })
      return
    }
}
