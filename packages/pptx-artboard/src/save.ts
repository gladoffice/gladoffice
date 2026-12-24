// SPDX-License-Identifier: Apache-2.0
// Saving a deck onto the .pptx it was opened from (docs/spec/pptx-mapping.md, Saving onto
// the original): untouched slides and elements keep their bytes; only what changed is
// rewritten, through the same writers as the export.
import {
  effectsOf,
  pageContext,
  sectionRanges,
  type ArtboardDocument,
  type CanvasElement,
  type GroupElement,
} from '@gladoffice/artboard/model'
import {
  deleteElement,
  elementSpid,
  cNvPrIdsInXml,
  getSlideAnimations,
  listSlideLayouts,
  openPptx,
  patchSlideXml,
  reparseDeck,
  setSlideAdvanceTime,
  setSlideHidden,
  setSlideNotes,
  setSlideBgGraphicsHidden,
} from '@gladoffice/pptx-engine'
import {
  background,
  backgroundImage,
  exportPptx,
  glue,
  loadDataUrl,
  writeElements,
  writeLinks,
  writeTiming,
  animatedOf,
  cameraAnimated,
  writeSections,
  writeTransition,
  type ExportNotice,
  type LoadImage,
  type Written,
} from './export'
import { dropOldContentFrom } from '@gladoffice/ooxml-repair/old-content'
import type { PptxSource } from './import'
import { nearestEffect } from './nearest-effect'
import { asMain, holdSequences, releaseSequences, triggerIds, triggerSequences } from './triggers'
import { writeComments } from './comments'
import { hideInPlace, packPptx, slideWithHidden } from './hidden'
import { slideOfOwnIds } from './shape-ids'
import { writeTheme } from './theme'
import { writeDefaultShape } from './defaults'
import { writeGuides } from './guides'
import { writeCustomShows } from './custom-shows'
import { writeShowAnimation, writeShowLoop } from './show-props'
import { emu } from './units'
import { holdsDiagram, lostOutlines } from './export-smartart'
import {
  deletedLayouts,
  knownParts,
  onParts,
  removeDeletedLayouts,
  writeAddedLayouts,
} from './save-layouts'
import {
  canonicalMediaTargetXml,
  normalizedTimingXml,
  patchMediaTimingXml,
  readMediaTiming,
  retargetMediaTiming,
} from './media-timing'
import {
  type PptxBase,
  arrangeSlides,
  fromLayout,
  linkedTo,
  mastersFit,
  placeAbove,
  placeholderSlots,
  rebindConnectors,
  relinkLayout,
  seedSlide,
  writeMasters,
  writeNewPage,
  writeSlideSize,
} from './save-slides'
import {
  equationCopies,
  findBySpid,
  frameOnly,
  fromFrame,
  hasEquation,
  hasMissingPicture,
  hasSmartArt,
  hasWorkbook,
  labelEquation,
  loadModel3dFrames,
  moveFrame,
  patchGroup,
  same,
  typedTextXml,
  unlabelled,
} from './save-elements'

export { type PptxBase } from './save-slides'

export async function savePptxOnto(
  doc: ArtboardDocument,
  base: PptxBase,
  options: { loadImage?: LoadImage } = {},
): Promise<{ bytes: Uint8Array; notice: ExportNotice[]; source: PptxSource }> {
  const load = options.loadImage ?? loadDataUrl
  const notice: ExportNotice[] = []
  let opened = await openPptx(base.bytes)
  // a deck saved with no slides has none to insert new ones after; without a layout to seed
  // one on, it exports afresh. Unedited, it stays as it was: the blank page the editor
  // shows for it is not a slide of the file
  if (!opened.deck.slides.length) {
    if (same(doc, base.snapshot)) return { bytes: base.bytes, notice, source: base.source }
    if (!seedSlide(opened)) return exportPptx(doc, options)
    opened = reparseDeck(opened)
  }
  // a PowerPoint 365 3D model keeps its own frame; its code loads only for a deck with a
  // GLB part (scene3d-embed.md, Budgets)
  await loadModel3dFrames(opened)
  // a layout the agent added is a part of the package first, so slides can go on it; from
  // here on every layout id is the part it is saved as
  const layoutParts = await writeAddedLayouts(opened, doc, base, load, notice)
  doc = onParts(doc, layoutParts.parts)
  // and is in the file as the deck has it, so a new slide on it leaves it what it draws
  const snapshot = onParts(base.snapshot, knownParts(base.snapshot, base))
  const fresh = (doc.masters ?? []).filter((m) => layoutParts.added[m.id])
  base = {
    ...base,
    snapshot: fresh.length
      ? { ...snapshot, masters: [...(snapshot.masters ?? []), ...fresh] }
      : snapshot,
  }
  // a layout the deck deleted takes no slide, not even a page that follows the one before
  const gone = deletedLayouts(doc, base)
  const layouts = new Set(
    listSlideLayouts(opened.archive)
      .map((l) => l.path)
      .filter((path) => !gone.has(path)),
  )
  const copiedEquations = equationCopies(opened, base, notice)
  const copies = arrangeSlides(opened, doc, base, layouts)
  // the slide size is the document's, whether or not any page changed with it
  if (doc.width !== base.snapshot.width || doc.height !== base.snapshot.height)
    writeSlideSize(opened, emu(doc.width), emu(doc.height))
  const before = new Map(base.snapshot.pages.map((p) => [p.id, p]))
  const source: PptxSource = { pages: {} }
  // The original has no link to a page it has not got: one that is there now (its deletion
  // undone after a save) makes the element differ, one that is in neither does not.
  const inOriginal = new Set(before.keys())
  const known = new Set([...inOriginal, ...doc.pages.map((p) => p.id)])

  for (const [index, raw] of doc.pages.entries()) {
    const page = linkedTo(raw, known)
    const from = base.source.pages[page.id] ?? copies.get(page.id)?.from
    const asOpened = linkedTo(before.get(page.id) ?? copies.get(page.id)?.old, inOriginal)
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

    if (!from || !asOpened) {
      const { written, fits } = await writeNewPage(opened, index, doc, page, base, load, notice)
      copiedEquations(index, written)
      const { members } = grouping(page.elements)
      const children: Record<string, number[]> = {}
      for (const w of written) {
        ;((map[w.top] ??= []) as number[]).push(w.spid)
        if (members.has(w.el.id)) children[w.el.id] = [w.spid]
      }
      if (Object.keys(children).length) entry.children = children
      entry.triggers = triggerIds(opened.deck.slides[index]!)
      if (fits) for (const el of page.elements) if (el.master) map[el.id] = 'decoration'
      comments()
      continue
    }
    if (same(page, asOpened)) {
      Object.assign(map, from.elements)
      if (from.children) entry.children = from.children
      if (from.triggers) entry.triggers = from.triggers
      if (from.comments) entry.comments = from.comments
      continue
    }
    // `from` names its shapes by the ids the import gave them
    slideOfOwnIds(opened, index)
    slideWithHidden(opened, index)
    const old = {
      ...asOpened,
      elements: hideInPlace(opened.deck.slides[index]!, page.elements, asOpened.elements, from),
    }

    // which elements stay as they are, and which the user changed, added or removed
    const oldById = new Map(old.elements.map((e) => [e.id, e]))
    const originalMedia = new Map(
      readMediaTiming(opened.deck.slides[index]!.bodySuffix, { preserveXml: true }).map((m) => [
        m.spid,
        m,
      ]),
    )
    // read before a shape written again takes its effects out of the timing
    const slide = opened.deck.slides[index]!
    const timed = { ...slide, bodySuffix: normalizedTimingXml(slide.bodySuffix) }
    const was = { body: slide.bodySuffix, ours: from.triggers ?? [] }
    const sequences = triggerSequences(timed.bodySuffix).filter((s) => was.ours.includes(s.id))
    const inexact = [timed, ...sequences.map((s) => asMain(slide, s))]
      .flatMap(getSlideAnimations)
      .flatMap((a) => {
        const effect = nearestEffect(a)
        return effect ? [{ spid: a.spid, effect }] : []
      })
    // the sequences we cannot say stay as they are, whatever is written below
    holdSequences(slide, was.ours)
    // Change Layout: the slide goes on the page's new layout, and its placeholders that
    // would take their look or place from it are written again as the page has them
    const relaid =
      !!page.layout &&
      page.layout !== old.layout &&
      layouts.has(page.layout) &&
      relinkLayout(opened, index, page.layout)
    const onLayout = new Set(
      relaid ? opened.deck.slides[index]!.elements.filter(fromLayout).map(elementSpid) : [],
    )
    // a placeholder written again on a slide on the page's layout is that layout's
    const slots =
      opened.deck.slides[index]!.layoutPath === page.layout
        ? placeholderSlots(opened, index, page)
        : undefined
    const stays = (mapped: PptxSource['pages'][string]['elements'][string] | undefined) =>
      !Array.isArray(mapped) || !mapped.some((spid) => onLayout.has(spid))
    const kept = new Set<string>()
    /** the children of kept groups: their shape ids in the group */
    const children: Record<string, number[]> = {}
    const patched = new Set<string>()
    let replaced = false
    const keepGroup = async (el: GroupElement, was: GroupElement, spid: number) => {
      const live = findBySpid(opened, index, spid)
      const done =
        live?.type === 'group' &&
        (await patchGroup(opened, index, doc, el, was, live, from.children ?? {}, load, notice))
      if (!done) return false
      Object.assign(children, done.ids)
      // a child written again has a new shape id: the timing follows it
      if (done.written) replaced = true
      return true
    }
    const typed = (el: CanvasElement, was: CanvasElement, spid: number) => {
      const live = findBySpid(opened, index, spid)
      const done = live && typedTextXml(live.anchor.originalXml, el, was)
      if (!done) return false
      // the parsed runs say which glyphs an embedded font subset must keep: they get the text too
      const paras = (live as { text?: { paragraphs?: { runs: { text: string }[] }[] } }).text
        ?.paragraphs
      if (!done.typed.every(({ k, j, old }) => paras?.[k]?.runs[j]?.text === old)) return false
      for (const { k, j, text } of done.typed) paras![k]!.runs[j]!.text = text
      live.anchor.originalXml = done.xml
      opened.deck.slides[index]!.structureDirty = true
      return true
    }
    for (const el of page.elements) {
      const was = oldById.get(el.id)
      const mapped = from.elements[el.id]
      if (!stays(mapped)) continue
      if (was && mapped && same(el, was)) kept.add(el.id)
      // a picture or chart only moved, resized or turned, or a group only moved or turned,
      // keeps its original (a chart's workbook, an OLE object, an SVG), as does a shape
      // that holds an equation: its frame, name and link are patched in place
      else if (
        was &&
        Array.isArray(mapped) &&
        mapped.length === 1 &&
        (frameOnly(el, was) ||
          (el.type !== 'group' &&
            same(unlabelled(el), unlabelled(was)) &&
            hasEquation(findBySpid(opened, index, mapped[0]!)?.anchor.originalXml)))
      ) {
        if (!same([el.name, el.link], [was.name, was.link]))
          labelEquation(opened, index, mapped[0]!, doc, [el, was])
        const live = findBySpid(opened, index, mapped[0]!)
        if (live) {
          if (moveFrame(live, el, was)) opened.deck.slides[index]!.structureDirty = true
          kept.add(el.id)
        }
      }
      // typed text goes into its shape's runs, which keeps the rest of the shape
      else if (was && Array.isArray(mapped) && mapped.length === 1 && typed(el, was, mapped[0]!))
        kept.add(el.id)
      // any other change to a group keeps the children the user did not change; only
      // the others are written again, inside it
      else if (
        was?.type === 'group' &&
        el.type === 'group' &&
        Array.isArray(mapped) &&
        mapped.length === 1 &&
        (await keepGroup(el, was, mapped[0]!))
      ) {
        kept.add(el.id)
        patched.add(el.id)
      }
      // an object shown without a picture cannot be written again: its original stays
      // (a move or resize is lost, never the object), and the save says so; an exported
      // empty frame is written again as one
      else if (
        was &&
        Array.isArray(mapped) &&
        hasMissingPicture(el) &&
        !fromFrame(el, findBySpid(opened, index, mapped[0]!)?.anchor.originalXml ?? '', mapped)
      ) {
        kept.add(el.id)
        notice.push({ page: index, kind: 'image-source', element: el.name ?? el.id })
      }
    }
    const keepIds = (els: CanvasElement[]) => {
      for (const c of els) {
        const ids = from.children?.[c.id]
        if (ids) children[c.id] = ids
        if (c.type === 'group') keepIds(c.children)
      }
    }
    for (const el of page.elements)
      if (el.type === 'group' && kept.has(el.id) && !patched.has(el.id)) keepIds(el.children)
    // master graphics that are not the new layout's are the slide's own from now on
    // (a slide that hides the master's shapes, as an earlier save may have made it, shows none)
    const hides = opened.deck.slides[index]!.masterSpHidden
    const fits = relaid && !hides && mastersFit(opened, index, doc, page, base)
    const decorationsChanged =
      (relaid && !fits) ||
      old.elements.some((e) => from.elements[e.id] === 'decoration' && !kept.has(e.id))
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
    // the master's shapes no longer fit: hide them (whatever the slide said before) and
    // write the slide's own copies
    if (decorationsChanged) setSlideBgGraphicsHidden(opened, opened.deck.slides[index]!, true)
    // A new stacking order moves unchanged elements too; otherwise they keep their
    // place among the shapes the import skipped.
    const keptOrder = (ids: string[]) => ids.filter((id) => oldById.has(id) && onPage.has(id))
    const restacked =
      keptOrder(old.elements.map((e) => e.id)).join() !==
      keptOrder(page.elements.map((e) => e.id)).join()
    // write the rest in page order, each right above the element before it
    let below: number | null = null
    const rewritten: Written = []
    for (const el of page.elements) {
      const mapped = from.elements[el.id]
      // a master graphic the new layout draws is the layout's: the slide shows it (review r1)
      if (fits && !decorationsChanged && el.master && mapped === undefined) {
        map[el.id] = 'decoration'
        continue
      }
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
        slots,
      )
      // An incomplete replacement keeps the original, including all group children.
      // Remove any children already written before a picture failed to load.
      if (notice.length > failures && Array.isArray(mapped)) {
        remove(written.map((w) => w.spid))
        map[el.id] = mapped
        below = mapped.at(-1) ?? below
        continue
      }
      if (!mapped) copiedEquations(index, written)
      if (Array.isArray(mapped) && !kept.has(el.id)) {
        const { path, elements } = opened.deck.slides[index]!
        const own = elements.filter((e) => mapped.includes(elementSpid(e) ?? -1))
        if (written.length && own.some((e) => hasWorkbook(opened, path, e.anchor.originalXml)))
          notice.push({ page: index, kind: 'workbook', element: el.name ?? el.id })
        if (written.length && own.some((e) => hasEquation(e.anchor.originalXml)))
          notice.push({ page: index, kind: 'equation', element: el.name ?? el.id })
        if (
          written.length &&
          !holdsDiagram(el) &&
          own.some((e) => hasSmartArt(e.anchor.originalXml))
        )
          notice.push({ page: index, kind: 'smartart', element: el.name ?? el.id })
        remove(mapped)
      }
      writeLinks(opened, index, doc, written)
      for (const w of written) {
        placeAbove(opened, index, w.spid, below)
        below = w.spid
      }
      map[el.id] = written.map((w) => w.spid)
      rewritten.push(...written)
      notice.push(...lostOutlines(index, [el], written))
      replaced = true
    }
    const { groups, members } = grouping(page.elements)
    // a group written again is its children's shapes on the slide: a later save finds each
    // by its own id, as it finds a kept group's
    for (const w of rewritten) if (members.has(w.el.id)) children[w.el.id] = [w.spid]
    if (Object.keys(children).length) entry.children = children
    // connectors written again glue to shapes written in another element (a group's
    // connector to a shape outside it) or kept as they were; a group, however many of its
    // shapes are written, or an element written as several shapes has no one shape to glue to
    glue(opened.deck.slides[index]!, rewritten, (id) => {
      const shapes = groups.has(id) ? undefined : (children[id] ?? map[id])
      return Array.isArray(shapes) && shapes.length === 1 ? shapes[0] : undefined
    })
    rebindConnectors(opened.deck.slides[index]!, page, from, map, children, rewritten)
    if (
      !same(page.background, old.background) ||
      !same(page.backgroundImage, old.backgroundImage)
    ) {
      background(opened, opened.deck.slides[index]!, page.background)
      if (page.backgroundImage)
        await backgroundImage(opened, opened.deck.slides[index]!, page.backgroundImage, load)
    }
    // the shapes an element is: its children's when it is a group that is none itself
    const shapesOf = (id: string): number[] => {
      const own = map[id] ?? children[id]
      return Array.isArray(own) ? own : (groups.get(id)?.flatMap((c) => shapesOf(c.id)) ?? [])
    }
    const spidOf = (id: string) => shapesOf(id)[0]
    const animationsChanged =
      !same(page.camera, old.camera) ||
      // a sequence went with its object: its effects are plain click steps now
      triggerIds(opened.deck.slides[index]!).length < was.ours.length ||
      page.elements.some(
        (e) =>
          !same(e.animation, oldById.get(e.id)?.animation) ||
          !same(e.animations, oldById.get(e.id)?.animations) ||
          (!!page.camera && !same(e.depth, oldById.get(e.id)?.depth)),
      )
    if (replaced || animationsChanged) {
      // a kept group's children keep their own animations, in nested groups too
      const inKept = (els: CanvasElement[]): ReturnType<typeof animatedOf> =>
        els.flatMap((c) => {
          const spid = children[c.id]?.[0]
          const own = spid != null ? animatedOf(spid, c) : []
          return c.type === 'group' ? own.concat(inKept(c.children)) : own
        })
      const animated = page.elements.flatMap((e) => {
        // an element written again animates every shape it was written as, a group's
        // flattened children included, as a fresh export does
        const again = kept.has(e.id) ? [] : rewritten.filter((w) => w.top === e.id)
        if (again.length) return again.flatMap((w) => animatedOf(w.spid, w.el))
        // one written flattened in an earlier save is several shapes: its effects are on each
        const spids = map[e.id]
        const own = Array.isArray(spids) ? spids.flatMap((spid) => animatedOf(spid, e)) : []
        return e.type === 'group' && kept.has(e.id) ? own.concat(inKept(e.children)) : own
      })
      const targets = page.elements.flatMap((e) =>
        (Array.isArray(map[e.id]) ? (map[e.id] as (number | null)[]) : []).flatMap((spid) =>
          spid != null ? [{ spid, top: e.id }] : [],
        ),
      )
      const camera = cameraAnimated(page, pageContext(doc, page), targets, (effect) =>
        notice.push({ page: index, kind: 'animation-effect', element: effect }),
      )
      writeTiming(opened, index, [...camera, ...animated], notice, spidOf)
      // a preset we do not have is now the effect it plays as: the save says so
      const replacedIn = (els: CanvasElement[]) => {
        for (const el of els) {
          const was = [from.elements[el.id], from.children?.[el.id]].flat()
          for (const effect of new Set(
            inexact.flatMap((a) => (was.includes(a.spid) ? a.effect : [])),
          ))
            if (effectsOf(el).some((a) => a.effect === effect))
              notice.push({ page: index, kind: 'animation-effect', element: effect })
          if (el.type === 'group') replacedIn(el.children)
        }
      }
      if (inexact.length) replacedIn(page.elements)
    }
    // Replacing a clip must not reset unmodeled playback settings such as mute.
    const retarget = (el: CanvasElement, before: unknown, after: unknown) => {
      if (el.type !== 'media') return []
      const previous = Array.isArray(before) ? originalMedia.get(before[0]!) : undefined
      return previous && previous.kind === el.kind && Array.isArray(after) && after[0] != null
        ? [retargetMediaTiming(previous, after[0], !!el.loop)]
        : []
    }
    const media = page.elements.flatMap((el) =>
      el.type === 'group' && kept.has(el.id)
        ? el.children.flatMap((c) => retarget(c, from.children?.[c.id], children[c.id]))
        : retarget(el, from.elements[el.id], map[el.id]),
    )
    const live = opened.deck.slides[index]!
    const timing = patchMediaTimingXml(live.bodySuffix, media)
    if (timing !== live.bodySuffix) {
      live.bodySuffix = timing
      live.structureDirty = true
    }
    // the shapes of the original by element, a group's children first
    const origins = [from.children ?? {}, from.elements].flatMap(Object.entries)
    entry.triggers = triggerIds(live)
    const lost = releaseSequences(live, was, (spid) => {
      const id = origins.find(([, was]) => was.includes(spid))?.[0]
      // a shape the import skipped stays while it is on the slide
      const there = id ? shapesOf(id) : [...cNvPrIdsInXml(patchSlideXml(live))]
      return there.includes(spid) ? [spid] : id ? there : []
    })
    if (lost) notice.push({ page: index, kind: 'animation-effect', element: 'trigger' })
    if (!same(page.transition, old.transition) || !same(page.transitionSound, old.transitionSound))
      writeTransition(
        opened,
        index,
        page.transition,
        (effect) => notice.push({ page: index, kind: 'animation-effect', element: effect }),
        page.transitionSound,
      )
    if (page.advanceAfter !== old.advanceAfter)
      setSlideAdvanceTime(opened.deck.slides[index]!, page.advanceAfter ?? null)
    if (!!page.hidden !== !!old.hidden) setSlideHidden(opened.deck.slides[index]!, !!page.hidden)
    if ((page.notes ?? '') !== (old.notes ?? '')) setSlideNotes(opened, index, page.notes ?? '')
    if (!same(page.comments, old.comments)) comments(from.comments)
    else if (from.comments) entry.comments = from.comments
  }
  await writeMasters(opened, doc, base, load, source)
  if (Object.keys(layoutParts.added).length)
    Object.assign((source.masters ??= {}), layoutParts.added)
  const inDeck = new Set(doc.masters?.map((m) => m.id))
  const removed = Object.entries({
    ...base.source.removed,
    ...removeDeletedLayouts(opened, gone, base),
  }).filter(([id]) => !inDeck.has(id))
  if (removed.length) source.removed = Object.fromEntries(removed)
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
  // the motion policy, only when it changed (motion.md, 9.27)
  const never = (d: ArtboardDocument) =>
    d.motion?.policy === 'never' || d.motion?.policy === 'hover-only'
  // a setting the deck's presProps part cannot take is named, not lost silently
  const lost = (element: string) => notice.push({ page: 0, kind: 'show-setting', element })
  if (never(doc) !== never(base.snapshot) && !writeShowAnimation(opened, !never(doc)))
    lost('showAnimation')
  // Loop until Esc, only when it changed
  if (!!doc.show?.loop !== !!base.snapshot.show?.loop && !writeShowLoop(opened, !!doc.show?.loop))
    lost('loop')
  if (!same(doc, base.snapshot)) await dropOldContentFrom(opened.archive.entries, 'pptx')
  return { bytes: await packPptx(opened), notice, source }
}

/** the page's groups, nested ones too, and the elements in them */
function grouping(els: CanvasElement[]) {
  const groups = new Map<string, CanvasElement[]>()
  const members = new Set<string>()
  const walk = (list: CanvasElement[], inGroup: boolean) => {
    for (const e of list) {
      if (inGroup) members.add(e.id)
      if (e.type !== 'group') continue
      groups.set(e.id, e.children)
      walk(e.children, true)
    }
  }
  walk(els, false)
  return { groups, members }
}
