// SPDX-License-Identifier: Apache-2.0
// Saving onto the original: comparing elements and patching changed ones in place (save.ts).
import type {
  ArtboardDocument,
  CanvasElement,
  GroupElement,
  TextElement,
} from '@gladoffice/artboard/model'
import {
  cleanupSupersededSlideResources,
  cNvPrIdsInXml,
  deleteElement,
  elementSpid,
  escapeXmlAttr,
  escapeXmlText,
  unescapeXml,
  groupChildSlices,
  ommlToText,
  patchedElementXml,
  patchElementXfrm,
  patchGroupChildXml,
  patchSlideXml,
  pruneTimingForSpids,
  setElementConnection,
  setElementLink,
  type GroupElement as PptxGroup,
  type OpenedPptx,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import { linkTarget, writeElements, writeLinks } from './export'
import type { ExportNotice, LoadImage, Written } from './export'
import type { ChartBooks } from './chart'
import { emu, EMU_PER_PX } from './units'
import { canonicalMediaTargetXml } from './media-timing'
import { frameMarkers } from './frame'
import type { PptxBase } from './save-slides'
import { ownIds } from './shape-ids'

/** a text box as high as its text: the canvas measures the height */
const fitsText = (el: Partial<CanvasElement>) => el.type === 'text' && el.autoHeight !== false

/** what the canvas measures or draws, and stores in the element, when the element is shown */
const measured = (el: object, key: string) =>
  key === 'naturalAspect' ||
  (key === 'height' && fitsText(el)) ||
  ((key === 'poster' || key === 'posterOf') && 'posterOf' in el)

/** JSON with sorted keys, no undefined values and nothing the canvas measured: equal data
 * gives equal strings, and showing an element is no edit. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v)
            .filter(([k, x]) => x !== undefined && !measured(v, k))
            .sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : v,
  )
}

export const same = (a: unknown, b: unknown) => canonical(a) === canonical(b)

/** An element apart from its frame and its animations, which are the slide's timing: written
 * again for them, a chart would lose its workbook. */
export const unframed = (el: CanvasElement) => ({
  ...{ ...el, x: 0, y: 0, width: 0, height: 0, rotation: 0 },
  ...{ animation: undefined, animations: undefined },
})

/** An element apart from its name and link too, which an equation box takes in place. */
export const unlabelled = (el: CanvasElement) => ({
  ...unframed(el),
  ...{ name: undefined, link: undefined },
})

/** A picture or chart changed only in its frame (position, size, rotation) or animations, or
 * a group only moved or turned: a resized group scales its children, which the group's frame cannot say;
 * nor can a resized picture cut to a shape say its outline at the new size (a pill's
 * or an arch's round ends stay round, docs/spec/editors.md, Pictures cut to a shape). */
export const frameOnly = (el: CanvasElement, was: CanvasElement): boolean =>
  ((el.type === 'image' &&
    was.type === 'image' &&
    !(el.mask && (el.width !== was.width || el.height !== was.height))) ||
    (el.type === 'group' && el.width === was.width && el.height === was.height) ||
    (el.type === 'chart' && was.type === 'chart') ||
    // a 3D model's block takes the new frame in both branches (docs/spec/pptx-3d.md)
    (el.type === 'model3d' && was.type === 'model3d')) &&
  same(unframed(el), unframed(was))

/** Whether a shape's XML holds a PowerPoint equation, which the model has only a picture of. */
export const hasEquation = (xml: string | undefined): boolean => !!xml && /<m:oMath\b/.test(xml)

/** Whether `xml` holds an embedded or linked object (a workbook, a Word document). */
const hasObject = (xml: string): boolean => /<p:oleObj\b/.test(xml)

/** Says which written elements are copies of an equation's box or an embedded object: a copy
 * has only its picture. */
export function pictureCopies(opened: OpenedPptx, base: PptxBase, notice: ExportNotice[]) {
  const picture = (el: CanvasElement) =>
    el.type === 'image' ? el.src : 'fillImage' in el ? el.fillImage?.src : undefined
  const kinds = new Map<string, 'equation' | 'ole'>()
  for (const { id, elements } of base.snapshot.pages) {
    const from = base.source.pages[id]
    const slide = opened.deck.slides.find((s) => s.path === from?.slide)
    const pictured = new Map<number, 'equation' | 'ole'>()
    const find = (xml: string, spid: number) => {
      if (!hasEquation(xml) && !hasObject(xml)) return
      pictured.set(spid, hasEquation(xml) ? 'equation' : 'ole')
      if (xml.startsWith('<p:grpSp>'))
        for (const child of groupChildSlices(xml)) find(child.xml, Number(child.nvId))
    }
    const xmls = slide?.elements.map((box) => box.anchor.originalXml) ?? []
    if (!xmls.some((xml) => hasEquation(xml) || hasObject(xml))) continue
    ownIds(slide!).forEach((spid, i) => find(xmls[i]!, Number(spid)))
    const walk = (els: CanvasElement[]) => {
      for (const el of els) {
        const kind = pictured.get(
          Number([from!.elements[el.id] ?? from!.children?.[el.id]].flat()[0]),
        )
        const src = picture(el)
        if (kind && src) kinds.set(src, kind)
        if (el.type === 'group') walk(el.children)
      }
    }
    walk(elements)
  }
  return (page: number, written: Written) => {
    for (const { el } of written) {
      const kind = kinds.get(picture(el) ?? '')
      if (kind) notice.push({ page, kind, element: el.name ?? el.id })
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
 * takes its workbook along, ./chart-books). */
export const lostWith = (xml: string): ExportNotice['kind'][] => [
  ...(hasEquation(xml) ? (['equation'] as const) : []),
  ...(hasSmartArt(xml) ? (['smartart'] as const) : []),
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

export const findBySpid = (opened: OpenedPptx, index: number, spid: number) =>
  opened.deck.slides[index]!.elements.find((e) => elementSpid(e) === spid)

/** `xml` with its first shape named `name` */
const renamed = (xml: string, name = ''): string =>
  xml.replace(
    /(<p:cNvPr\b[^>]*?\sname=)("[^"]*"|'[^']*')/,
    (_all, head: string) => `${head}"${escapeXmlAttr(name)}"`,
  )

/** Writes an equation box's new name and link: the engine's in the first branch of its
 * markup-compatibility block, then the same in the other. */
export function labelEquation(
  opened: OpenedPptx,
  index: number,
  spid: number,
  doc: ArtboardDocument,
  [el, was]: [CanvasElement, CanvasElement],
): void {
  const box = () => findBySpid(opened, index, spid)!
  if (!same(el.link, was.link)) setElementLink(opened, index, box().id, linkTarget(doc, el.link))
  const { anchor } = box()
  const slide = opened.deck.slides[index]!
  const before = anchor.originalXml
  const LABEL = /<p:cNvPr(?:\s+[\w:]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*(?:\/>|>[\s\S]*?<\/p:cNvPr>)/g
  const label = renamed(before.match(LABEL)![0], el.name)
  anchor.originalXml = before.replace(LABEL, () => label)
  slide.structureDirty = true
  cleanupSupersededSlideResources(opened, slide, before, patchSlideXml(slide))
}

const runTexts = (el: TextElement): string[][] =>
  el.paragraphs?.map((p) => p.runs.map((r) => r.text)) ?? el.text.split('\n').map((t) => [t])

const untyped = (el: TextElement) => ({
  ...el,
  text: '',
  paragraphs: el.paragraphs?.map((p) => ({ ...p, runs: p.runs.map((r) => ({ ...r, text: '' })) })),
})

/**
 * The original XML `xml` of text element `was` with only the text typed into `el`, and the
 * shape's runs (paragraph `k`, run `j`) that changed: each gets its new `a:t`, and everything
 * else keeps its bytes, what the model
 * does not hold included (letters filled with a picture, effects, the shape id its animation
 * names). A box that grew with its text is the caller's to resize. Null when `el` changed in
 * more than its runs' text, or the shape's runs are not the
 * model's one for one (a break, a field, runs the import joined): the shape is written again
 * (docs/spec/pptx-mapping.md, Saving onto the original).
 */
export function typedTextXml(xml: string, el: CanvasElement, was: CanvasElement) {
  if (el.type !== 'text' || was.type !== 'text' || !same(untyped(el), untyped(was))) return null
  const before = runTexts(was)
  const after = runTexts(el)
  // a box with an equation, beside PowerPoint's picture of it (./equations): the box is typed into
  const choice = xml.split('</mc:Choice>')[0]!
  const own = choice.includes('<a14:m') ? choice : xml
  const body = /<p:txBody\b[\s\S]*<\/p:txBody>/.exec(own)
  if (!body || body[0].lastIndexOf('<p:txBody') > 0) return null
  if (/<a:(?:br|fld)\b|<mc:AlternateContent\b/.test(body[0])) return null
  const paras = [...body[0].matchAll(/<a:p\b[^>]*?(?:\/>|>[\s\S]*?<\/a:p>)/g)]
  if (paras.length !== before.length || after.length !== before.length) return null
  let out = ''
  let done = 0
  const typed: { k: number; j: number; old: string; text: string }[] = []
  for (const [k, para] of paras.entries()) {
    const runs = [...para[0].matchAll(/<a14:m\b[\s\S]*?<\/a14:m>|<a:r[\s>][\s\S]*?<\/a:r>/g)].map(
      (r) => {
        if (r[0].startsWith('<a14:m')) return { text: ommlToText(r[0]), at: -1, end: -1 }
        const t = /<a:t(?:\s[^>]*)?(?:\/>|>([^<]*)<\/a:t>)/.exec(r[0])
        if (!t) return null
        const at = body.index + para.index + r.index + t.index
        return { text: unescapeXml(t[1] ?? ''), at, end: at + t[0].length }
      },
    )
    // the import joins runs that look alike: the shape's runs must still spell the text
    if (runs.some((r) => !r) || runs.map((r) => r!.text).join('') !== before[k]!.join(''))
      return null
    const changed = before[k]!.flatMap((t, j) => (t === after[k]![j] ? [] : [j]))
    if (!changed.length) continue
    if (changed.length !== 1) return null
    const old = before[k]![changed[0]!]!
    const now = after[k]![changed[0]!]!
    const from = before[k]!.slice(0, changed[0]).join('').length
    // the stretch typing replaced in the model's run, between what old and new share
    let p = 0
    while (p < old.length && p < now.length && old[p] === now[p]) p++
    let s = 0
    while (s < old.length - p && s < now.length - p && old.at(-1 - s) === now.at(-1 - s)) s++
    // it goes into the shape's run that holds it, inside the model's run
    const [lo, hi] = [from + p, from + old.length - s]
    let a = 0
    const j = runs.findIndex((r) => {
      const b = a + r!.text.length
      const hit = a <= lo && hi <= b && from <= a && b <= from + old.length
      if (!hit) a = b
      return hit
    })
    if (j < 0) return null
    const run = runs[j]!
    if (run.at < 0) return null
    const text = run.text.slice(0, lo - a) + now.slice(p, now.length - s) + run.text.slice(hi - a)
    out += xml.slice(done, run.at) + `<a:t>${escapeXmlText(text)}</a:t>`
    done = run.end
    typed.push({ k, j, old: run.text, text })
  }
  return done ? { xml: out + xml.slice(done), typed } : null
}

export const placementOf = (e: CanvasElement) => [e.x, e.y, e.width, e.height, e.rotation]

/** the 3D model frame code, loaded by the first save of a deck with a GLB part */
let model3dFrames: typeof import('./model3d') | null = null

/** loads the 3D model frame code for a deck with a GLB part, once */
export async function loadModel3dFrames(opened: OpenedPptx): Promise<void> {
  if (!model3dFrames && [...opened.archive.entries.keys()].some((path) => /\.glb$/i.test(path)))
    model3dFrames = await import('./model3d')
}

/** Moves a shape's frame in place by the element's change, so whatever its own box adds
 * (and its exact EMU values) stays as it was; the shape's XML is otherwise untouched.
 * True when the XML was rewritten here (a 3D model's two branches, docs/spec/pptx-3d.md),
 * so the slide must be written again. */
export function moveFrame(live: SlideElement, el: CanvasElement, was: CanvasElement): boolean {
  const o = live.transform.offset
  live.transform = {
    ...live.transform,
    offset: {
      x: o.x + emu(el.x - was.x),
      y: o.y + emu(el.y - was.y),
      cx: Math.max(1, o.cx + emu(el.width - was.width)),
      cy: Math.max(1, o.cy + emu(el.height - was.height)),
    },
    rot: (live.transform.rot ?? 0) + Math.round((el.rotation - was.rotation) * 60000),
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

/** An element apart from its place, size and turn; a group's children relative to its
 * box, so a group scaled with its children has the same content. */
function content(el: CanvasElement): unknown {
  const own = { ...el, x: 0, y: 0, width: 0, height: 0, rotation: 0 }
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
function unflip(c: CanvasElement, w: number, h: number, flipH: boolean, flipV: boolean) {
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

/** A group's opacity as Export writes it: PowerPoint has none for a group, so it goes
 * into the shapes in it; kept pictures and text keep their XML and do not fade. */
function faded(c: CanvasElement, opacity: number): CanvasElement {
  if (opacity === 1) return c
  if (c.type === 'shape') return { ...c, opacity: c.opacity * opacity }
  if (c.type === 'group') return { ...c, children: c.children.map((x) => faded(x, opacity)) }
  return c
}

/** A group's own properties that are written on it in place. */
const ownChanges = (g: GroupElement) =>
  content({
    ...g,
    children: [],
    name: undefined,
    link: undefined,
    animation: undefined,
    animations: undefined,
    opacity: 1,
    // not written to a .pptx at all
    locked: undefined,
    role: undefined,
    section: undefined,
  })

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
 * Returns each child's shape ids in the group, and whether any child was written again,
 * or null when the group has to be written again as a whole: it has no child space or
 * no children, other own properties changed, its kept children changed order, or a
 * video or sound in a nested group changed. A nested group that keeps its place is saved
 * the same way, inside its parent (`nested`).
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
  /** a group nested in a kept group: its XML in its parent group, and how much slide one
   * unit of the parent's child space is */
  nested?: { group: () => PptxGroup; sx: number; sy: number },
): Promise<{ ids: Record<string, number[]>; written: boolean } | null> {
  const ch = live.childOffset
  const spid = elementSpid(live)
  if (!ch || spid == null || !el.children.length) return null
  if (!same(ownChanges(el), ownChanges(was))) return null
  // the children as the group's XML has them: unmirrored, with the group's opacity
  const { flipH = false, flipV = false } = live.transform
  const inSpace = (g: GroupElement) =>
    g.children.map((c) => faded(unflip(c, g.width, g.height, flipH, flipV), g.opacity))
  const now = inSpace(el)
  const before = new Map(inSpace(was).map((c) => [c.id, c]))
  const inGroup = new Set(groupChildSlices(live.anchor.originalXml).map((s) => Number(s.nvId)))
  for (const id of before.keys())
    if (!spids[id]?.length || !spids[id]!.every((x) => inGroup.has(x))) return null
  const stay = now.filter((c) => before.has(c.id)).map((c) => c.id)
  if (stay.join() !== [...before.keys()].filter((id) => stay.includes(id)).join()) return null
  const changed = new Set(
    now.filter((c) => !before.has(c.id) || !same(content(c), content(before.get(c.id)!))),
  )
  if ([...changed].some((c) => c.type === 'group' && hasMedia(c))) return null
  // setElementLink writes on a slide's top-level shape only
  if (nested && !same(el.link, was.link)) return null

  // the group's link: written first, as it parses the slide again
  if (!same(el.link, was.link))
    setElementLink(opened, index, findBySpid(opened, index, spid)!.id, linkTarget(doc, el.link))
  // how much slide one unit of the group's child space is, before and after
  const g = live.transform.offset
  const scale = (ext: number, chExt: number) => (chExt > 0 ? ext / chExt : 1)
  const [ox, oy] = nested ? [nested.sx, nested.sy] : [1, 1]
  const sx0 = scale(g.cx, ch.cx) * ox
  const sy0 = scale(g.cy, ch.cy) * oy
  const sx = scale(Math.max(1, g.cx + emu(el.width - was.width)), ch.cx) * ox
  const sy = scale(Math.max(1, g.cy + emu(el.height - was.height)), ch.cy) * oy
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
  const splice = (old: number[], xml: string, after: number[] = []) => {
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
      for (const kind of lostWith(removed))
        notice.push({ page: index, kind, element: el.name ?? el.id })
    cleanupSupersededSlideResources(opened, slide(), removed, patchSlideXml(slide()))
    const ids = cNvPrIdsInXml(removed)
    // a clip's timing node is found by its exact spelling (as on the slide)
    for (const id of ids) slide().bodySuffix = canonicalMediaTargetXml(slide().bodySuffix, id)
    pruneTimingForSpids(slide(), ids)
  }
  /** a child written as on a slide the size of the group's box, moved into its child space */
  const write = async (c: CanvasElement): Promise<{ xml: string; spids: number[] } | null> => {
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
    const pages = doc.pages.map((p) => p.id)
    const written = await writeElements(opened, index, [c], load, notice, pages, undefined, books)
    // a picture that does not load leaves nothing written
    if (notWritten(notice, failures)) {
      for (const x of written) deleteElement(opened, slide(), findBySpid(opened, index, x.spid)!.id)
      return null
    }
    writeLinks(opened, index, doc, written)
    // a connector written again keeps its glue to the group's other children (the import
    // glues top-level shapes only); its glue to shapes outside the group is written once
    // the page is (rebindConnectors)
    const glue = c.type === 'line' ? childGlue(c, ids, spids, group().anchor.originalXml) : null
    let xml = ''
    for (const x of written) {
      if (glue) {
        const line = findBySpid(opened, index, x.spid)
        if (line) setElementConnection(slide(), line.id, glue)
      }
      const a = findBySpid(opened, index, x.spid)!
      const o = a.transform.offset
      a.transform = {
        ...a.transform,
        offset: {
          x: Math.round(ch.x + o.x / sx),
          y: Math.round(ch.y + o.y / sy),
          cx: Math.max(1, Math.round(o.cx / sx)),
          cy: Math.max(1, Math.round(o.cy / sy)),
        },
      }
      a.dirtyTransform = true
      xml += patchedElementXml(a)
      slide().elements.splice(slide().elements.indexOf(a), 1)
    }
    return { xml, spids: written.map((x) => x.spid) }
  }

  const ids: Record<string, number[]> = {}
  let rewritten = false
  let previous: number[] = []
  for (const c of now) {
    const w = before.get(c.id)
    const pieces = w ? spids[c.id]! : []
    if (pieces.length) ids[c.id] = pieces
    // a nested group's children keep their shape ids unless it is written again (below)
    if (w) keepNested(c, true)
    if (w && !changed.has(c)) {
      const grp = group()
      const child =
        pieces.length === 1 ? grp.children.find((e) => e.nvId === String(pieces[0])) : undefined
      // the group carries it as it was (also a child that is several shapes)
      if (same(c, w) && sx === sx0 && sy === sy0) {
        previous = pieces
        continue
      }
      if (child) {
        // where the child's frame now is, in child space: where it was plus its change
        const o = child.transform.offset
        const next = {
          x: ch.x + ((o.x - ch.x) * sx0 + emu(c.x - w.x)) / sx,
          y: ch.y + ((o.y - ch.y) * sy0 + emu(c.y - w.y)) / sy,
          cx: (o.cx * sx0 + emu(c.width - w.width)) / sx,
          cy: (o.cy * sy0 + emu(c.height - w.height)) / sy,
        }
        // within half a pixel on the slide, the group still puts it there
        const near = (a: number, b: number, s: number) => Math.abs(a - b) * s <= EMU_PER_PX / 2
        if (
          near(next.x, o.x, sx) &&
          near(next.y, o.y, sy) &&
          near(next.cx, o.cx, sx) &&
          near(next.cy, o.cy, sy) &&
          c.rotation === w.rotation
        ) {
          previous = pieces
          continue
        }
        child.transform = {
          ...child.transform,
          offset: {
            x: Math.round(next.x),
            y: Math.round(next.y),
            cx: Math.max(1, Math.round(next.cx)),
            cy: Math.max(1, Math.round(next.cy)),
          },
          rot: (child.transform.rot ?? 0) + Math.round((c.rotation - w.rotation) * 60000),
        }
        if (patchGroupChildXml(grp, child, (xml) => patchElementXfrm(child, xml))) {
          slide().structureDirty = true
          previous = pieces
          continue
        }
      }
    }
    // a nested group in its place: saved in place too, inside this one
    const model =
      pieces.length === 1 ? group().children.find((e) => e.nvId === String(pieces[0])) : undefined
    if (
      w?.type === 'group' &&
      c.type === 'group' &&
      model?.type === 'group' &&
      sx === sx0 &&
      sy === sy0 &&
      // a turned group in an unevenly scaled one swaps its scale axes: written again
      (!model.transform.rot || sx === sy) &&
      same(placementOf(c), placementOf(w))
    ) {
      const nvId = model.nvId!
      const inPlace = await patchGroup(
        opened,
        index,
        doc,
        c,
        w,
        inner(nvId)(),
        spids,
        load,
        notice,
        books,
        {
          group: inner(nvId),
          sx,
          sy,
        },
      )
      if (inPlace) {
        // what it wrote again deeper down has new shape ids, or none
        keepNested(c, false)
        Object.assign(ids, inPlace.ids)
        // the slide's timing is rebuilt for the nested group's own animation too
        if (inPlace.written || !same([c.animation, c.animations], [w.animation, w.animations]))
          rewritten = true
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
    splice(pieces, done.xml, previous)
    ids[c.id] = done.spids
    keepNested(c, false)
    previous = done.spids
    rewritten = true
  }
  // children that went, with what only they used
  const kept = new Set(now.map((c) => c.id))
  for (const id of before.keys()) if (!kept.has(id)) splice(spids[id]!, '')

  // the group's own name
  if ((el.name ?? '') !== (was.name ?? '')) {
    const grp = group()
    grp.anchor.originalXml = renamed(grp.anchor.originalXml, el.name)
    slide().structureDirty = true
  }
  // a nested group keeps its place (its parent checked it)
  if (!nested) moveFrame(group(), el, was)
  slide().structureDirty = true
  return { ids, written: rewritten }
}
