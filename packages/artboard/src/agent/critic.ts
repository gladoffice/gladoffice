// SPDX-License-Identifier: Apache-2.0
/**
 * The design critic behind `design_check` (docs/spec/agent-editors.md, Design critic):
 * layout and typography findings with page coordinates, element ids and a fix. Pure: the
 * caller gives the text layouter (Pretext in the app, the estimate in the CLI) and, where
 * it can draw, the luminance of the ground behind a text. The idea follows pxl's `lint`
 * (github.com/uilianks/pxl, MIT).
 */
import type { ArtboardDocument, DocKind, TextElement } from '../types'
import { designScaleOf, pageHeight } from '../utils/pages'
import {
  area,
  flatten,
  intersect,
  textInfo,
  type Ctx,
  type Item,
  type TextInfo,
} from './critic-base'
import { estimateLayouter } from './critic-layouter'
import { checkContrast, checkFormContrast } from './critic-contrast'
import { checkStyle } from './critic-style'
import { checkKickers, checkTextTics, kickerHabit } from './critic-tics'
import { checkCovered, checkCrossing, checkOverlaps } from './critic-overlap'
import {
  checkAlignment,
  checkEmpty,
  checkEmptySections,
  checkFontsAndColors,
  checkGaps,
  checkHollow,
  checkDeadEnds,
  checkPictures,
  checkResponsive,
  checkUnlinked,
  linkedPages,
} from './critic-page'
import {
  checkKinsoku,
  checkLeftover,
  checkOffPage,
  checkOrphans,
  checkOverflow,
  checkSmall,
  checkSpacing,
} from './critic-text'
import type {
  Box,
  CriticCheck,
  CriticIssue,
  CriticOptions,
  Draft,
  Severity,
  TextLayouter,
} from './critic-types'

export type {
  Severity,
  CriticCheck,
  Box,
  CriticIssue,
  TextLayouter,
  GroundSample,
  CriticOptions,
} from './critic-types'
export { CRITIC_CHECKS } from './critic-types'
export { advanceLayouter, estimateLayouter } from './critic-layouter'
export { DESIGN_CHECK_INPUT, CRITIC_GUIDE } from './critic-guide'

// ───────────────────────────── pictures
export { headerSize, pictureHeaderSize } from '../utils/picture-header-size'

/**
 * The critic's findings for the listed pages (default every page), numbered in severity
 * order (docs/spec/agent-editors.md, Design critic).
 */
export function critiqueDesign(doc: ArtboardDocument, opts: CriticOptions): CriticIssue[] {
  const kind: DocKind = doc.kind ?? 'design'
  const out: Draft[] = []
  const indexes = opts.pages ?? doc.pages.map((_, i) => i)
  // real-model evaluation, 2026-11-13: new site pages linked from nowhere
  const linked = kind === 'site' || kind === 'app' ? linkedPages(doc) : undefined
  const habit = kickerHabit(doc)
  for (const index of indexes) {
    const page = doc.pages[index]
    if (!page) continue
    const items = flatten(page)
    const textOf = new Map<Item, TextInfo>()
    for (const it of items)
      if (it.el.type === 'text') {
        const t = textInfo(it, opts.layouter)
        if (t) textOf.set(it, t)
      }
    const c: Ctx = {
      doc,
      kind,
      page,
      index,
      W: doc.width,
      H: pageHeight(doc, page),
      items,
      texts: [...textOf.values()],
      s: designScaleOf(doc),
      opts,
      out,
    }
    const sizes = c.texts.map((t) => t.minSize).sort((a, b) => a - b)
    const body = sizes[Math.floor(sizes.length / 2)] ?? 16
    const hidden = new Set<TextInfo>()
    for (const t of c.texts) {
      checkOverflow(c, t)
      checkSpacing(c, t)
      checkOffPage(c, t)
      const covered = checkCovered(c, t)
      if (covered === 'hidden') {
        hidden.add(t)
        continue
      }
      if (!covered) checkCrossing(c, t)
      checkLeftover(c, t)
      checkTextTics(c, t)
      checkContrast(c, t)
      checkSmall(c, t)
      checkOrphans(c, t, body)
      checkKinsoku(c, t)
    }
    for (const it of items) if (it.el.type === 'form') checkFormContrast(c, it)
    checkOverlaps(c, hidden)
    checkAlignment(c, textOf)
    checkGaps(c)
    checkEmpty(c, textOf)
    checkHollow(c, textOf)
    checkEmptySections(c)
    checkFontsAndColors(c)
    checkPictures(c)
    if (linked) checkUnlinked(c, linked)
    checkResponsive(c)
    checkDeadEnds(c)
    if (habit) checkKickers(c, habit)
    if (opts.style) checkStyle(c, opts.style)
  }
  const rank: Record<Severity, number> = { error: 0, warn: 1, info: 2 }
  return merged(out)
    .sort(
      (a, b) =>
        rank[a.severity] - rank[b.severity] ||
        a.page - b.page ||
        a.box[1] - b.box[1] ||
        a.box[0] - b.box[0],
    )
    .map((d, i) => ({ n: i + 1, ...d }))
}

/** checks whose findings repeat on many texts of one style */
const MERGED = new Set<CriticCheck>(['contrast', 'small-text', 'tic'])

/**
 * The same finding on several texts of a page (a colour on a ground, a size) is one
 * finding naming them all, boxed at the first.
 */
function merged(drafts: Draft[]): Draft[] {
  const out: Draft[] = []
  const groups = new Map<string, Draft>()
  for (const d of drafts) {
    if (!MERGED.has(d.check)) {
      out.push(d)
      continue
    }
    const key = `${d.page}|${d.check}|${d.severity}|${d.message}`
    const first = groups.get(key)
    if (!first) {
      groups.set(key, { ...d, ids: [...d.ids] })
      out.push(groups.get(key)!)
    } else {
      first.ids.push(...d.ids.filter((id) => !first.ids.includes(id)))
      // one fix for all of them
      first.tries = first.tries?.map((ops, i) => [...ops, ...(d.tries?.[i] ?? [])])
    }
  }
  for (const d of groups.values())
    if (d.ids.length > 1)
      d.message = `${d.message}; ${d.ids.length} texts: ${d.ids.slice(0, 8).join(', ')}${d.ids.length > 8 ? ', …' : ''}`
  return out
}

/** Pages with text over a picture: their ground is measured in pixels where the caller can draw. */
export function picturePages(doc: ArtboardDocument, pages: number[]): number[] {
  return pages.filter((i) => {
    const page = doc.pages[i]
    if (!page) return false
    if (page.backgroundImage?.src) return true
    const items = flatten(page)
    const pictures = items.filter(
      (it) =>
        (it.el.type === 'image' && it.el.src && !it.el.generated) ||
        (it.el.type === 'shape' && it.el.fillImage?.src),
    )
    return items.some(
      (t) =>
        t.el.type === 'text' &&
        pictures.some((p) => p.order < t.order && area(intersect(p.box, t.box)) > 0),
    )
  })
}

/**
 * A text's lines as bars in page px (left, top, width, height), for a schematic of the page
 * where it cannot be drawn (the CLI overlay).
 */
export function textBars(
  el: TextElement,
  at: { x: number; y: number },
  layouter: TextLayouter,
): { box: Box; color: string }[] {
  const t = textInfo(
    {
      el,
      box: [at.x, at.y, el.width, el.height],
      parent: '',
      auto: false,
      order: 0,
      opacity: 1,
      chrome: false,
      turned: false,
      frame: '',
      angle: 0,
      swipe: false,
      clips: [],
    },
    layouter,
  )
  if (!t) return []
  const bars: { box: Box; color: string }[] = []
  let y = t.ink[1]
  for (const p of t.paras) {
    for (const [i, line] of p.lines.entries()) {
      const share =
        i < p.lines.length - 1
          ? 1
          : Math.min(1, line.trim().length / Math.max(1, (p.lines[0] ?? line).trim().length))
      const w = Math.max(4, (p.lines.length > 1 ? p.room : p.width) * share)
      const x =
        el.align === 'center'
          ? t.ink[0] + (t.ink[2] - w) / 2
          : el.align === 'right'
            ? t.ink[0] + t.ink[2] - w
            : t.ink[0]
      if (line.trim())
        bars.push({ box: [x, y + p.lineHeight * 0.25, w, p.lineHeight * 0.5], color: el.color })
      y += p.lineHeight
    }
  }
  return bars
}

/** The texts `next` hides under an element drawn above them that `before` did not, page by page. */
export function hiddenTexts(next: ArtboardDocument, before: ArtboardDocument) {
  const old = new Map(before.pages.map((page) => [page.id, page]))
  const pages = next.pages.flatMap((page, i) => (old.get(page.id) === page ? [] : [i]))
  if (!pages.length) return []
  const covered = (doc: ArtboardDocument, at: number[]) =>
    critiqueDesign(doc, { layouter: estimateLayouter, pages: at }).filter(
      (issue) => issue.check === 'overlap' && issue.message.includes('is hidden under'),
    )
  const was = new Set(
    covered(
      before,
      pages.flatMap((i) => {
        const j = before.pages.findIndex((page) => page.id === next.pages[i]!.id)
        return j >= 0 ? [j] : []
      }),
    ).map((issue) => issue.ids[0]),
  )
  return covered(next, pages)
    .filter((issue) => !was.has(issue.ids[0]))
    .map((issue) => ({ page: issue.page, id: issue.ids[0], under: issue.ids[1] }))
}
