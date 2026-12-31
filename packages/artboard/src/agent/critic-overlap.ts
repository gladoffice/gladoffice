// SPDX-License-Identifier: Apache-2.0
import { sameJson } from '../export/glad-defaults'
import { maySeeThrough } from '../utils/picture-header-size'
import { clipPoly, polyArea, polyBox, polyHas, polyHolds, sampled, type Pt } from '../utils/polygon'
import {
  area,
  fillColor,
  intersect,
  keptToBox,
  parse,
  push,
  quote,
  rotated,
  seen,
  type Ctx,
  type Item,
  type Para,
  type TextInfo,
} from './critic-base'
import {
  ELLIPSES,
  ellipseVsBox,
  holdsText,
  inside,
  linePaths,
  outlinePaths,
  paintedCore,
  RECT_SHAPES,
  STROKE_SEEN,
  tilt,
  turnedPoly,
} from './critic-shapes'
import type { Box, FixOp } from './critic-types'

/** where a text's glyphs are: its lines without the leading above the first and below the last */
function glyphBox(t: TextInfo): Box {
  const first = t.paras[0]
  const last = t.paras.at(-1)
  const size = t.maxSize
  const lead = (p: Para | undefined) => (p ? Math.max(0, (p.lineHeight - size) / 2) : 0)
  const top = lead(first) + 0.12 * size
  const bottom = lead(last) + 0.08 * size
  return [t.ink[0], t.ink[1] + top, t.ink[2], Math.max(1, t.ink[3] - top - bottom)]
}

/** an opaque element painted over most of a text hides it, over part of its lines cuts it */
export function checkCovered(c: Ctx, t: TextInfo): 'hidden' | 'partly' | undefined {
  const glyphs = glyphBox(t)
  let unsure: Parameters<typeof push>[1] | undefined
  for (const it of c.items) {
    if (it.order <= t.item.order || it.opacity < 0.9) continue
    const el = it.el
    const opaque =
      el.type === 'image'
        ? !!el.src && !el.generated && el.role !== 'icon' && el.role !== 'logo'
        : el.type === 'shape' && (!!el.fillImage?.src || (fillColor(el.fill)?.a ?? 0) >= 0.9)
    if (!opaque) continue
    // a turned shape covers what its turned outline covers
    const deg = el.type === 'shape' ? tilt(it, t.item.angle) : 0
    const part = deg ? clipPoly(turnedPoly(it, deg, true), glyphs) : []
    // only where both are visible: what a clip cuts away covers nothing
    const cut = seen(
      t.item,
      seen(
        it,
        deg ? (part.length > 2 ? polyBox(part) : undefined) : intersect(paintedCore(it), glyphs),
      ),
    )
    if (!cut || cut[2] <= 0 || cut[3] <= 0) continue
    const uncover = coverFix(c, t.item, it)
    const seeThrough = maySeeThrough(pictureOf(el))
    if ((deg ? Math.min(polyArea(part), area(cut)) : area(cut)) >= 0.5 * area(glyphs)) {
      if (seeThrough) {
        unsure ??= {
          check: 'overlap',
          severity: 'warn',
          ids: [t.el.id, el.id],
          box: glyphs,
          message: `text "${t.text.slice(0, 24)}" may be hidden under ${el.type} ${el.id}, drawn above it: the picture can have see-through parts`,
          fix: `look at the page; where the picture covers the text, ${uncover.fix}`,
        }
        continue
      }
      push(c, {
        check: 'overlap',
        severity: 'error',
        ids: [t.el.id, el.id],
        box: glyphs,
        message: `text "${t.text.slice(0, 24)}" is hidden under ${el.type} ${el.id}, drawn above it`,
        ...uncover,
      })
      return 'hidden'
    }
    // part of its lines: a shape (a card, a panel) across a quarter of the text and into its
    // glyphs by a twentieth of the size (a card over a title's last line, live check
    // 2026-11-07; a sliver of the area of a long text, so the share of the whole never caught
    // it). A picture may be a cut-out over a title's edge by design, so only shapes count.
    if (
      el.type !== 'shape' ||
      seeThrough ||
      cut[2] < 0.25 * glyphs[2] ||
      cut[3] < Math.max(2, 0.05 * t.maxSize)
    )
      continue
    push(c, {
      check: 'overlap',
      severity: 'error',
      ids: [t.el.id, el.id],
      box: cut,
      message: `text "${t.text.slice(0, 24)}" is partly hidden under ${el.type} ${el.id}, drawn above it (${Math.round(cut[2])}×${Math.round(cut[3])} px of its lines)`,
      ...uncover,
    })
    return 'partly'
  }
  if (unsure) push(c, unsure)
  return undefined
}

/** the picture an element is filled with */
const pictureOf = (el: Item['el']) =>
  el.type === 'image' ? el.src : el.type === 'shape' ? (el.fillImage?.src ?? '') : ''

/** a finding's fix in words, and as the ops to try */
type Fix = { fix: string; tries?: FixOp[][] }

/**
 * How to bring a text above what covers it. reorderElement orders siblings, so it names
 * the text's and the cover's ancestors that share a parent; two in one auto layout's flow
 * keep their order (it is their layout), so one of them has to move.
 */
function coverFix(c: Ctx, text: Item, cover: Item): Fix {
  const byId = new Map(c.items.map((it) => [it.el.id, it]))
  const chain = (it: Item) => {
    const out = [it]
    for (let p = byId.get(it.parent); p; p = byId.get(p.parent)) out.push(p)
    return out
  }
  const covers = chain(cover)
  for (const a of chain(text)) {
    const b = covers.find((x) => x.parent === a.parent)
    if (!b) continue
    const flow = (x: Item) => x.auto && !x.el.layout?.absolute && x.el.layout?.pin !== 'stay'
    if (flow(a) && flow(b)) break
    const what = a === text ? 'the text' : a.el.id
    return {
      fix: `move ${what} above ${b.el.id} (reorderElement), or move one of them`,
      tries: [[{ op: 'reorderElement', ids: [a.el.id], dir: 'front' }]],
    }
  }
  return { fix: `move ${text.el.id} or ${cover.el.id} so they no longer overlap` }
}

/**
 * Where each line's glyphs are: its own width (the layouter's, else the text's ink width)
 * placed by the alignment, without the leading above and below it (blank lines left out).
 * A short last line has a short box, so what is beside it is clear of the text.
 */
function lineGlyphs(t: TextInfo): Box[] {
  const size = t.maxSize
  const [x0, , inkW] = t.ink
  const align = t.el.align
  const list = !!t.el.listStyle && t.el.listStyle !== 'none'
  const out: Box[] = []
  let y = t.ink[1]
  for (const p of t.paras) {
    y += p.before
    const lead = Math.max(0, (p.lineHeight - size) / 2)
    for (const [i, line] of p.lines.entries()) {
      const own = p.widths?.[i]
      const last = i === p.lines.length - 1
      const w =
        own === undefined || (align === 'justify' && !last) ? inkW : Math.min(inkW, own + p.indent)
      const x =
        list || align === 'left' || align === 'justify' || !align
          ? x0
          : align === 'center'
            ? x0 + (inkW - w) / 2
            : x0 + inkW - w
      if (line.trim())
        out.push([
          x,
          y + lead + 0.12 * size,
          Math.max(1, w),
          Math.max(1, p.lineHeight - 2 * lead - 0.2 * size),
        ])
      y += p.lineHeight
    }
    y += p.after
  }
  return out
}

/**
 * A line, rule, connector, outline, dot or decorative shape whose drawn area crosses or
 * touches a text's glyphs, over or behind it (docs/spec/agent-editors.md, Design critic,
 * crossing). A filled shape behind the text counts only where the text runs off its edge: one
 * that holds or labels it (a pill, a bubble, a card) and what lies below it are by design, as
 * are a highlight inside it, an underline as wide as it and a page-sized ground.
 */
export function checkCrossing(c: Ctx, t: TextInfo): void {
  if (t.item.turned || t.item.opacity < 0.5) return
  const glyphs = c.opts.estimate ? keptToBox(t, glyphBox(t)) : glyphBox(t)
  // each line's own glyphs: a crossing has to touch one of them, not just the lines' box
  const own = lineGlyphs(t).map((b) => (c.opts.estimate ? keptToBox(t, b) : b))
  const lines = own.length ? own : [glyphs]
  // the topmost opaque fill behind the text that holds it hides what is drawn below it there
  let ground = -1
  for (const it of c.items) {
    if (it.order >= t.item.order || it.opacity < 0.9 || it.chrome || it.turned) continue
    const el = it.el
    const opaque =
      el.type === 'shape'
        ? !!el.fillImage?.src || (fillColor(el.fill)?.a ?? 0) >= 0.9
        : el.type === 'image' && !!el.src
    if (opaque && holdsText(it, glyphs, t) && !maySeeThrough(pictureOf(el)))
      ground = Math.max(ground, it.order)
  }
  for (const it of c.items) {
    const el = it.el
    if (
      (el.type !== 'shape' && el.type !== 'line') ||
      it === t.item ||
      it.chrome ||
      it.order < ground
    )
      continue
    // drawn turned by a group: its geometry is not measured here
    if (it.turned && !rotated(el)) continue
    if (el.deco === 'ground' || el.deco === 'texture' || (el.type === 'shape' && el.ink)) continue
    // a point of its stroke counts where its clips and the text's leave both visible
    const shownAt = (p: Pt) =>
      it.clips.every((k) => polyHas(k, p)) && t.item.clips.every((k) => polyHas(k, p))
    const stroke = el.strokeWidth ? parse(el.stroke) : undefined
    const strokeSeen = (stroke?.a ?? 0) * it.opacity >= STROKE_SEEN
    let hits: Pt[]
    let what: string
    if (el.type === 'line') {
      if (!strokeSeen) continue
      const half = Math.max(1, el.strokeWidth / 2)
      const near = (b: Box) => (p: Pt) =>
        p[0] >= b[0] - half &&
        p[0] <= b[0] + b[2] + half &&
        p[1] >= b[1] - half &&
        p[1] <= b[1] + b[3] + half
      const paths = linePaths(it)
      hits = paths
        .flatMap((p) => sampled(p))
        .filter((p) => lines.some((l) => near(l)(p)) && shownAt(p))
      if (!hits.length) continue
      // an underline: a level rule as wide as the text, in the lower part of its glyphs
      const [a, b] = [paths[0]![0]!, paths[0]!.at(-1)!]
      const level = Math.abs(a[1] - b[1]) < 1 && !el.connector
      if (level && Math.abs(b[0] - a[0]) >= 0.9 * glyphs[2] && a[1] >= glyphs[1] + 0.7 * glyphs[3])
        continue
      what = `${el.strokeStyle !== 'solid' ? `${el.strokeStyle} ` : ''}line ${el.id}`
    } else {
      const fill = fillColor(el.fill)
      // a gradient fading out (a glow, a soft blob) draws no edge
      const soft =
        typeof el.fill === 'object' &&
        el.fill.stops.some((st) => (parse(st.color)?.a ?? 0) * it.opacity < 0.15)
      const filled = !soft && Math.max(fill?.a ?? 0, el.fillImage?.src ? 1 : 0) * it.opacity >= 0.15
      if (!filled && !strokeSeen) continue
      if (filled) {
        // a page-sized ground
        if (area(it.box) >= 0.5 * c.W * c.H) continue
        // behind the text: its pill, button, bubble or card, which holds it or labels it
        if (it.order < t.item.order && holdsText(it, glyphs, t)) continue
        const deg = tilt(it, t.item.angle)
        const ellipse = ELLIPSES.test(el.shapeId) && !el.path
        let region: Box
        let touch: boolean
        let holds: boolean
        let cut: Box
        if (deg) {
          // turned: the area it draws, turned with it
          const poly = turnedPoly(it, deg, !ellipse && !RECT_SHAPES.test(el.shapeId))
          const part = clipPoly(poly, glyphs)
          region = polyBox(poly)
          touch =
            part.length > 2 &&
            polyArea(part) > 0.5 &&
            lines.some((l) => polyArea(clipPoly(poly, l)) > 0.5)
          holds = polyHolds(poly, glyphs)
          cut = touch ? polyBox(part) : [0, 0, 0, 0]
        } else {
          region = ellipse || (RECT_SHAPES.test(el.shapeId) && !el.path) ? it.box : paintedCore(it)
          ;[touch, holds] = ellipse
            ? ellipseVsBox(region, glyphs)
            : [
                intersect(region, glyphs)[2] > 0 && intersect(region, glyphs)[3] > 0,
                inside(glyphs, region),
              ]
          cut = intersect(region, glyphs)
          touch &&= lines.some((l) =>
            ellipse
              ? ellipseVsBox(region, l)[0]
              : intersect(region, l)[2] > 0 && intersect(region, l)[3] > 0,
          )
        }
        // its background, box or scrim; a highlight inside the text, behind it
        if (!touch || holds || (inside(region, glyphs) && it.order < t.item.order)) continue
        const shown = seen(t.item, seen(it, cut))
        if (!shown) continue
        cut = shown
        hits = [
          [cut[0], cut[1]],
          [cut[0] + Math.max(0, cut[2]), cut[1] + Math.max(0, cut[3])],
        ]
        what = `shape ${el.id}`
      } else {
        const paths = outlinePaths(it)
        if (!paths) continue
        const half = Math.max(1, el.strokeWidth / 2)
        hits = paths
          .flatMap((p) => sampled(p))
          .filter(
            (p) =>
              lines.some(
                (l) =>
                  p[0] >= l[0] - half &&
                  p[0] <= l[0] + l[2] + half &&
                  p[1] >= l[1] - half &&
                  p[1] <= l[1] + l[3] + half,
              ) && shownAt(p),
          )
        if (!hits.length) continue
        what = `outline of shape ${el.id}`
      }
    }
    const xs = hits.map((p) => p[0])
    const ys = hits.map((p) => p[1])
    const box: Box = [
      Math.min(...xs),
      Math.min(...ys),
      Math.max(1, Math.max(...xs) - Math.min(...xs)),
      Math.max(1, Math.max(...ys) - Math.min(...ys)),
    ]
    push(c, {
      check: 'crossing',
      severity: 'error',
      ids: [t.el.id, el.id],
      box,
      message: `the ${what} ${it.order > t.item.order ? 'crosses' : 'runs behind'} the text "${quote(t.text)}"`,
      fix: `move or shorten ${el.id} so it clears the text (end a line before the label, put a dot beside it), or move the text`,
    })
  }
}

export function checkOverlaps(c: Ctx, hidden: Set<TextInfo>): void {
  // a hidden text is reported once, as hidden
  // each by its glyphs its clips leave visible; one clipped away entirely overlaps nothing
  const shown = new Map(c.texts.map((t) => [t, seen(t.item, glyphBox(t))]))
  const ts = c.texts.filter(
    (t) =>
      !hidden.has(t) && !t.item.turned && t.item.opacity >= 0.5 && area(t.ink) > 0 && shown.get(t),
  )
  const glyphs = new Map(ts.map((t) => [t, shown.get(t)!]))
  for (let i = 0; i < ts.length; i++)
    for (let j = i + 1; j < ts.length; j++) {
      const a = ts[i]!
      const b = ts[j]!
      const cut = intersect(glyphs.get(a)!, glyphs.get(b)!)
      const size = Math.min(a.maxSize, b.maxSize)
      // side by side over a word's width and closer than a tenth of the size: the lines run into each other
      // their boxes overlap too: a stack laid out edge to edge is by design (and measured apart)
      const boxes = intersect(a.item.box, b.item.box)
      if (cut[2] > 2 * size && cut[3] <= 2 && cut[3] > -0.1 * size && boxes[3] > 1) {
        push(c, {
          check: 'overlap',
          severity: 'warn',
          ids: [a.el.id, b.el.id],
          box: [cut[0], Math.min(cut[1], cut[1] + cut[3]), cut[2], Math.max(2, Math.abs(cut[3]))],
          message: `text "${a.text.slice(0, 24)}" and "${b.text.slice(0, 24)}" touch: ${cut[3] >= 0 ? 'no' : Math.round(-cut[3])} px between their lines`,
          ...clearMove(a, b, glyphs, size, 'or put them in one text box'),
        })
        continue
      }
      if (cut[2] <= 2 || cut[3] <= 2) continue
      // a text inside another's box (a label on a big number) still collides
      const share = area(cut) / Math.min(area(glyphs.get(a)!), area(glyphs.get(b)!))
      if (share < 0.04) continue
      // the same text twice (a section added again): the copy drawn above goes
      if (share >= 0.5 && a.text.trim() === b.text.trim()) {
        const copy = a.item.order > b.item.order ? a : b
        push(c, {
          check: 'overlap',
          severity: 'error',
          ids: [a.el.id, b.el.id],
          box: cut,
          message: `the same text twice: "${a.text.slice(0, 24)}" (${a.el.id} and ${b.el.id}) on top of each other`,
          fix: `removeElement {"id":"${copy.el.id}"}, the copy drawn above`,
          // one that differs (a link, an animation) is for a person to choose
          ...(twins(a.el, b.el) ? { tries: [[{ op: 'removeElement', id: copy.el.id }]] } : {}),
        })
        continue
      }
      push(c, {
        check: 'overlap',
        severity: share >= 0.2 ? 'error' : 'warn',
        ids: [a.el.id, b.el.id],
        box: cut,
        message: `text "${a.text.slice(0, 24)}" and "${b.text.slice(0, 24)}" overlap by ${Math.round(cut[2])}×${Math.round(cut[3])} px`,
        ...clearMove(a, b, glyphs, size, 'or shorten the upper text'),
      })
    }
}

/** two elements that differ in nothing but their place and name */
const twins = (a: TextInfo['el'], b: TextInfo['el']) =>
  sameJson({ ...a, id: '', name: '', x: 0, y: 0 }, { ...b, id: '', name: '', x: 0, y: 0 })

/**
 * The fix of two texts that collide, as the op that clears them: the lower one moved down
 * below the upper one's last line with a gap of 0.4 × the smaller size (or the upper one up).
 */
function clearMove(
  a: TextInfo,
  b: TextInfo,
  glyphs: Map<TextInfo, Box>,
  size: number,
  also: string,
): Fix {
  const [ga, gb] = [glyphs.get(a)!, glyphs.get(b)!]
  const [upper, lower] =
    ga[1] < gb[1] || (ga[1] === gb[1] && a.item.order < b.item.order) ? [a, b] : [b, a]
  const [gu, gl] = upper === a ? [ga, gb] : [gb, ga]
  const dy = Math.max(1, Math.ceil(gu[1] + gu[3] - gl[1] + 0.4 * size))
  return {
    fix: `move {"id":"${lower.el.id}","dy":${dy}} clears ${upper.el.id} (move whatever sits below ${lower.el.id} by the same), or move {"id":"${upper.el.id}","dy":${-dy}}, ${also}`,
    tries: [[{ op: 'move', id: lower.el.id, dy }], [{ op: 'move', id: upper.el.id, dy: -dy }]],
  }
}
