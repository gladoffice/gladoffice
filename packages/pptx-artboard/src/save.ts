// SPDX-License-Identifier: Apache-2.0
// Saving a deck onto the .pptx it was opened from (docs/spec/pptx-mapping.md, Saving onto
// the original): untouched slides and elements keep their bytes; only what changed is
// rewritten, through the same writers as the export.
import {
  sectionRanges,
  type ArtboardDocument,
  type CanvasElement,
  type Page,
} from '@gladoffice/artboard/model'
import {
  deleteElement,
  deleteSlide,
  elementSpid,
  insertBlankSlide,
  moveSlide,
  openPptx,
  parseMasterPart,
  patchSlideXml,
  reorderElement,
  savePptx,
  setSlideAdvanceTime,
  setSlideHidden,
  setSlideNotes,
  type OpenedPptx,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import {
  background,
  backgroundImage,
  exportPptx,
  loadDataUrl,
  writeElements,
  writeLinks,
  writeTiming,
  animatedOf,
  writeSections,
  writeTransition,
  type ExportNotice,
  type LoadImage,
  type Written,
} from './export'
import type { PptxSource } from './import'
import { writeComments } from './comments'
import { writeTheme } from './theme'
import { writeDefaultShape } from './defaults'
import { writeGuides } from './guides'
import { writeCustomShows } from './custom-shows'
import { emu } from './units'
import {
  canonicalMediaTargetXml,
  patchMediaTimingXml,
  readMediaTiming,
  retargetMediaTiming,
} from './media-timing'

/** The package a deck was opened from, what each page came from, and the deck as loaded. */
export interface PptxBase {
  bytes: Uint8Array
  source: PptxSource
  snapshot: ArtboardDocument
}

/** JSON with sorted keys and no undefined values: equal data gives equal strings. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
            .map((k) => [k, (v as Record<string, unknown>)[k]]),
        )
      : v,
  )
}
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b)

/** A picture changed only in its frame (position, size, rotation), or a group only moved
 * or turned: a resized group scales its children, which the group's frame cannot say. */
const frameOnly = (el: CanvasElement, was: CanvasElement): boolean =>
  ((el.type === 'image' && was.type === 'image') ||
    (el.type === 'group' && el.width === was.width && el.height === was.height)) &&
  same(
    { ...el, x: 0, y: 0, width: 0, height: 0, rotation: 0 },
    { ...was, x: 0, y: 0, width: 0, height: 0, rotation: 0 },
  )

const hasMissingPicture = (el: CanvasElement): boolean =>
  el.type === 'group' ? el.children.some(hasMissingPicture) : el.type === 'image' && !el.src

const findBySpid = (opened: OpenedPptx, index: number, spid: number) =>
  opened.deck.slides[index]!.elements.find((e) => elementSpid(e) === spid)

/** Put slides in page order: sourced slides moved, new pages inserted on the layout of
 * the slide before them, slides no page comes from removed. */
function arrangeSlides(opened: OpenedPptx, doc: ArtboardDocument, base: PptxBase): void {
  doc.pages.forEach((page, k) => {
    const path = base.source.pages[page.id]?.slide
    const current = path ? opened.deck.slides.findIndex((s) => s.path === path) : -1
    if (current >= 0) {
      if (current !== k) moveSlide(opened, current, k)
      return
    }
    insertBlankSlide(opened, Math.max(0, k - 1))
    if (k === 0) moveSlide(opened, 1, 0)
  })
  for (let i = opened.deck.slides.length - 1; i >= doc.pages.length; i--) deleteSlide(opened, i)
}

/** Move the shape with `spid` backwards until it sits right above `below` (or at the back). */
function placeAbove(opened: OpenedPptx, index: number, spid: number, below: number | null) {
  for (let guard = 0; guard < 10_000; guard++) {
    const els = opened.deck.slides[index]!.elements
    const at = els.findIndex((e) => elementSpid(e) === spid)
    const target = below == null ? -1 : els.findIndex((e) => elementSpid(e) === below)
    if (at <= target + 1 || at <= 0) return
    if (!reorderElement(opened.deck.slides[index]!, els[at]!.id, 'backward')) return
  }
}

/**
 * Only the presentation's slide size. The engine's `setSlideSize` also rescales every
 * slide and master, but the document already holds the geometry the user chose
 * (content scaled or not): changed elements are written from it, the rest stay.
 */
function writeSlideSize(opened: OpenedPptx, cx: number, cy: number) {
  const path = 'ppt/presentation.xml'
  const xml = opened.archive.readText(path)
  const tag = xml && /<p:sldSz\b[^>]*?\/?>/.exec(xml)?.[0]
  if (!xml || !tag) return
  const sized = tag
    .replace(/\bcx=["']\d+["']/, `cx="${cx}"`)
    .replace(/\bcy=["']\d+["']/, `cy="${cy}"`)
    // a custom size: PowerPoint names a preset only when the size is that preset's
    .replace(/\s+type=["'][^"']*["']/, '')
  opened.archive.entries.set(path, new TextEncoder().encode(xml.replace(tag, () => sized)))
  opened.deck.size = { cx, cy }
}

/** Write a page that has no slide to keep from scratch, as the export does. */
async function writeNewPage(
  opened: OpenedPptx,
  index: number,
  doc: ArtboardDocument,
  page: Page,
  load: LoadImage,
  notice: ExportNotice[],
): Promise<Written> {
  // a new slide may bring the shapes of the slide it was inserted after: start empty
  for (const el of [...opened.deck.slides[index]!.elements])
    deleteElement(opened, opened.deck.slides[index]!, el.id)
  background(opened, opened.deck.slides[index]!, page.background)
  if (page.backgroundImage)
    await backgroundImage(opened, opened.deck.slides[index]!, page.backgroundImage, load)
  const pages = doc.pages.map((p) => p.id)
  // master graphics stay the master's: the new slide shows them (docs/spec/pptx-mapping.md)
  const own = page.elements.filter((el) => !el.master)
  const written = await writeElements(opened, index, own, load, notice, pages)
  writeLinks(opened, index, doc, written)
  const animated = written.flatMap(({ spid, el }) => animatedOf(spid, el))
  if (animated.length) writeTiming(opened, index, animated, notice)
  if (page.transition) writeTransition(opened, index, page.transition)
  if (page.advanceAfter !== undefined)
    setSlideAdvanceTime(opened.deck.slides[index]!, page.advanceAfter)
  if (page.hidden) setSlideHidden(opened.deck.slides[index]!, true)
  if (page.notes) setSlideNotes(opened, index, page.notes)
  return written
}

export async function savePptxOnto(
  doc: ArtboardDocument,
  base: PptxBase,
  options: { loadImage?: LoadImage } = {},
): Promise<{ bytes: Uint8Array; notice: ExportNotice[]; source: PptxSource }> {
  const load = options.loadImage ?? loadDataUrl
  const notice: ExportNotice[] = []
  const opened = await openPptx(base.bytes)
  // a deck saved with no slides has none to insert new ones after: export afresh
  if (!opened.deck.slides.length) return exportPptx(doc, options)
  arrangeSlides(opened, doc, base)
  // the slide size is the document's, whether or not any page changed with it
  if (doc.width !== base.snapshot.width || doc.height !== base.snapshot.height)
    writeSlideSize(opened, emu(doc.width), emu(doc.height))
  const before = new Map(base.snapshot.pages.map((p) => [p.id, p]))
  const source: PptxSource = { pages: {} }

  for (const [index, page] of doc.pages.entries()) {
    const from = base.source.pages[page.id]
    const old = before.get(page.id)
    const map: PptxSource['pages'][string]['elements'] = {}
    const entry: PptxSource['pages'][string] = {
      slide: opened.deck.slides[index]!.path,
      elements: map,
    }
    source.pages[page.id] = entry
    const comments = (before?: PptxSource['pages'][string]['comments']) => {
      const refs = writeComments(opened, index, page.comments, before)
      if (Object.keys(refs).length) entry.comments = refs
    }

    if (!from || !old) {
      for (const w of await writeNewPage(opened, index, doc, page, load, notice))
        ((map[w.top] ??= []) as number[]).push(w.spid)
      for (const el of page.elements) if (el.master) map[el.id] = 'decoration'
      comments()
      continue
    }
    if (same(page, old)) {
      Object.assign(map, from.elements)
      if (from.comments) entry.comments = from.comments
      continue
    }

    // which elements stay as they are, and which the user changed, added or removed
    const oldById = new Map(old.elements.map((e) => [e.id, e]))
    const originalMedia = new Map(
      readMediaTiming(opened.deck.slides[index]!.bodySuffix, { preserveXml: true }).map((m) => [
        m.spid,
        m,
      ]),
    )
    const kept = new Set<string>()
    for (const el of page.elements) {
      const was = oldById.get(el.id)
      const mapped = from.elements[el.id]
      if (was && mapped && same(el, was)) kept.add(el.id)
      // a picture only moved, resized or turned, or a group only moved or turned, keeps
      // its original (a chart, an OLE object, an SVG keep what they are): its frame is
      // patched in place
      else if (was && Array.isArray(mapped) && mapped.length === 1 && frameOnly(el, was)) {
        const live = findBySpid(opened, index, mapped[0]!)
        if (live) {
          moveFrame(live, el, was)
          kept.add(el.id)
        }
      }
      // an object shown without a picture cannot be written again: its original stays
      // (a move or resize is lost, never the object), and the save says so
      else if (was && Array.isArray(mapped) && hasMissingPicture(el)) {
        kept.add(el.id)
        notice.push({ page: index, kind: 'image-source', element: el.name ?? el.id })
      }
    }
    const decorationsChanged = old.elements.some(
      (e) => from.elements[e.id] === 'decoration' && !kept.has(e.id),
    )
    // remove what changed or went: only shapes the import brought in, never ones it skipped
    const remove = (spids: number[]) => {
      for (const spid of spids) {
        const live = findBySpid(opened, index, spid)
        if (live) {
          const slide = opened.deck.slides[index]!
          if (originalMedia.has(spid))
            slide.bodySuffix = canonicalMediaTargetXml(slide.bodySuffix, spid)
          deleteElement(opened, slide, live.id)
        }
      }
    }
    const onPage = new Set(page.elements.map((e) => e.id))
    for (const el of old.elements) {
      const mapped = from.elements[el.id]
      if (kept.has(el.id) || !Array.isArray(mapped)) continue
      // a changed element's original goes once its new version is written (below)
      if (!onPage.has(el.id)) remove(mapped)
    }
    if (decorationsChanged) {
      // the master's shapes no longer fit: hide them and write the slide's own copies
      const live = opened.deck.slides[index]!
      live.bodyPrefix = live.bodyPrefix.replace(
        /<p:sld\b(?![^>]*showMasterSp)/,
        '<p:sld showMasterSp="0"',
      )
      live.structureDirty = true
    }
    // A new stacking order moves unchanged elements too; otherwise they keep their
    // place among the shapes the import skipped.
    const keptOrder = (ids: string[]) => ids.filter((id) => oldById.has(id) && onPage.has(id))
    const restacked =
      keptOrder(old.elements.map((e) => e.id)).join() !==
      keptOrder(page.elements.map((e) => e.id)).join()
    // write the rest in page order, each right above the element before it
    let replaced = false
    let below: number | null = null
    for (const el of page.elements) {
      const mapped = from.elements[el.id]
      if (kept.has(el.id) && Array.isArray(mapped)) {
        map[el.id] = mapped
        if (restacked)
          for (const spid of mapped) {
            placeAbove(opened, index, spid, below)
            below = spid
          }
        else below = mapped.at(-1) ?? below
        continue
      }
      if (kept.has(el.id)) {
        map[el.id] = mapped!
        if (!decorationsChanged) continue
      }
      const failures = notice.length
      const written = await writeElements(
        opened,
        index,
        [el],
        load,
        notice,
        doc.pages.map((p) => p.id),
      )
      // An incomplete replacement keeps the original, including all group children.
      // Remove any children already written before a picture failed to load.
      if (notice.length > failures && Array.isArray(mapped)) {
        remove(written.map((w) => w.spid))
        map[el.id] = mapped
        below = mapped.at(-1) ?? below
        continue
      }
      if (Array.isArray(mapped) && !kept.has(el.id)) remove(mapped)
      writeLinks(opened, index, doc, written)
      for (const w of written) {
        placeAbove(opened, index, w.spid, below)
        below = w.spid
      }
      map[el.id] = written.map((w) => w.spid)
      replaced = true
    }
    if (
      !same(page.background, old.background) ||
      !same(page.backgroundImage, old.backgroundImage)
    ) {
      background(opened, opened.deck.slides[index]!, page.background)
      if (page.backgroundImage)
        await backgroundImage(opened, opened.deck.slides[index]!, page.backgroundImage, load)
    }
    const animationsChanged = page.elements.some(
      (e) =>
        !same(e.animation, oldById.get(e.id)?.animation) ||
        !same(e.animations, oldById.get(e.id)?.animations),
    )
    if (replaced || animationsChanged) {
      const animated = page.elements.flatMap((e) => {
        const spids = map[e.id]
        return Array.isArray(spids) && spids[0] != null ? animatedOf(spids[0], e) : []
      })
      writeTiming(opened, index, animated, notice)
    }
    // Replacing a clip must not reset unmodeled playback settings such as mute.
    const media = page.elements.flatMap((el) => {
      if (el.type !== 'media') return []
      const before = from.elements[el.id]
      const after = map[el.id]
      const previous = Array.isArray(before) ? originalMedia.get(before[0]!) : undefined
      return previous && previous.kind === el.kind && Array.isArray(after) && after[0] != null
        ? [retargetMediaTiming(previous, after[0], !!el.loop)]
        : []
    })
    const live = opened.deck.slides[index]!
    const timing = patchMediaTimingXml(live.bodySuffix, media)
    if (timing !== live.bodySuffix) {
      live.bodySuffix = timing
      live.structureDirty = true
    }
    if (!same(page.transition, old.transition)) writeTransition(opened, index, page.transition)
    if (page.advanceAfter !== old.advanceAfter)
      setSlideAdvanceTime(opened.deck.slides[index]!, page.advanceAfter ?? null)
    if (!!page.hidden !== !!old.hidden) setSlideHidden(opened.deck.slides[index]!, !!page.hidden)
    if ((page.notes ?? '') !== (old.notes ?? '')) setSlideNotes(opened, index, page.notes ?? '')
    if (!same(page.comments, old.comments)) comments(from.comments)
    else if (from.comments) entry.comments = from.comments
  }
  await writeMasters(opened, doc, base, load, source)
  // sections only when they changed: untouched decks keep presentation.xml as it was
  const shape = (d: ArtboardDocument) =>
    JSON.stringify(sectionRanges(d).map((r) => [r.section.name, r.pages]))
  if (shape(doc) !== shape(base.snapshot)) writeSections(opened, doc)
  // the theme only when it changed: untouched decks keep their theme parts
  if (doc.theme && !same(doc.theme, base.snapshot.theme)) writeTheme(opened, doc.theme)
  if (!same(doc.defaultShape, base.snapshot.defaultShape))
    writeDefaultShape(opened, doc.defaultShape)
  if (!same(doc.guides, base.snapshot.guides)) writeGuides(opened, doc.guides)
  // custom shows point at slides: rewritten when they or the slides changed
  const slideIds = (d: ArtboardDocument) => d.pages.map((p) => p.id).join(' ')
  if (
    (doc.customShows?.length || base.snapshot.customShows?.length) &&
    (!same(doc.customShows, base.snapshot.customShows) || slideIds(doc) !== slideIds(base.snapshot))
  )
    writeCustomShows(opened, doc)
  return { bytes: await savePptx(opened), notice, source }
}

/**
 * Slide Master view's edits that PowerPoint's master and layout parts take back: the
 * background, and the moves, resizes and deletions of their own shapes. The rest reaches
 * PowerPoint through the slides (docs/spec/editors.md, Slide Master view).
 */
async function writeMasters(
  opened: OpenedPptx,
  doc: ArtboardDocument,
  base: PptxBase,
  load: LoadImage,
  source: PptxSource,
): Promise<void> {
  if (!base.source.masters) return
  source.masters = {}
  const before = new Map((base.snapshot.masters ?? []).map((m) => [m.id, m]))
  for (const mp of doc.masters ?? []) {
    const from = base.source.masters[mp.id]
    const old = before.get(mp.id)
    if (!from || !old) continue
    const map: Record<string, number[]> = {}
    source.masters[mp.id] = { part: from.part, elements: map }
    if (same(mp.page, old.page)) {
      Object.assign(map, from.elements)
      continue
    }
    const part = parseMasterPart(opened.archive, from.part)
    if (!part) continue
    const now = new Map(mp.page.elements.map((e) => [e.id, e]))
    for (const was of old.page.elements) {
      const spids = from.elements[was.id] ?? []
      const live = part.elements.find((e) => spids.includes(elementSpid(e) ?? -1))
      const el = now.get(was.id)
      if (!live) continue
      if (!el) {
        deleteElement(opened, part, live.id)
        continue
      }
      map[el.id] = spids
      if (!same(placementOf(el), placementOf(was))) moveFrame(live, el, was)
    }
    if (
      !same(mp.page.background, old.page.background) ||
      !same(mp.page.backgroundImage, old.page.backgroundImage)
    ) {
      background(opened, part, mp.page.background)
      if (mp.page.backgroundImage)
        await backgroundImage(opened, part, mp.page.backgroundImage, load)
    }
    opened.archive.entries.set(from.part, new TextEncoder().encode(patchSlideXml(part)))
  }
}

const placementOf = (e: CanvasElement) => [e.x, e.y, e.width, e.height, e.rotation]

/** Moves a shape's frame in place by the element's change, so whatever its own box adds
 * (and its exact EMU values) stays as it was; the shape's XML is otherwise untouched. */
function moveFrame(live: SlideElement, el: CanvasElement, was: CanvasElement): void {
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
  live.dirtyTransform = true
}
