// SPDX-License-Identifier: Apache-2.0
// Saving onto the original: what Slide Master view changed goes into the master and layout
// parts, and the slides are left to them (docs/spec/pptx-mapping.md, Saving a Slide Master edit).
import {
  hidesGraphics,
  inheritedBackground,
  isFooterBox,
  layoutGraphics,
  masterGraphicsFor,
  masterOf,
  type ArtboardDocument,
  type CanvasElement,
  type MasterPage,
  type Page,
} from '@gladoffice/artboard/model'
import {
  appendRawElements,
  deleteElement,
  elementSpid,
  escapeXmlAttr,
  patchedElementXml,
  patchSlideXml,
  type OpenedPptx,
} from '@gladoffice/pptx-engine'
import type { ChartBooks } from './chart'
import {
  background,
  backgroundImage,
  writeElements,
  writeLinks,
  type ExportNotice,
  type LoadImage,
  type Written,
} from './export'
import type { PptxSource } from './import'
import { ownBackground } from './import-fill'
import { hideInPlace } from './hidden'
import { isPlaceholder, put } from './masters-export'
import { canonical, graphic, same, unframed } from './save-compare'
import {
  findBySpid,
  fromFrame,
  hasMissingPicture,
  moveFrame,
  notWritten,
  patchGroup,
  placementOf,
} from './save-elements'
import { keepXml, tidy } from './save-in-place'
import { glueShapes, grouping, placeAbove, type PptxBase } from './save-slides'
import { masterOfOwnIds, renumbered } from './shape-ids'

type MasterSource = NonNullable<PptxSource['masters']>
type Backdrop = Pick<Page, 'background' | 'backgroundImage'>

/** the layouts whose shapes this save changed: what each draws on its slides from now on */
export type Redrawn = ReadonlyMap<string, string>

/** graphics as compared with a page's copies of them */
const drawnKey = (els: CanvasElement[]) =>
  canonical(els.map((el) => graphic({ ...el, master: true })))

const backdrop = (p: Backdrop) => [p.background, p.backgroundImage]

/** A master or layout part with another name. */
export const named = (xml: string, name: string): string =>
  // the start tag by its quoted attributes (a raw `>` may stand in one); a function, so a
  // name with `$&` or `$1` stays literal
  xml.replace(
    /<p:cSld\b(?:\s+[\w:]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*>/,
    () => `<p:cSld name="${escapeXmlAttr(name)}">`,
  )

/**
 * The changed master and layout parts, written but not yet in the package: until `commit`, the
 * slides are read with the parts as they were opened, or a box that takes its place from its
 * layout would be moved twice.
 */
export async function stageMasters(
  opened: OpenedPptx,
  doc: ArtboardDocument,
  base: PptxBase,
  load: LoadImage,
  notice: ExportNotice[],
  books: ChartBooks,
): Promise<{ redrawn: Redrawn; commit: (source: PptxSource) => void }> {
  const known = base.source.masters
  const masters: MasterSource = {}
  const parts = new Map<string, string>()
  for (const mp of known ? (doc.masters ?? []) : []) {
    const from = known![mp.id]
    const old = base.snapshot.masters?.find((m) => m.id === mp.id)
    if (!from || !old) continue
    masters[mp.id] = from
    const opening = opened.archive.readText(from.part)
    if (!opening || same({ ...mp, layout: '' }, { ...old, layout: '' })) continue
    const own: ExportNotice[] = []
    const done = await writePart(opened, doc, mp, old, from, load, own, books)
    if (!done) continue
    // said of the first slide that shows it
    const page = doc.pages.findIndex((p) => {
      const lp = doc.masters!.find((m) => m.kind === 'layout' && m.layout === p.layout)
      return lp === mp || masterOf(doc.masters!, lp) === mp
    })
    notice.push(...own.map((n) => ({ ...n, page: Math.max(0, page) })))
    masters[mp.id] = done.source
    parts.set(from.part, done.xml)
    put(opened, from.part, opening)
  }
  const redrawn = new Map<string, string>()
  const now = doc.masters ?? []
  const then = base.snapshot.masters ?? []
  for (const lp of now) {
    if (lp.kind !== 'layout' || !lp.layout) continue
    const drew = layoutGraphics(
      then,
      then.find((m) => m.layout === lp.layout),
    )
    const draws = layoutGraphics(now, lp)
    if (drawnKey(drew) !== drawnKey(draws)) redrawn.set(lp.layout, drawnKey(draws))
  }
  return {
    redrawn,
    commit(source) {
      if (known) source.masters = masters
      for (const [part, xml] of parts) put(opened, part, xml)
    },
  }
}

/** One master or layout with what changed of it. A shape that cannot be written keeps its original,
 * where the page has it now. */
async function writePart(
  opened: OpenedPptx,
  doc: ArtboardDocument,
  mp: MasterPage,
  old: MasterPage,
  from: MasterSource[string],
  load: LoadImage,
  notice: ExportNotice[],
  books: ChartBooks,
): Promise<{ xml: string; source: MasterSource[string] } | null> {
  const part = masterOfOwnIds(opened.archive, from.part)
  if (!part) return null
  // the slide writers write onto a slide of the deck: the part stands there meanwhile
  const at = opened.deck.slides.push(part) - 1
  const slide = () => opened.deck.slides[at]!
  const now = new Map(mp.page.elements.map((e) => [e.id, e]))
  const ids = { ...from.elements }
  let children = { ...from.children }
  let before = old.page.elements

  // a shape an earlier save took out is put back as the file had it, with another number when
  // that has gone to a shape made since
  const gone = { ...from.gone }
  for (const id of Object.keys(gone).filter((id) => now.has(id))) {
    const { el, xml, above } = gone[id]!
    delete gone[id]
    const back = renumbered(slide(), xml)
    appendRawElements(opened, at, [back.xml])
    for (const child of grouping([el]).members)
      if (children[child]) children[child] = children[child].map((n) => back.now.get(n) ?? n)
    const spid = elementSpid(slide().elements.at(-1)!)!
    ids[id] = [spid]
    // between the shapes the page has round it, and the ones the import skipped
    const below = mp.page.elements.slice(0, mp.page.elements.indexOf(now.get(id)!)).reverse()
    const last = below.find((e) => before.some((b) => b.id === e.id))?.id
    const place = before.findIndex((b) => b.id === last) + 1
    before = [...before.slice(0, place), el, ...before.slice(place)]
    const known = above !== undefined && findBySpid(opened, at, above)
    placeAbove(opened, at, spid, known ? above : (ids[last ?? '']?.at(-1) ?? null))
  }

  before = hideInPlace(slide(), mp.page.elements, before, { elements: ids, children })
  const byId = new Map(before.map((e) => [e.id, e]))
  const stack = slide().elements.map(elementSpid)
  for (const was of before) {
    if (now.has(was.id)) continue
    for (const spid of ids[was.id] ?? []) {
      const live = findBySpid(opened, at, spid)
      if (!live) continue
      const xml = patchedElementXml(live)
      // what names other parts goes with them; an undo writes it from the page
      if (ids[was.id]!.length === 1 && !/\sr:\w+=/.test(xml)) {
        const above = stack[stack.indexOf(spid) - 1]
        gone[was.id] = { el: was, xml, ...(above != null ? { above } : {}) }
      }
      deleteElement(opened, slide(), live.id)
    }
    delete ids[was.id]
  }

  const rewritten: Written = []
  const on = { opened, index: at, load, pages: doc.pages.map((p) => p.id), notice, books }
  /** writes the change of a shape into it; false when it has to be written anew */
  const keep = async (el: CanvasElement, was: CanvasElement, spid: number) => {
    const live = findBySpid(opened, at, spid)
    if (!live) return false
    if (isPlaceholder(el) || isFooterBox(el)) {
      // their text and its look reach PowerPoint through the slides
      if (!same(placementOf(el), placementOf(was))) moveFrame(live, el, was)
      return true
    }
    const xml = live.anchor.originalXml
    const kept = await keepXml(on, xml, el, was)
    if (kept !== null) {
      live.anchor.originalXml = kept
      slide().structureDirty = true
      moveFrame(live, el, was)
      return true
    }
    if (el.type !== 'group' || was.type !== 'group' || live.type !== 'group') return false
    const group = await patchGroup(opened, at, doc, el, was, live, children, load, notice, books)
    if (group) children = { ...children, ...group.ids }
    return !!group
  }
  const order = (els: CanvasElement[]) => els.flatMap((e) => (byId.has(e.id) ? [e.id] : [])).join()
  const moved = order(mp.page.elements) !== order(before.filter((e) => now.has(e.id)))
  let below: number | null = null
  const place = (spids: number[], move: boolean) => {
    for (const spid of spids) {
      if (move) placeAbove(opened, at, spid, below)
      below = spid
    }
  }
  for (const el of mp.page.elements) {
    const was = byId.get(el.id)
    const had = ids[el.id] ?? []
    if (was && (same(el, was) || (had.length === 1 && (await keep(el, was, had[0]!))))) {
      place(had, moved)
      continue
    }
    if (isPlaceholder(el) || isFooterBox(el)) continue
    const live = had.length === 1 ? findBySpid(opened, at, had[0]!) : undefined
    const stays = () => {
      if (was && live) moveFrame(live, el, was)
      place(had, moved)
    }
    // a picture the page could never show is not taken for one the user took out
    if (live && hasMissingPicture(el) && !fromFrame(el, live.anchor.originalXml, had)) {
      notice.push({ page: 0, kind: 'image-source', element: el.name ?? el.id })
      stays()
      continue
    }
    const failures = notice.length
    const written = await writeElements(opened, at, [el], load, notice, on.pages, undefined, books)
    const failed = notWritten(notice, failures)
    const drop = failed ? written.map((w) => w.spid) : had
    for (const spid of drop) {
      const live = findBySpid(opened, at, spid)
      if (live) deleteElement(opened, slide(), live.id)
    }
    if (failed) {
      stays()
      continue
    }
    writeLinks(opened, at, on.pages, written)
    rewritten.push(...written)
    for (const w of written) if (w.el.id !== w.top) children[w.el.id] = [w.spid]
    place((ids[el.id] = written.flatMap((w) => (w.inGroup ? [] : [w.spid]))), true)
  }
  glueShapes(slide(), mp.page, from, ids, children, rewritten)

  if (mp.kind === 'master' || mp.ownBackground) {
    if (!same(backdrop(mp.page), backdrop(old.page)) || !mp.ownBackground !== !old.ownBackground) {
      background(opened, slide(), mp.page.background)
      if (mp.page.backgroundImage)
        await backgroundImage(opened, slide(), mp.page.backgroundImage, load)
    }
  } else if (old.ownBackground) {
    let own = ''
    slide().bodyPrefix = slide().bodyPrefix.replace(/<p:bg>[\s\S]*?<\/p:bg>/, (bg) => {
      own = bg
      return ''
    })
    slide().structureDirty = true
    tidy(opened, at, own)
  }
  const [done] = opened.deck.slides.splice(at, 1)
  const xml = patchSlideXml(done!)
  return {
    // a renamed layout (the agent's renameLayout)
    xml: mp.name === old.name ? xml : named(xml, mp.name),
    source: {
      part: from.part,
      elements: ids,
      ...(Object.keys(children).length ? { children } : {}),
      ...(Object.keys(gone).length ? { gone } : {}),
    },
  }
}

/**
 * Whether the layout of slide `index` draws the page's master graphics: what it draws from this
 * save on, when that changed; else what the master draws on a slide of the original on that
 * layout (with none, the shapes of the master and layout pages as opened, as New Slide gives
 * them). A slide pasted from another deck (Keep Source Formatting), or one whose graphics were
 * hidden, does not fit.
 */
export function mastersFit(
  opened: OpenedPptx,
  index: number,
  doc: ArtboardDocument,
  page: Page,
  base: PptxBase,
  redrawn: Redrawn,
): boolean {
  const slide = opened.deck.slides[index]!
  const layout = slide.layoutPath ?? ''
  if (redrawn.has(layout))
    return (
      redrawn.get(layout) === drawnKey(page.elements.filter((e) => e.master && !isFooterBox(e)))
    )
  // a date, footer or number box is where the master has it now
  const key = (p: Page, drawn: (el: CanvasElement) => boolean) =>
    canonical(
      p.elements
        .filter((el) => el.master && drawn(el))
        .map((el) => graphic(isFooterBox(el) ? unframed(el) : el)),
    )
  const want = key(page, () => true)
  const layoutNow = new Map(doc.pages.map((p) => [p.id, p.layout]))
  let compared = false
  for (const p of base.snapshot.pages) {
    // a slide this save moves to another layout does not show what that layout draws
    if (layoutNow.get(p.id) !== p.layout) continue
    const from = base.source.pages[p.id]
    const other = from && opened.deck.slides.find((s) => s.path === from.slide)
    // (one shown again in this save says nothing: its copies were hidden)
    if (!other || other.masterSpHidden || hidesGraphics(p)) continue
    if (other.layoutPath !== slide.layoutPath) continue
    // what the master draws there (a graphic a save wrote onto the slide is the slide's)
    if (key(p, (el) => from.elements[el.id] === 'decoration') === want) return true
    compared = true
  }
  if (compared) return false
  // no slide on this layout to compare with: what the master and the layout draw, as the
  // deck was opened (Slide Master view's pages); else no graphics fit a layout that has none
  const drawn = masterGraphicsFor({ ...base.snapshot, pages: [] }, layout)
  if (drawn) return canonical(drawn.map(graphic)) === want
  return want === '[]' && !slide.decorations?.length
}

/** The page's background on slide `index`, when it is not what the slide has: a slide without
 * one of its own shows its layout's or master's. */
export async function writeBackground(
  opened: OpenedPptx,
  index: number,
  doc: ArtboardDocument,
  page: Page,
  old: Page,
  base: PptxBase,
  load: LoadImage,
): Promise<void> {
  const slide = opened.deck.slides[index]!
  const inherited =
    !ownBackground(slide.bodyPrefix) &&
    page.layout === slide.layoutPath &&
    inheritedBackground(doc.masters ?? [], page.layout)
  const unchanged = same(backdrop(page), backdrop(old))
  if (inherited) {
    if (same(backdrop(page), backdrop(inherited))) return
    if (unchanged && same(inherited, inheritedBackground(base.snapshot.masters ?? [], old.layout)))
      return
  } else if (unchanged) return
  background(opened, slide, page.background)
  if (page.backgroundImage) await backgroundImage(opened, slide, page.backgroundImage, load)
}
