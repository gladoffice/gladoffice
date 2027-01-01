// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { scaleTable } from './table'
import { keyframesParam, parseKeyframes } from '../animation/effects/keyframes'
import {
  CHART_STYLE_RANGES,
  type ArtboardDocument,
  type AutoLayout,
  type BackgroundImage,
  type CanvasElement,
  type ElementAnimation,
  type Insets,
  type LayoutChild,
  type Page,
  type TextElement,
} from '../types'
import { resolveKind } from '../export/html/kind'
import { flippedCropGeometry } from './crop'
import { elementAabb } from './geometry'
import { uid } from './id'
import { scalePath } from './pathCommands'
import { pictureHeaderSize } from './picture-header-size'
import { plainCopy } from './plain-copy'
import { copyId } from './sample'
import { remapCtaBar, remapPageLinks, remapSync } from './pages'
import { scaleRunSizes } from '../text/runs'
import { rekeyFlyThrough } from '../fly-through/sanitize'

/**
 * Layout-aware resizing — the deterministic "magic resize".
 *
 * Content is scaled UNIFORMLY (circles stay circles, type keeps its
 * proportions) by s = min(rx, ry), then every top-level element is re-anchored
 * per axis to where it lived on the old page:
 *
 * - on an axis that scales by s  → keeps its (scaled) place
 * - centered on the axis        → stays centered
 * - in the first third          → keeps its (scaled) margin to the start edge
 * - in the last third           → keeps its (scaled) margin to the end edge
 * - in the middle               → keeps its relative position
 *
 * Frames that span (almost) a whole axis — full-bleed backgrounds, header
 * bands, full-width rules and text columns — stretch along that axis so they
 * still reach the edges. Images crop to cover, so stretching their frame
 * never distorts the picture.
 */

const SPAN = 0.9
const CENTER_TOLERANCE = 0.04

/** a text's own run sizes, the space around its paragraphs and its imported list markers */
export function scaleParagraphs(of: Pick<TextElement, 'paragraphs'>, s: number) {
  scaleRunSizes(of, s, 4)
  for (const p of of.paragraphs ?? []) {
    if (p.spaceBefore) p.spaceBefore *= s
    if (p.spaceAfter) p.spaceAfter *= s
    if (p.marker) {
      const marker = { ...p.marker }
      for (const k of ['x', 'indent', 'width', 'height', 'fontSize'] as const)
        if (marker[k] !== undefined) marker[k] *= s
      p.marker = marker
    }
  }
}

/**
 * The px of a layout: its gaps and padding, and a child's margins and limits. What the tablet and
 * phone widths change stays: those widths do not grow with the design.
 */
function scaleLayout(of: { autoLayout?: AutoLayout }, layout: LayoutChild | undefined, s: number) {
  if (s === 1) return
  const sides = ({ t, r, b, l }: Insets) => ({ t: t * s, r: r * s, b: b * s, l: l * s })
  if (of.autoLayout) {
    const { gap, lineGap, padding } = of.autoLayout
    of.autoLayout = { ...of.autoLayout, gap: gap * s, padding: sides(padding) }
    if (lineGap !== undefined) of.autoLayout.lineGap = lineGap * s
  }
  if (!layout) return
  for (const k of ['minWidth', 'maxWidth', 'minHeight'] as const)
    if (layout[k] !== undefined) layout[k] *= s
  if (layout.margin) layout.margin = sides(layout.margin)
}

/** an effect's motion path, and the px of its keyframes: the moves, a blur, a corner, a depth */
function scaleMotion(a: ElementAnimation, s: number): ElementAnimation {
  const out = { ...a }
  if (a.path) out.path = scalePath(a.path, s, s)
  if (a.effect === 'keyframes' && a.params?.kf) {
    const kf = parseKeyframes(a.params.kf)
    for (const k of kf)
      for (const p of ['x', 'y', 'blur', 'round', 'perspective'] as const)
        if (k[p] !== undefined) k[p] *= s
    out.params = { ...a.params, kf: keyframesParam(kf) }
  }
  return out
}

/** a repeated picture's tile; one at the picture's own size has no px to scale */
const scaleTile = (image: BackgroundImage, s: number): BackgroundImage =>
  image.tile
    ? { ...image, tile: { width: image.tile.width * s, height: image.tile.height * s } }
    : image

/** Scale everything an element draws (type, text margins, strokes, radii, effects), its motion
 * and the px of its layout by s. */
export function scaleInternals(el: CanvasElement, s: number) {
  if (s !== 1) {
    if (el.animation) el.animation = scaleMotion(el.animation, s)
    if (el.animations) el.animations = el.animations.map((a) => scaleMotion(a, s))
  }
  if (el.layout) el.layout = { ...el.layout }
  scaleLayout(el.type === 'group' ? el : {}, el.layout, s)
  if ('glow' in el && el.glow) el.glow = { ...el.glow, size: el.glow.size * s }
  if ('softEdge' in el && el.softEdge) el.softEdge *= s
  if ('reflection' in el && el.reflection)
    el.reflection = { ...el.reflection, distance: el.reflection.distance * s }
  if ('shadow' in el && el.shadow) {
    el.shadow = {
      ...el.shadow,
      x: el.shadow.x * s,
      y: el.shadow.y * s,
      blur: el.shadow.blur * s,
    }
  }
  switch (el.type) {
    case 'text':
      el.fontSize = Math.max(4, round2(el.fontSize * s))
      scaleParagraphs(el, s)
      if (el.strokeWidth) el.strokeWidth *= s
      if (el.columnGap) el.columnGap *= s
      if (el.insets)
        el.insets = {
          l: el.insets.l * s,
          t: el.insets.t * s,
          r: el.insets.r * s,
          b: el.insets.b * s,
        }
      break
    case 'shape':
      el.strokeWidth *= s
      if (el.fillImage) el.fillImage = scaleTile(el.fillImage, s)
      if (el.bevel)
        el.bevel = { ...el.bevel, width: el.bevel.width * s, height: el.bevel.height * s }
      break
    case 'chart': {
      // a chart left at its size keeps its default type and lines unsaid
      if (s === 1) break
      const within = ([min, max]: readonly [number, number], px: number) =>
        Math.min(max, Math.max(min, round2(px * s)))
      const { fontSize, lineWidth } = CHART_STYLE_RANGES
      el.chart = {
        ...el.chart,
        fontSize: within(fontSize, el.chart.fontSize ?? 20),
        lineWidth: within(lineWidth, el.chart.lineWidth ?? 3),
      }
      break
    }
    case 'form':
      el.fontSize = Math.max(4, round2(el.fontSize * s))
      el.strokeWidth *= s
      el.radius *= s
      break
    case 'line':
      el.strokeWidth = Math.max(0.5, el.strokeWidth * s)
      break
    case 'image':
      if (typeof el.radius === 'number') el.radius *= s
      if (el.borderWidth) el.borderWidth *= s
      break
    case 'table':
      el.fontSize = Math.max(4, round2(el.fontSize * s))
      el.padding *= s
      el.borderWidth *= s
      for (const cell of el.rows.flatMap((row) => row.cells)) {
        scaleParagraphs(cell, s)
        // new objects: one border may be held by several sides and cells
        if (cell.borders)
          cell.borders = Object.fromEntries(
            Object.entries(cell.borders).map(([side, b]) => [side, { ...b, width: b.width * s }]),
          )
      }
      break
    case 'group':
      if (el.honeycomb) el.honeycomb = { ...el.honeycomb, gap: el.honeycomb.gap * s }
      for (const child of el.children) {
        child.x *= s
        child.y *= s
        child.width *= s
        child.height *= s
        scaleInternals(child, s)
        if (child.type === 'table') scaleTable(child, child.width, child.height)
      }
      break
  }
}

/** frames that may stretch along one axis without looking distorted */
function canStretch(el: CanvasElement): boolean {
  if (el.rotation % 360 !== 0) return false
  if (el.type === 'image' || el.type === 'line' || el.type === 'text') return true
  if (el.type === 'shape') return el.shapeId === 'rect' || el.shapeId === 'rounded-rect'
  return false
}

/** where a box goes along one axis; `s`: what scales one with no size */
function anchor(
  start: number,
  size: number,
  oldLen: number,
  newLen: number,
  newSize: number,
  s = size ? newSize / size : newLen / oldLen,
) {
  // the page itself only scales along this axis: everything keeps its place
  if (Math.abs(newLen / oldLen - s) < 1e-9) return start * s
  const center = start + size / 2
  const rel = center / oldLen
  if (Math.abs(rel - 0.5) < CENTER_TOLERANCE) return newLen / 2 - newSize / 2
  if (rel < 1 / 3) return start * s
  if (rel > 2 / 3) return newLen - (oldLen - (start + size)) * s - newSize
  return rel * newLen - newSize / 2
}

/** Re-layout one top-level element in place (works on immer drafts too). */
function resizeElement(
  el: CanvasElement,
  from: { width: number; height: number },
  to: { width: number; height: number },
) {
  const rx = to.width / from.width
  const ry = to.height / from.height
  const s = Math.min(rx, ry)
  const box = elementAabb(el)
  const stretch = canStretch(el)
  const spanX = stretch && box.width >= from.width * SPAN
  const spanY = stretch && box.height >= from.height * SPAN && el.type !== 'text'

  const newW = spanX ? el.width * rx : el.width * s
  const newH = spanY ? el.height * ry : el.height * s
  // anchor on the rotated bounding box, then convert back to the element's own box
  const boxW = spanX ? box.width * rx : box.width * s
  const boxH = spanY ? box.height * ry : box.height * s
  const boxX = spanX ? box.x * rx : anchor(box.x, box.width, from.width, to.width, boxW)
  const boxY = spanY ? box.y * ry : anchor(box.y, box.height, from.height, to.height, boxH)

  scaleInternals(el, s)
  el.width = newW
  el.height = newH
  if (el.type === 'table') scaleTable(el, newW, newH)
  el.x = boxX + boxW / 2 - newW / 2
  el.y = boxY + boxH / 2 - newH / 2
}

/** a picture or box behind the whole page, give or take 1 %; not a drawn stroke's own outline */
function isBackground(el: CanvasElement, page: { width: number; height: number }): boolean {
  if (el.type === 'text' || el.type === 'line' || !canStretch(el)) return false
  if (el.type === 'shape' && el.path) return false
  const [dx, dy] = [page.width / 100, page.height / 100]
  return (
    el.x <= dx &&
    el.y <= dy &&
    el.x + el.width >= page.width - dx &&
    el.y + el.height >= page.height - dy
  )
}

/** Ensure Fit: the one factor, and where the content's corner comes to lie */
function ensureFit(from: { width: number; height: number }, to: { width: number; height: number }) {
  const s = Math.min(to.width / from.width, to.height / from.height)
  return { s, dx: (to.width - from.width * s) / 2, dy: (to.height - from.height * s) / 2 }
}

/**
 * Re-layout every element of a page for a new page size (in place). `whole`, as PowerPoint's
 * Ensure Fit and always for a deck's slide: the content is one piece, scaled to fit and centred,
 * and only a full-page background fills the new page.
 */
export function resizePageContent(
  page: Page,
  from: { width: number; height: number },
  to: { width: number; height: number },
  whole = false,
) {
  if (from.width === to.width && from.height === to.height) return
  const { s, dx, dy } = ensureFit(from, to)
  for (const comment of page.comments ?? []) {
    const { x, y } = comment
    comment.x = whole ? x * s + dx : anchor(x, 0, from.width, to.width, 0, s)
    comment.y = whole ? y * s + dy : anchor(y, 0, from.height, to.height, 0, s)
  }
  scaleLayout(page, undefined, s)
  if (page.backgroundImage) page.backgroundImage = scaleTile(page.backgroundImage, s)
  for (const el of page.elements) {
    if (!whole || isBackground(el, from)) {
      resizeElement(el, from, to)
      continue
    }
    scaleInternals(el, s)
    el.x = el.x * s + dx
    el.y = el.y * s + dy
    el.width *= s
    el.height *= s
    if (el.type === 'table') scaleTable(el, el.width, el.height)
  }
}

/** what a resize does with the content: leaves it, lays it out again, or scales it as one piece */
export type ScaleContent = boolean | 'whole'

/**
 * The document's page size, in place, its content as `scaleContent` says (`resizePageContent`).
 * Resize this design and the AI's `resizeDocument`.
 */
export function resizeDocument(
  doc: ArtboardDocument,
  width: number,
  height: number,
  scaleContent: ScaleContent,
) {
  const from = { width: doc.width, height: doc.height }
  // read first: a document without a kind is told by its size
  const kind = resolveKind(doc)
  doc.width = width
  doc.height = height
  if (!scaleContent) return
  const to = { width, height }
  const whole = kind === 'deck' || scaleContent === 'whole'
  const pictures = (size: typeof to) =>
    new Map(doc.recording && doc.pages.map((p) => [p.id, onlyPicture(p, size)]))
  const before = pictures(from)
  for (const p of doc.pages) resizePageContent(p, from, to, whole)
  if (!whole) return
  // what stands behind the slides moves with them
  for (const m of doc.masters ?? []) resizePageContent(m.page, from, to, true)
  const { s, dx, dy } = ensureFit(from, to)
  for (const box of doc.layouts?.flatMap((l) => l.placeholders) ?? []) {
    box.x = box.x * s + dx
    box.y = box.y * s + dy
    box.width *= s
    box.height *= s
    box.fontSize = Math.max(4, round2(box.fontSize * s))
  }
  for (const guide of doc.guides ?? []) guide.pos = guide.pos * s + (guide.orient === 'v' ? dx : dy)
  // a recorded talk's pen and laser are in page px too
  const after = pictures(to)
  const moved = (id: string | undefined, x: number, y: number): [number, number] => {
    const [was, now] = [before.get(id!), after.get(id!)]
    return was && now
      ? [
          now.x + ((x - was.x) / was.width) * now.width,
          now.y + ((y - was.y) / was.height) * now.height,
        ]
      : [x * s + dx, y * s + dy]
  }
  // a stroke's path has whole numbers only
  for (const stroke of doc.recording?.ink ?? [])
    stroke.d = stroke.d.replace(/(-?\d+) (-?\d+)/g, (_, x, y) =>
      moved(stroke.page, +x, +y).map(Math.round).join(' '),
    )
  for (const trail of doc.recording?.laser ?? []) {
    // a trail may end a moment after the next slide came
    const shown = doc.recording!.slides.filter(({ at }) => at <= trail[0]![0]).at(-1)
    for (const point of trail) [point[1], point[2]] = moved(shown?.page, point[1], point[2])
  }
}

/** on a slide that is one full-page picture: where the whole picture lies, cut off or not */
function onlyPicture(page: Page, size: { width: number; height: number }) {
  const [el, ...others] = page.elements.filter((e) => !e.hidden)
  const back = page.backgroundImage
  if (!el && back && back.mode !== 'tile') {
    const px = back.mode === 'fill' ? pictureHeaderSize(back.src) : size
    if (!px) return undefined
    const k = Math.max(size.width / px.width, size.height / px.height)
    const [width, height] = [px.width * k, px.height * k]
    return { x: (size.width - width) / 2, y: (size.height - height) / 2, width, height }
  }
  if (el?.type !== 'image' || others.length || !isBackground(el, size)) return undefined
  const { imgW, imgH, left, top } = flippedCropGeometry(el)
  return { x: el.x + left, y: el.y + top, width: imgW, height: imgH }
}

/**
 * A copy of the document with everything on its pages, masters and layouts `s` times as large
 * and in its place, as for a file of another unit (Resize moves what is near an edge or the
 * middle on its own).
 */
export function scaledWhole(doc: ArtboardDocument, s: number): ArtboardDocument {
  const copy = structuredClone(doc)
  copy.width *= s
  copy.height *= s
  const place = (at: { x: number; y: number }) => {
    at.x *= s
    at.y *= s
  }
  const scale = (page: Page) => {
    scaleLayout(page, undefined, s)
    if (page.backgroundImage) page.backgroundImage = scaleTile(page.backgroundImage, s)
    // as the children of one group
    scaleInternals({ type: 'group', children: page.elements } as never, s)
    for (const comment of page.comments ?? []) place(comment)
  }
  copy.pages.forEach(scale)
  copy.masters?.forEach((master) => scale(master.page))
  for (const box of copy.layouts?.flatMap((layout) => layout.placeholders) ?? []) {
    place(box)
    box.width *= s
    box.height *= s
    box.fontSize *= s
  }
  for (const guide of copy.guides ?? []) guide.pos *= s
  return copy
}

/**
 * What each copied page and element was copied from, by its new id. Beside the documents: a
 * save onto a .pptx finds a copy's slide by it (docs/spec/pptx-mapping.md, Saving onto the
 * original), and Undo takes nothing out of it, as Redo brings the same ids back.
 */
export const copiedIds = new Map<string, string>()

/**
 * Deep copy of a page with fresh ids for the page and every element; connectors stay
 * glued to the copies of their elements.
 */
export function clonePageWithNewIds(page: Page): Page {
  return clonePageMappingIds(page, new Map())
}

/**
 * `clonePageWithNewIds`, filling `ids` with each old element id's new one, which `idOf` makes:
 * `sampleId` where a template's page comes into a document (template-semantics.md, Samples)
 */
export function clonePageMappingIds(
  page: Page,
  ids: Map<string, string>,
  idOf: (of: Page | CanvasElement) => string = copyId,
): Page {
  const copy = plainCopy(page)
  copy.id = idOf(copy)
  copiedIds.set(copy.id, page.id)
  // a copy is an article of its own (website-app.md, Posts)
  if (copy.post) copy.post.slug = ''
  const visit = (els: CanvasElement[]) => {
    for (const e of els) {
      const id = idOf(e)
      ids.set(e.id, id)
      copiedIds.set(id, e.id)
      e.id = id
      if (e.type === 'group') visit(e.children)
    }
  }
  visit(copy.elements)
  remapCtaBar(copy, ids)
  remapSync(copy.elements, ids)
  // the comment ops name a comment by its id alone
  const comments = new Map(copy.comments?.map((c) => [c.id, uid()]))
  for (const c of copy.comments ?? []) {
    c.id = comments.get(c.id)!
    if (c.parent) c.parent = comments.get(c.parent) ?? c.parent
  }
  return copy
}

/**
 * Copies of a document's (or template's) pages with fresh ids — page links follow the
 * copies — optionally re-laid-out for another size. A long page keeps its proportion to
 * the document height. `idOf` as in `clonePageMappingIds`, `whole` as in `resizePageContent`.
 */
export function copyPages(
  doc: Pick<ArtboardDocument, 'width' | 'height' | 'pages'>,
  to?: { width: number; height: number },
  idOf?: (of: Page | CanvasElement) => string,
  whole?: boolean,
): Page[] {
  const idMap = new Map<string, string>()
  const elementIds = new Map<string, Map<string, string>>()
  const pages = doc.pages.map((p) => {
    const ids = new Map<string, string>()
    const copy = clonePageMappingIds(p, ids, idOf)
    // a website page's fly-through, its stops the sections (fly-through.md, 4.1)
    if (copy.flyThrough) copy.flyThrough = rekeyFlyThrough(copy.flyThrough, ids)
    idMap.set(p.id, copy.id)
    elementIds.set(p.id, ids)
    if (to) {
      const fromH = p.height ?? doc.height
      const toH =
        p.height === undefined ? to.height : Math.round((p.height * to.height) / doc.height)
      if (p.height !== undefined) copy.height = toH
      const from = { width: doc.width, height: fromH }
      resizePageContent(copy, from, { width: to.width, height: toH }, whole)
    }
    return copy
  })
  remapPageLinks(pages, idMap, elementIds)
  return pages
}

/** A new, independent document: the design re-laid-out for another size. */
export function resizedCopy(
  doc: ArtboardDocument,
  width: number,
  height: number,
  name: string,
): ArtboardDocument {
  const now = Date.now()
  const pages = copyPages(doc, { width, height }, undefined, resolveKind(doc) === 'deck')
  return {
    schema: 6,
    id: uid(),
    name,
    width,
    height,
    pages,
    ...(doc.kind ? { kind: doc.kind } : {}),
    createdAt: now,
    updatedAt: now,
  }
}

function round2(v: number) {
  return Math.round(v * 100) / 100
}
