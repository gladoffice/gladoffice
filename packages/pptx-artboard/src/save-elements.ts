// SPDX-License-Identifier: Apache-2.0
// Saving onto the original: comparing elements and patching changed ones in place (save.ts).
import {
  effectsOf,
  type ArtboardDocument,
  type CanvasElement,
  type GroupElement,
} from '@gladoffice/artboard/model'
import {
  cleanupSupersededSlideResources,
  cNvPrIdsInXml,
  deleteElement,
  elementSpid,
  groupChildSlices,
  liesOnItsSide,
  patchedElementXml,
  patchElementXfrm,
  patchGroupChildXml,
  patchSlideXml,
  pruneTimingForSpids,
  setElementConnection,
  setElementLink,
  scaleTableGrid,
  type GroupElement as PptxGroup,
  type OpenedPptx,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import { linkTarget, writeElements, writeLinks } from './export'
import type { ExportNotice, LoadImage, Written } from './export'
import { renamed } from './export-shapes'
import { holdsDiagram, lostOutlines } from './export-smartart'
import { objectLost } from './carried'
import { withAlt } from './alt-text'
import type { ChartBooks } from './chart'
import { emu, EMU_PER_PX } from './units'
import { canonicalMediaTargetXml } from './media-timing'
import { frameMarkers } from './frame'
import { canonical, fitsText, graphic, same, turnedDiagram, unlabelled } from './save-compare'
import { boxesOf, hasEquation, keepXml, relabelled, tidy } from './save-in-place'
import type { PptxBase } from './save-slides'
import { ownIds } from './shape-ids'
import { moveParagraphEffects, unplayedParagraphs } from './triggers'

/** Whether `xml` holds an embedded or linked object (a workbook, a Word document). */
const hasObject = (xml: string): boolean => /<p:oleObj\b/.test(xml)

/** Names the elements that are copies of a shape of the file with something a copy does not have
 * (`lostWith`): an equation or an embedded object by its picture, a SmartArt diagram by all it
 * draws; and the pictures of objects from any file whose parts are not at hand (./carried). A
 * chart takes its workbook along (./chart-books). */
export function lostInCopies(opened: OpenedPptx, base: PptxBase, notice: ExportNotice[]) {
  const look = (el: CanvasElement) =>
    el.type === 'image'
      ? el.src
      : el.type === 'group'
        ? canonical(graphic(unlabelled(el)))
        : 'fillImage' in el
          ? el.fillImage?.src
          : undefined
  const kinds = new Map<string, ExportNotice['kind']>()
  for (const { id, elements } of base.snapshot.pages) {
    const from = base.source.pages[id]
    const slide = opened.deck.slides.find((s) => s.path === from?.slide)
    const lossy = new Map<number, ExportNotice['kind']>()
    const find = (xml: string, spid: number) => {
      const [kind] = lostWith(xml)
      if (kind && !/^<p:grpSp\b/.test(xml)) lossy.set(spid, kind)
      else if (kind) for (const c of groupChildSlices(xml)) find(c.xml, Number(c.nvId))
    }
    const xmls = slide?.elements.map((box) => box.anchor.originalXml) ?? []
    if (!xmls.some((xml) => lostWith(xml).length)) continue
    ownIds(slide!).forEach((spid, i) => find(xmls[i]!, Number(spid)))
    const walk = (els: CanvasElement[]) => {
      for (const el of els) {
        const kind = lossy.get(Number([from!.elements[el.id] ?? from!.children?.[el.id]].flat()[0]))
        const drawn = kind && look(el)
        if (drawn) kinds.set(drawn, kind)
        if (el.type === 'group') walk(el.children)
      }
    }
    walk(elements)
  }
  return function name(page: number, els: CanvasElement[]) {
    for (const el of els) {
      const lost = objectLost(el)
      const kind = lost ? 'ole' : lost === undefined && kinds.size && kinds.get(look(el) ?? '')
      const again = kind === 'smartart' && holdsDiagram(el)
      if (kind && !again) notice.push({ page, kind, element: el.name ?? el.id })
      else if (el.type === 'group') name(page, el.children)
    }
  }
}

/** Whether an element, whose notices are those after the first `before`, was not written whole:
 * it goes, and what was said of the workbooks of its charts with it. */
export function notWritten(notice: ExportNotice[], before: number): boolean {
  const lost = notice.slice(before).filter((n) => n.kind !== 'workbook')
  if (lost.length) notice.splice(before, Infinity, ...lost)
  return lost.length > 0
}

/** What goes with the shape `xml` when it is written again, as the notice names it (a chart
 * takes its workbook along, ./chart-books). `by`: the element written for it, which may be a
 * diagram again. */
export const lostWith = (xml: string, by?: CanvasElement): ExportNotice['kind'][] => [
  ...(hasEquation(xml) ? (['equation'] as const) : []),
  ...(hasSmartArt(xml) && !(by && holdsDiagram(by)) ? (['smartart'] as const) : []),
  ...(hasObject(xml) ? (['ole'] as const) : []),
]

/** Whether `xml` holds a SmartArt diagram; written again, it is loose shapes. */
const hasSmartArt = (xml: string): boolean => /<dgm:relIds\b/.test(xml)

export const hasMissingPicture = (el: CanvasElement): boolean =>
  el.type === 'group' ? el.children.some(hasMissingPicture) : el.type === 'image' && !el.src

/** an empty frame whose original shapes (`spids` in `xml`) are an exported empty frame,
 * which is written again as one (docs/spec/pptx-mapping.md, Empty picture frames) */
export const fromFrame = (el: CanvasElement, xml: string, spids: number[] | undefined): boolean => {
  if (el.type !== 'image' || el.src || !spids?.length) return false
  const marked = frameMarkers(xml)
  return spids.every((spid) => marked.has(spid))
}

/** Whether an element or one in it has effects: written again, they go to its new shapes. */
export const hasEffects = (el: CanvasElement | undefined): boolean =>
  !!el &&
  (effectsOf(el).length > 0 || (el.type === 'group' && el.children.some((c) => hasEffects(c))))

export const findBySpid = (opened: OpenedPptx, index: number, spid: number) =>
  opened.deck.slides[index]!.elements.find((e) => elementSpid(e) === spid)

export const placementOf = (e: CanvasElement) => [e.x, e.y, e.width, e.height, e.rotation]

/** the 3D model frame code, loaded by the first save of a deck with a GLB part */
let model3dFrames: typeof import('./model3d') | null = null

/** loads the 3D model frame code for a deck with a GLB part, once */
export async function loadModel3dFrames(opened: OpenedPptx): Promise<void> {
  if (!model3dFrames && [...opened.archive.entries.keys()].some((path) => /\.glb$/i.test(path)))
    model3dFrames = await import('./model3d')
}

type Box = ReturnType<typeof boxesOf>[0]
/** the turn and flips of a shape, changed as its element's */
const turned = ({ transform: t }: SlideElement, now: Box, old: Box) => ({
  rot: (t.rot ?? 0) + Math.round((now.rotation - old.rotation) * 60000),
  flipH: now.flipH === old.flipH ? t.flipH : !t.flipH,
  flipV: now.flipV === old.flipV ? t.flipV : !t.flipV,
})

/** Moves a shape's frame in place by the element's change, so whatever its own box adds
 * (and its exact EMU values) stays as it was; the shape's XML is otherwise untouched.
 * True when the XML was rewritten here (a 3D model's two branches, docs/spec/pptx-3d.md),
 * so the slide must be written again. */
export function moveFrame(live: SlideElement, el: CanvasElement, was: CanvasElement): boolean {
  const o = live.transform.offset
  const [now, old] = boxesOf(live, el, was)
  if (same(now, old)) return false
  live.transform = {
    ...live.transform,
    offset: {
      x: o.x + emu(now.x - old.x),
      y: o.y + emu(now.y - old.y),
      cx: Math.max(1, o.cx + emu(now.width - old.width)),
      cy: Math.max(1, o.cy + emu(now.height - old.height)),
    },
    ...turned(live, now, old),
  }
  if (model3dFrames?.isModel3d(live.anchor.originalXml)) {
    const { offset, rot } = live.transform
    live.anchor.originalXml = model3dFrames.setModel3dFrame(live.anchor.originalXml, {
      ...offset,
      rot,
    })
    return true
  }
  live.dirtyTransform = true
  return false
}

/** what the notice calls a paragraph that no effect of its list plays, or perhaps another's */
export const UNPLAYED = 'paragraph'

/** The slide once shape `spid` keeps its XML, `now` instead of `was`: without the effects on
 * paragraphs that went, and what only those or `was` named. A paragraph more in a list that builds
 * by paragraph has no effect, which the notice says. `animated`: whether its element is. */
export function followShape(
  opened: OpenedPptx,
  index: number,
  spid: number,
  [was, now]: [string, string],
  animated: boolean,
  notice: ExportNotice[],
): void {
  const slide = opened.deck.slides[index]!
  const timing = slide.bodySuffix
  const unplayed = (xml: string) => unplayedParagraphs(slide, spid, xml, animated)
  const before = unplayed(was)
  const sure = moveParagraphEffects(slide, spid, [was, now])
  if (!sure || unplayed(now) > before)
    notice.push({ page: index, kind: 'animation-effect', element: UNPLAYED })
  tidy(opened, index, was + (slide.bodySuffix === timing ? '' : timing))
}

/** An element apart from its place, size and turn; a group's children relative to its
 * box, so a group scaled with its children has the same content. */
function content(el: CanvasElement): unknown {
  const own = {
    ...{ ...el, x: 0, y: 0, width: 0, height: 0, rotation: 0 },
    // not in a .pptx (the frames auto layout gives are)
    ...{ layout: undefined, autoLayout: undefined, depth: undefined },
  }
  if (el.type !== 'group') return own
  const part = (v: number, of: number) => Math.round((v / of) * 1e4)
  return {
    ...own,
    children: el.children.map((c) => [
      content(c),
      part(c.x, el.width),
      part(c.y, el.height),
      part(c.width, el.width),
      fitsText(c) ? 0 : part(c.height, el.height),
      c.rotation,
    ]),
  }
}

const hasMedia = (el: CanvasElement): boolean =>
  el.type === 'group' ? el.children.some(hasMedia) : el.type === 'media'

/** A child of a flipped group as it is in the group's own child space: the import mirrors
 * them, and mirroring again undoes it. */
export function unflip(c: CanvasElement, w: number, h: number, flipH: boolean, flipV: boolean) {
  if (!flipH && !flipV) return c
  const m = { ...c } as CanvasElement
  if (flipH) m.x = w - c.x - c.width
  if (flipV) m.y = h - c.y - c.height
  if (m.type === 'shape' || m.type === 'image') {
    if (flipH) m.flipH = !m.flipH
    if (flipV) m.flipV = !m.flipV
  }
  if (flipH !== flipV) m.rotation = -c.rotation || 0
  if (m.type === 'group')
    m.children = m.children.map((child) => unflip(child, m.width, m.height, flipH, flipV))
  return m
}

/** A group's opacity as Export writes it: PowerPoint has none for a group, so it goes into what is
 * in it, but not into a chart or an object, which would be written again without what they hold.
 * `pictures`: the shape ids of the group's pictures, which an object's preview is not one of. */
function faded(
  c: CanvasElement,
  opacity: number,
  spids: Record<string, number[]>,
  pictures: Set<number>,
): CanvasElement {
  if (opacity === 1) return c
  if (c.type === 'group')
    return { ...c, children: c.children.map((x) => faded(x, opacity, spids, pictures)) }
  const fades =
    c.type === 'image' && spids[c.id] ? pictures.has(spids[c.id]![0]!) : FADES.has(c.type)
  return fades ? { ...c, opacity: c.opacity * opacity } : c
}
const FADES = new Set(['shape', 'text', 'line', 'image'])
const picturesIn = (xml: string) =>
  new Set([...xml.matchAll(/<p:nvPicPr>\s*<p:cNvPr\b[^>]*?\sid="(\d+)"/g)].map((m) => Number(m[1])))

/** whether a changed group in a group holds a clip and cannot be saved in place: written as a new
 * group, the clip would lose its playback options */
const rewritesMedia = (c: CanvasElement, was: CanvasElement | undefined): boolean =>
  c.type === 'group' &&
  hasMedia(c) &&
  (was?.type !== 'group' ||
    !same(ownChanges(c), ownChanges(was)) ||
    c.children.some((x) =>
      rewritesMedia(
        x,
        was.children.find((y) => y.id === x.id),
      ),
    ))

/** A group's own properties for which it is written again: the others are written on it in place,
 * or are not in a .pptx at all (auto layout, depth, a lock, a role) */
const ownChanges = ({ hidden, diagram, diagramParts }: GroupElement) => ({
  hidden,
  diagram,
  diagramParts,
})

type Frame = { x: number; y: number; cx: number; cy: number }
type Glue = { id: number; idx: number } | undefined

/** A connector's stCxn or endCxn in its XML, the attributes in any order and either quote
 * style (PowerPoint's own and other writers' spellings) */
export function cxnRef(xml: string, which: 'st' | 'end'): Glue {
  const tag = new RegExp(`<a:${which}Cxn\\b[^>]*>`).exec(xml)?.[0]
  const value = (name: string) =>
    tag && new RegExp(`\\s${name}\\s*=\\s*["'](\\d+)["']`).exec(tag)?.[1]
  const [id, idx] = [value('id'), value('idx')]
  return id && idx ? { id: Number(id), idx: Number(idx) } : undefined
}

/**
 * The stCxn / endCxn of connector child `line` written again in its group: an end the
 * document glues goes to that element's one shape now (`ids`, as written so far, else
 * `spids`, as it was); an end it does not glue keeps the one its XML (`grpXml`) had,
 * moved to the shape id that sibling has now. Null when it has no end.
 */
function childGlue(
  line: Extract<CanvasElement, { type: 'line' }>,
  ids: Record<string, number[]>,
  spids: Record<string, number[]>,
  grpXml: string,
): { start: Glue; end: Glue } | null {
  const now = (childId: string) => {
    const shapes = ids[childId] ?? spids[childId]
    return shapes?.length === 1 ? shapes[0] : undefined
  }
  const own = spids[line.id] ?? []
  const was = groupChildSlices(grpXml).find((s) => own.includes(Number(s.nvId)))?.xml ?? ''
  const fromXml = (which: 'st' | 'end'): Glue => {
    const ref = cxnRef(was, which)
    if (!ref) return undefined
    const sibling = Object.keys(spids).find((id) => spids[id]!.includes(ref.id))
    const id = sibling === undefined ? ref.id : now(sibling)
    return id === undefined ? undefined : { id, idx: ref.idx }
  }
  // an end the document names outside the group's children is left unglued rather than
  // kept on the shape the XML had: it is glued once the page is written (rebindConnectors)
  const fromDoc = (end: { id: string; site: number }): Glue => {
    const id = now(end.id)
    return id === undefined ? undefined : { id, idx: end.site }
  }
  const start = line.connector?.start ? fromDoc(line.connector.start) : fromXml('st')
  const end = line.connector?.end ? fromDoc(line.connector.end) : fromXml('end')
  return start || end ? { start, end } : null
}

/**
 * A changed group saved in place (docs/spec/pptx-mapping.md, Saving onto the original).
 * The group keeps its XML and its frame moves by the change, as a moved group's does; its
 * name and link are written on it. Each child the user did not change keeps its XML too:
 * a group scaled with its children scales them through its child space, and a child
 * moved or turned on its own only gets its frame moved there. Changed and added children
 * are written as the export writes them, in their place in the group; removed ones go.
 * Returns each child's shape ids in the group, and whether the slide's timing has to be written
 * for the effects of a child (`retimed`), or null when the group has to be written again as a
 * whole: it has no child space or no children, its diagram changed, or a video or sound in a nested group changed. A nested group that
 * keeps its place is saved the same way, inside its parent (`nested`).
 */
export async function patchGroup(
  opened: OpenedPptx,
  index: number,
  doc: ArtboardDocument,
  el: GroupElement,
  was: GroupElement,
  live: PptxGroup,
  spids: Record<string, number[]>,
  load: LoadImage,
  notice: ExportNotice[],
  books: ChartBooks,
  /** a group nested in a kept group: its XML in its parent group, in its new place, the size it
   * had there, and how much slide one unit of each of its sides was and is */
  nested?: { group: () => PptxGroup; had: Frame; from: number[]; to: number[] },
): Promise<{ ids: Record<string, number[]>; retimed: boolean } | null> {
  const ch = live.childOffset
  const spid = elementSpid(live)
  if (!ch || spid == null || !el.children.length) return null
  if (!same(ownChanges(el), ownChanges(was))) return null
  // the children as the group's XML has them: unmirrored, with the group's opacity
  const { flipH = false, flipV = false } = live.transform
  const pictures = picturesIn(live.anchor.originalXml)
  const inSpace = (g: GroupElement) =>
    g.children.map((c) =>
      faded(unflip(c, g.width, g.height, flipH, flipV), g.opacity, spids, pictures),
    )
  const now = inSpace(el)
  const before = new Map(inSpace(was).map((c) => [c.id, c]))
  const inGroup = new Set(groupChildSlices(live.anchor.originalXml).map((s) => Number(s.nvId)))
  for (const id of before.keys())
    if (!spids[id]?.length || !spids[id]!.every((x) => inGroup.has(x))) return null
  const stay = now.filter((c) => before.has(c.id)).map((c) => c.id)
  const changed = new Set(
    now.filter((c) => {
      const w = before.get(c.id)
      return !w || !same(content(c), content(w)) || turnedDiagram(c, w)
    }),
  )
  if ([...changed].some((c) => rewritesMedia(c, before.get(c.id)))) return null

  const pages = doc.pages.map((p) => p.id)
  const on = { opened, index, load, pages, notice, books }
  // the group's link: written first, as it parses the slide again
  if (!nested && !same(el.link, was.link))
    setElementLink(opened, index, findBySpid(opened, index, spid)!.id, linkTarget(pages, el.link))
  // how much slide one unit of the group's child space is, before and after
  const scale = (ext: number, chExt: number) => (chExt > 0 ? ext / chExt : 1)
  const had = nested?.had ?? live.transform.offset
  const has = nested
    ? live.transform.offset
    : {
        cx: Math.max(1, had.cx + emu(el.width - was.width)),
        cy: Math.max(1, had.cy + emu(el.height - was.height)),
      }
  const [from, to] = [nested?.from ?? [1, 1], nested?.to ?? [1, 1]]
  const sx0 = scale(had.cx, ch.cx) * from[0]!
  const sy0 = scale(had.cy, ch.cy) * from[1]!
  const sx = scale(has.cx, ch.cx) * to[0]!
  const sy = scale(has.cy, ch.cy) * to[1]!
  /** how the own width and height of a child turned by `rot` grow with the group: those of one
   * lying on its side change places, as when it is opened (placeTransform, pptx-render) */
  const sides = (rot: number, x: number, y: number) => (liesOnItsSide(rot) ? [y, x] : [x, y])
  /** a child's frame as opened, from child space to the slide */
  const onSlide = (o: Frame, rot = 0): Frame => {
    const [w, h] = sides(rot, sx0, sy0)
    const [cx, cy] = [o.cx * w!, o.cy * h!]
    const [x, y] = [(o.x + o.cx / 2 - ch.x) * sx0, (o.y + o.cy / 2 - ch.y) * sy0]
    return { x: x - cx / 2, y: y - cy / 2, cx, cy }
  }
  /** a child's frame as it is now, from the slide to child space */
  const inChildSpace = (o: Frame, rot = 0): Frame => {
    const [w, h] = sides(rot, sx, sy)
    const [cx, cy] = [Math.max(1, o.cx / w!), Math.max(1, o.cy / h!)]
    const [x, y] = [ch.x + (o.x + o.cx / 2) / sx, ch.y + (o.y + o.cy / 2) / sy]
    return { x: x - cx / 2, y: y - cy / 2, cx, cy }
  }
  const whole = (o: Frame): Frame => ({
    ...{ x: Math.round(o.x), y: Math.round(o.y) },
    ...{ cx: Math.round(o.cx), cy: Math.round(o.cy) },
  })
  // writing a child may parse the slide again: always the group as it is now
  const group = nested?.group ?? (() => findBySpid(opened, index, spid) as PptxGroup)
  /** a group nested in this one, as a group of its own whose XML is its slice of ours */
  const inner = (nvId: string) => (): PptxGroup => {
    const model = group().children.find((e) => e.nvId === nvId) as PptxGroup
    const anchor = { ...model.anchor }
    Object.defineProperty(anchor, 'originalXml', {
      get: () => groupChildSlices(group().anchor.originalXml).find((s) => s.nvId === nvId)!.xml,
      set: (xml: string) => patchGroupChildXml(group(), model, () => xml),
    })
    return { ...model, anchor }
  }
  /** the shape ids of a nested group's children: kept as they were, or dropped */
  const keepNested = (c: CanvasElement, keep: boolean) => {
    if (c.type !== 'group') return
    for (const x of c.children) {
      if (keep && spids[x.id]) ids[x.id] = spids[x.id]!
      else delete ids[x.id]
      keepNested(x, keep)
    }
  }
  const slide = () => opened.deck.slides[index]!
  /** replace the group's shapes `old` with `xml` (at the first one), or insert `xml` right
   * after the shapes `after` (at the start without them); the replaced ones go with what
   * only they used and their timing */
  const splice = (old: number[], xml: string, after: number[] = [], by?: CanvasElement) => {
    const grp = group()
    let grpXml = grp.anchor.originalXml
    const slices = groupChildSlices(grpXml)
    const gone = slices.filter((s) => old.includes(Number(s.nvId)))
    if (gone.length) {
      for (const [k, s] of [...gone.entries()].reverse())
        grpXml = grpXml.slice(0, s.start) + (k === 0 ? xml : '') + grpXml.slice(s.end)
    } else {
      const prev = slices.filter((s) => after.includes(Number(s.nvId))).at(-1)
      const at = prev?.end ?? slices[0]?.start ?? grpXml.lastIndexOf('</p:grpSp>')
      grpXml = grpXml.slice(0, at) + xml + grpXml.slice(at)
    }
    grp.anchor.originalXml = grpXml
    slide().structureDirty = true
    const removed = gone.map((s) => s.xml).join('')
    if (!removed) return
    if (xml)
      for (const kind of lostWith(removed, by))
        notice.push({ page: index, kind, element: el.name ?? el.id })
    cleanupSupersededSlideResources(opened, slide(), removed, patchSlideXml(slide()))
    const ids = cNvPrIdsInXml(removed)
    // a clip's timing node is found by its exact spelling (as on the slide)
    for (const id of ids) slide().bodySuffix = canonicalMediaTargetXml(slide().bodySuffix, id)
    pruneTimingForSpids(slide(), ids)
  }
  /** what changed of a child but its frame, written into its XML in the group; false when it has
   * to be written again */
  const keepChild = async (pieces: number[], c: CanvasElement, w: CanvasElement) => {
    const grp = group()
    const child = grp.children.find((e) => pieces.length === 1 && e.nvId === String(pieces[0]))
    const xml = groupChildSlices(grp.anchor.originalXml).find((s) => s.nvId === child?.nvId)?.xml
    if (!child || !xml) return false
    // a table's columns and rows are in the group's child space, as its box is
    const [box, real] = [child.transform.offset, { cx: emu(w.width), cy: emu(w.height) }]
    const table = c.type === 'table'
    const changed = await keepXml(on, table ? scaleTableGrid(xml, box, real) : xml, c, w)
    if (!changed) return false
    const kept = table ? scaleTableGrid(changed, real, box) : changed
    if (!patchGroupChildXml(grp, child, () => kept)) return false
    slide().structureDirty = true
    followShape(opened, index, pieces[0]!, [xml, kept], !!effectsOf(c).length, notice)
    return true
  }
  /** a child written as on a slide the size of the group's box, moved into its child space */
  const write = async (
    c: CanvasElement,
  ): Promise<{ xml: string; spids: number[]; written: Written } | null> => {
    // an object shown without a picture cannot be written again (a new empty frame, or
    // one that was an exported empty frame, is written as a frame)
    if (
      before.has(c.id) &&
      hasMissingPicture(c) &&
      !fromFrame(c, group().anchor.originalXml, spids[c.id])
    ) {
      notice.push({ page: index, kind: 'image-source', element: c.name ?? c.id })
      return null
    }
    const failures = notice.length
    const written = await writeElements(opened, index, [c], load, notice, pages, undefined, books)
    // a picture that does not load leaves nothing written
    if (notWritten(notice, failures)) {
      for (const x of written)
        if (!x.inGroup) deleteElement(opened, slide(), findBySpid(opened, index, x.spid)!.id)
      return null
    }
    writeLinks(opened, index, pages, written)
    notice.push(...lostOutlines(index, [c], written))
    // Glue to shapes outside the group is written once the page is (rebindConnectors).
    const glue = c.type === 'line' ? childGlue(c, ids, spids, group().anchor.originalXml) : null
    let xml = ''
    const shapes = written.filter((x) => !x.inGroup)
    for (const x of shapes) {
      if (glue) {
        const line = findBySpid(opened, index, x.spid)
        if (line) setElementConnection(slide(), line.id, glue)
      }
      const a = findBySpid(opened, index, x.spid)!
      const { offset, rot } = a.transform
      a.transform = { ...a.transform, offset: whole(inChildSpace(offset, rot)) }
      a.dirtyTransform = true
      const made = patchedElementXml(a)
      xml += c.type === 'table' ? scaleTableGrid(made, offset, a.transform.offset) : made
      slide().elements.splice(slide().elements.indexOf(a), 1)
    }
    return { xml, spids: shapes.map((x) => x.spid), written }
  }

  // kept children in another order: their XML changes places, whatever lies between them stays
  if (stay.join() !== [...before.keys()].filter((id) => stay.includes(id)).join()) {
    const grp = group()
    let grpXml = grp.anchor.originalXml
    const slices = groupChildSlices(grpXml)
    const of = (id: string) => slices.filter((s) => spids[id]!.includes(Number(s.nvId)))
    const ordered = stay.flatMap(of)
    const places = slices.filter((s) => ordered.includes(s))
    for (const [k, s] of [...places.entries()].reverse())
      grpXml = grpXml.slice(0, s.start) + ordered[k]!.xml + grpXml.slice(s.end)
    grp.anchor.originalXml = grpXml
  }

  const ids: Record<string, number[]> = {}
  let retimed = false
  let previous: number[] = []
  for (const c of now) {
    const w = before.get(c.id)
    const pieces = w ? spids[c.id]! : []
    if (pieces.length) ids[c.id] = pieces
    // a nested group's children keep their shape ids unless it is written again (below)
    if (w) keepNested(c, true)
    const model =
      pieces.length === 1 ? group().children.find((e) => e.nvId === String(pieces[0])) : undefined
    const nestedGroup = c.type === 'group' && w?.type === 'group' && model?.type === 'group'
    // as opened: a new frame replaces it below
    const frame = model?.transform
    const resized = !!w && !same([c.width, c.height], [w.width, w.height])
    // a picture is cut anew at a new size, where the group would stretch it
    if (w && (changed.has(c) || (resized && !nestedGroup))) {
      if (await keepChild(pieces, c, w)) {
        changed.delete(c)
        if (!same([c.animation, c.animations], [w.animation, w.animations])) retimed = true
      } else changed.add(c)
    }
    if (w && (nestedGroup || !changed.has(c))) {
      const grp = group()
      const child =
        pieces.length === 1 ? grp.children.find((e) => e.nvId === String(pieces[0])) : undefined
      // the group carries it as it was (also a child that is several shapes)
      if (same(c, w) && sx === sx0 && sy === sy0) {
        previous = pieces
        continue
      }
      /** whether what is in it stays as it is: only its frame may have to move */
      const settled = !changed.has(c) && !(nestedGroup && resized)
      if (child) {
        // where the child's frame now is, in child space: where it was plus its change
        const o = child.transform.offset
        const at = onSlide(o, child.transform.rot)
        // a box as high as its text keeps its height, which the canvas measured with its own fonts
        const measured = fitsText(c) && same(content(c), content(w))
        const placedAs = measured ? { ...c, height: (w.height * sy) / sy0 } : c
        const [box, old] = boxesOf(child, placedAs, w, at)
        const turn = turned(child, box, old)
        const next = inChildSpace(
          {
            x: at.x + emu(box.x - old.x),
            y: at.y + emu(box.y - old.y),
            cx: at.cx + emu(box.width - old.width),
            cy: at.cy + emu(box.height - old.height),
          },
          turn.rot,
        )
        const [sw, sh] = sides(turn.rot, sx, sy)
        // within half a pixel on the slide, the group still puts it there
        const near = (a: number, b: number, s: number) => Math.abs(a - b) * s <= EMU_PER_PX / 2
        const still =
          near(next.x, o.x, sx) &&
          near(next.y, o.y, sy) &&
          near(next.cx, o.cx, sw!) &&
          near(next.cy, o.cy, sh!) &&
          same([box.rotation, box.flipH, box.flipV], [old.rotation, old.flipH, old.flipV])
        if (!still) child.transform = { ...child.transform, offset: whole(next), ...turn }
        const placed =
          still || patchGroupChildXml(grp, child, (xml) => patchElementXfrm(child, xml))
        if (placed && !still) slide().structureDirty = true
        if (placed && settled) {
          previous = pieces
          continue
        }
      }
    }
    // a nested group is saved in place too, inside this one
    if (nestedGroup && w && frame) {
      const nvId = model.nvId!
      const live = inner(nvId)()
      const inPlace = await patchGroup(opened, index, doc, c, w, live, spids, load, notice, books, {
        group: inner(nvId),
        had: frame.offset,
        from: sides(frame.rot ?? 0, sx0, sy0),
        to: sides(live.transform.rot ?? 0, sx, sy),
      })
      if (inPlace) {
        // what it wrote again deeper down has new shape ids, or none
        keepNested(c, false)
        Object.assign(ids, inPlace.ids)
        // the slide's timing is rebuilt for the nested group's own animation too
        if (inPlace.retimed || !same([c.animation, c.animations], [w.animation, w.animations]))
          retimed = true
        previous = pieces
        continue
      }
      // it is scaled as it is
      if (!changed.has(c)) {
        previous = pieces
        continue
      }
    }
    const done = await write(c)
    // what could not be written again stays as it was (a new child is not added)
    if (!done?.spids.length) {
      if (pieces.length) previous = pieces
      continue
    }
    splice(pieces, done.xml, previous, c)
    keepNested(c, false)
    for (const x of done.written) ids[x.el.id] = [x.spid]
    ids[c.id] = done.spids
    previous = done.spids
    retimed ||= hasEffects(c) || hasEffects(w)
  }
  // children that went, with what only they used
  const kept = new Set(now.map((c) => c.id))
  for (const id of before.keys()) if (!kept.has(id)) splice(spids[id]!, '')

  // the group's own name and alternative text, and a nested group's link: the slide's parse has no element for it
  const grp = group()
  if (nested) grp.anchor.originalXml = relabelled(on, grp.anchor.originalXml, el, was)
  else {
    if ((el.name ?? '') !== (was.name ?? ''))
      grp.anchor.originalXml = renamed(grp.anchor.originalXml, el.name)
    grp.anchor.originalXml = withAlt(grp.anchor.originalXml, el, was)
  }
  // a nested group keeps its place (its parent checked it)
  if (!nested) moveFrame(group(), el, was)
  slide().structureDirty = true
  return { ids, retimed }
}
