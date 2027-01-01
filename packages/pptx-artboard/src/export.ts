// SPDX-License-Identifier: Apache-2.0
// Artboard document → PPTX through pptx-engine (docs/spec/pptx-mapping.md, Export).
// Slide size and order, backgrounds, text boxes with their runs, pictures, shapes,
// lines, groups (`isRealGroup`, or flattened), number inputs (their label and field), links, entrance
// animations, transitions and speaker notes. Anything it cannot write is named in the notice.
import {
  isDiagram,
  marksAsRuns,
  pageContext,
  sectionRanges,
  mediaExtension,
  type ArtboardDocument,
  type CanvasElement,
  type ElementLink,
  type GroupElement,
  type Page,
  type ImageElement,
  embedAsTextBox,
  deriveTheme,
  findElement,
  hidesGraphics,
  mastersForExport,
} from '@gladoffice/artboard/model'
import { readySounds } from '@gladoffice/artboard/sound/sounds'
import { forEachElement } from '@gladoffice/artboard/utils/pages'
import {
  addElement,
  setElementConnection,
  addPicture,
  createBlankPptx,
  deleteElement,
  editPictureSrcRect,
  insertSlideWithLayout,
  setSlideBgGraphicsHidden,
  setSlideLayout,
  escapeXmlAttr,
  addChart,
  chartExtension,
  addMedia,
  appendRawElements,
  elementSpid,
  ensureRunLinkRels,
  footerBoxName,
  insertBlankSlide,
  nextCNvPrId,
  openPptx,
  savePptx,
  setElementLink,
  setPictureOpacity,
  setSections,
  setSlideAdvanceTime,
  setSlideHidden,
  setSlideSize,
  withParseMemo,
  type ChartBook,
  type OpenedPptx,
  type Slide,
} from '@gladoffice/pptx-engine'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import { drawnOutlineFreeform, sketchFillFreeform } from './drawn'
import { isNumberField, numberInputGroup } from './form'
import { tableXml } from './table'
import { writeTableStyle } from './table-styles'
import { writeTableImages } from './table-images'
import {
  chartAreaXml,
  chartOptions,
  chartStyleXml,
  comboXml,
  noChartBooks,
  type ChartBooks,
} from './chart'
import { objectLost, putObject } from './carried'
import { chartBooks } from './chart-books'
import { urlBytes } from './media'
import { patchMediaTimingXml } from './media-timing'
import { writeComments } from './comments'
import type { PptxSource } from './import'
import { writeNotes } from './notes'
import { recolorXml } from './recolor'
import type { FileEffects } from './file-effects'
import { FRAME_FILL, FRAME_LINE, frameDescr } from './frame'
import { addSvgBlip } from './svg-blip'
import { drawnKey, masterPackage, slotsFor } from './masters-export'
import { writeTheme } from './theme'
import { triggerIds } from './triggers'
import { writeDefaultShape } from './defaults'
import { writeGuides } from './guides'
import { writeCustomShows } from './custom-shows'
import { setHidden } from './hidden'
import { SHOW_ACTIONS } from './show-links'
import { writeShowAnimation, writeShowLoop } from './show-props'
import { inSlideSize } from './slide-size'
import { emu, hexColor } from './units'
import { lostOutlines, writeSmartArt } from './export-smartart'
import { nodeTexts, textIntoShape } from './diagram-outline'
import {
  EXTENSIONS,
  type ExportNotice,
  type LoadImage,
  background,
  backgroundImage,
  loadDataUrl,
  nameLeftOut,
  offset,
  rotate,
  withOpacity,
} from './export-paint'
import { withAlt } from './alt-text'
import { markLiving } from './living'
import { type PlaceholderSlot, engineRunLink, paragraphs, text } from './export-text'
import {
  addEffects,
  flatten,
  freeform,
  groupWritten,
  line,
  pictureCrop,
  pictureGeometryXml,
  renamed,
  reparseGrouped,
  shape,
} from './export-shapes'
import { isRealGroup, unpacked, writeGroups } from './groups'
import {
  animatedOf,
  cameraAnimated,
  chained,
  writeTiming,
  writeTransition,
  zoomName,
} from './export-timing'

export {
  type LoadImage,
  type ExportNotice,
  exportLosses,
  loadDataUrl,
  backgroundImage,
  background,
} from './export-paint'
export { animatedOf, cameraAnimated, chained, writeTiming, writeTransition } from './export-timing'
export { type PlaceholderSlot } from './export-text'

async function picture(
  opened: OpenedPptx,
  slide: Slide,
  el: ImageElement,
  load: LoadImage,
  name?: string,
) {
  const image = await load(el.src)
  if (!image || !EXTENSIONS.has(image.ext)) return false
  const box = offset(el)
  const added = addPicture(opened, slide, {
    bytes: image.bytes,
    ext: image.ext,
    offset: box,
    ...(name ? { name } : {}),
    // an equation's LaTeX is its alternative text, and how it comes back
    ...(el.equation ? { descr: el.equation } : {}),
  })
  if (!added) return false
  added.anchor.originalXml = withAlt(added.anchor.originalXml, el)
  // its outline: a circle, rounded corners or a mask (addPicture writes a rectangle)
  const geometry = pictureGeometryXml(el, box.cx, box.cy)
  if (geometry)
    added.anchor.originalXml = added.anchor.originalXml.replace(
      /<a:prstGeom\b[^>]*\/>|<a:prstGeom\b[\s\S]*?<\/a:prstGeom>/,
      () => geometry,
    )
  // its border, along that outline
  const border = el.borderWidth && el.borderColor ? hexColor(el.borderColor) : null
  if (border) {
    added.stroke = {
      fill: { type: 'solid', color: border.slice(0, 7) },
      width: emu(el.borderWidth!),
    }
    added.dirtyStroke = true
  }
  const crop = pictureCrop(el)
  if (crop) editPictureSrcRect(slide, added.id, crop)
  if (el.flipH || el.flipV) {
    added.transform = { ...added.transform, flipH: el.flipH, flipV: el.flipV }
    added.dirtyTransform = true
  }
  rotate(added, el.rotation)
  addEffects(slide, added.id, el)
  const effect = recolorXml(el.recolor)
  if (effect)
    added.anchor.originalXml = added.anchor.originalXml.replace(
      /<a:blip\b([^>]*?)\/>/,
      `<a:blip$1>${effect}</a:blip>`,
    )
  // its opacity: alphaModFix among the blip's effects (PowerPoint fades only the image)
  if (el.opacity < 1) setPictureOpacity(slide, added.id, el.opacity)
  // an SVG's PNG is the fallback; PowerPoint 2016 and later draw the SVG itself
  addSvgBlip(opened, slide, added, el.src)
  await markLiving(opened, slide, added, el, load)
  return true
}

/**
 * A picture frame without a picture (docs/spec/pptx-mapping.md, Empty picture frames): a
 * light grey shape with the frame's box and outline, marked so it opens as the frame.
 */
function frame(slide: Slide, el: ImageElement): void {
  const box = offset(el)
  const border = el.borderWidth && el.borderColor ? hexColor(el.borderColor) : null
  const added = addElement(slide, {
    kind: 'rect',
    offset: box,
    fillColor: withOpacity(FRAME_FILL, el.opacity) ?? FRAME_FILL,
    stroke: border
      ? { color: border.slice(0, 7), widthEmu: emu(el.borderWidth!) }
      : { color: FRAME_LINE, widthEmu: 9525 },
    ...(el.flipH ? { flipH: true } : {}),
    ...(el.flipV ? { flipV: true } : {}),
  })
  let xml = added.anchor.originalXml.replace(
    /(<p:cNvPr id="(\d+)") name="Shape \d+"/,
    (_, open: string, id: string) =>
      `${open} name="Picture Frame ${id}" descr="${escapeXmlAttr(frameDescr(el))}"`,
  )
  // its outline as a picture's: a circle, rounded corners or a mask
  const geometry = pictureGeometryXml(el, box.cx, box.cy)
  if (geometry) xml = xml.replace(/<a:prstGeom\b[\s\S]*?<\/a:prstGeom>/, geometry)
  added.anchor.originalXml = xml
  rotate(added, el.rotation)
  addEffects(slide, added.id, el)
}

/** `pages`: the document's page ids in order */
export function linkTarget(pages: string[], link: ElementLink | undefined) {
  if (!link) return null
  if ('url' in link) return { kind: 'url' as const, url: link.url }
  // a slide step as PowerPoint's show action (docs/spec/pptx-mapping.md, Hyperlinks)
  if ('show' in link) return { kind: 'action' as const, action: SHOW_ACTIONS[link.show] }
  const slideIndex = pages.indexOf(link.page)
  return slideIndex >= 0 ? { kind: 'slide' as const, slideIndex } : null
}

/** What each written element became: its pptx shape id (ids change on a reparse) and the
 * top-level artboard element it came from (a flattened group writes one shape per child, a real
 * one a shape of its own with those `inGroup`). `outline`: a diagram's group that keeps it; a node's
 * text is in its shape then, and not in the list. */
export type Written = Array<{
  spid: number
  el: CanvasElement
  top: string
  inGroup?: true
  outline?: boolean
}>

/** Write artboard elements onto slide `index`, appended in this order. */
export async function writeElements(
  opened: OpenedPptx,
  index: number,
  elements: CanvasElement[],
  load: LoadImage,
  notice: ExportNotice[],
  /** the document's page ids in order, for links from text to a page */
  pages: string[] = [],
  /** text boxes written as their slide layout's placeholders, by element id */
  placeholders?: Map<string, PlaceholderSlot>,
  /** the workbooks of the charts that came from the file */
  books: ChartBooks = noChartBooks,
): Promise<Written> {
  const written: Written = []
  const groups: GroupElement[] = []
  for (const top of elements) {
    // Hide background graphics: the slide says so, and needs no copies of them
    if (top.hidden && top.master) continue
    // where a diagram's shapes start, on the slide and in `written`
    const diagram = isDiagram(top) && {
      group: top,
      from: opened.deck.slides[index]!.elements.length,
      at: written.length,
    }
    // a number input is its label and its field holding the default value (form.ts)
    const real = isRealGroup(top) ? unpacked(top) : undefined
    const parts = real?.leaves ?? (top.type === 'group' ? flatten(top) : [top])
    const placed = parts.flatMap((el) => (isNumberField(el) ? flatten(numberInputGroup(el)) : [el]))
    const inShape = nodeTexts(real?.groups ?? [])
    for (const each of placed) {
      // PowerPoint has no web content: an embed is a box naming it, linked to its address
      // (docs/spec/editors.md, Embeds)
      const el = each.type === 'embed' ? embedAsTextBox(each) : each
      const ph = placeholders?.get(el.id)
      // an empty placeholder has nothing to show (a layout's shows its prompt)
      if (el.type === 'text' && el.placeholder && !el.text && !ph) continue
      const slide = opened.deck.slides[index]!
      const holder = inShape.get(el.id)
      if (holder && el.type === 'text') {
        text(opened, index, marksAsRuns(el), pages)
        textIntoShape(slide, holder)
        continue
      }
      const zoomed = zoomName(el, written.length)
      const name = el.name ?? zoomed ?? el.id
      const count = slide.elements.length
      // a highlighter or a drawn underline as the runs' own (docs/spec/motion.md, 9.7)
      if (el.type === 'text') text(opened, index, marksAsRuns(el), pages, ph)
      else if (el.type === 'shape') {
        // a hand-drawn fill: its freeform under the unfilled shape
        const sketch = sketchFillFreeform(el)
        const fills = sketch
          ? freeform(slide, sketch.freeform, sketch.color, el.opacity, el.rotation, el)
          : []
        if (!(await shape(opened, slide, el, load)))
          notice.push({ page: index, kind: 'image-source', element: name })
        const body = slide.elements.at(-1)!
        // a drawn outline: its freeform over the shape; all of them grouped
        const outline = drawnOutlineFreeform(el)
        const drawn = outline
          ? freeform(slide, outline, el.stroke ?? '#000000', el.opacity, el.rotation, el)
          : []
        if (fills.length || drawn.length)
          groupWritten(
            opened,
            index,
            [...fills, body, ...drawn].map((d) => d.id),
          )
      } else if (el.type === 'line') line(opened, index, slide, el)
      else if (el.type === 'media') {
        const bytes = await urlBytes(el.src)
        const ext = mediaExtension(el.mimeType)
        const loaded = el.poster ? await load(el.poster) : null
        const poster = loaded && EXTENSIONS.has(loaded.ext) ? loaded : null
        if (el.poster && !poster) notice.push({ page: index, kind: 'image-source', element: name })
        const added =
          bytes &&
          ext &&
          addMedia(opened, index, {
            kind: el.kind,
            bytes,
            ext,
            ...(poster ? { poster } : {}),
            offset: { x: emu(el.x), y: emu(el.y), cx: emu(el.width), cy: emu(el.height) },
            // without a name of its own, PowerPoint's ("Video 3"), never the .glad id
            ...(el.name ? { name: el.name } : {}),
          })
        if (!added) notice.push({ page: index, kind: 'media', element: name })
        else {
          const slide = opened.deck.slides[index]!
          const clip = slide.elements.at(-1)!
          clip.anchor.originalXml = withAlt(clip.anchor.originalXml, el)
          // without them a save keeps the clip it would replace, whose photo is nowhere else
          if (!(await markLiving(opened, slide, clip, el, load, bytes)))
            notice.push({ page: index, kind: 'image-source', element: name })
        }
      } else if (el.type === 'model3d') {
        // PowerPoint 365's 3D model with the poster as its picture (scene3d-embed.md)
        // the writer loads only for a deck with a 3D model (scene3d-embed.md, Budgets)
        const { writeModel3dElement } = await import('./model3d-element')
        const done = await writeModel3dElement(opened, index, el, load)
        if (!done.written) notice.push({ page: index, kind: 'model3d', element: name })
        else if (!done.poster) notice.push({ page: index, kind: 'image-source', element: name })
      } else if (el.type === 'lightfield' && el.poster) {
        // a light field is its still moment's poster, a picture (docs/spec/video.md, 14)
        const still = { ...el, type: 'image', src: el.poster } as unknown as ImageElement
        if (!(await picture(opened, slide, still, load, zoomed)))
          notice.push({ page: index, kind: 'image-source', element: name })
      } else if (el.type === 'chart') {
        const before = new Set(opened.archive.entries.keys())
        addChart(
          opened,
          index,
          chartOptions(el.chart, {
            x: emu(el.x),
            y: emu(el.y),
            cx: emu(el.width),
            cy: emu(el.height),
          }),
        )
        // the combo layout, the style fields and the chart area's fill and text go into
        // the new chart part
        for (const [path, bytes] of opened.archive.entries)
          if (!before.has(path) && /^ppt\/charts\/chart\d+\.xml$/.test(path)) {
            const xml = comboXml(new TextDecoder().decode(bytes), el.chart)
            opened.archive.entries.set(
              path,
              new TextEncoder().encode(chartAreaXml(chartStyleXml(xml, el.chart), el.chart)),
            )
            if (!books(el, path)) notice.push({ page: index, kind: 'workbook', element: name })
            const { anchor } = opened.deck.slides[index]!.elements.at(-1)!
            anchor.originalXml = withAlt(anchor.originalXml.replace(chartExtension, ''), el)
          }
      } else if (el.type === 'table') {
        let missingImage = false
        const missing = () => {
          missingImage = true
        }
        const styleId = writeTableStyle(el, opened.archive, slide.path, missing)
        appendRawElements(opened, index, [
          writeTableImages(
            tableXml(
              styleId && styleId !== el.styleId ? { ...el, styleId } : el,
              nextCNvPrId(slide),
              (text) => paragraphs(text, (href) => engineRunLink(href, pages)),
              (runs) => {
                ensureRunLinkRels(opened, index, runs)
              },
            ),
            el.pptxStyle?.images,
            opened.archive,
            slide.path,
            missing,
          ),
        ])
        if (missingImage) notice.push({ page: index, kind: 'image-source', element: name })
      } else if (el.type === 'image' && putObject(opened, index, el)) {
        // the object itself, which brought its parts from another deck
      } else if (el.type === 'image') {
        // a frame still waiting for its picture, or one whose picture cannot be written,
        // keeps its place as a frame
        if (!el.src) frame(slide, el)
        else if (!(await picture(opened, slide, el, load, zoomed))) {
          notice.push({ page: index, kind: 'image-source', element: name })
          frame(slide, el)
        }
      } else notice.push({ page: index, kind: el.type, element: name })
      const live = opened.deck.slides[index]!
      const added = live.elements.length > count ? live.elements.at(-1) : undefined
      if (each.hidden)
        setHidden(live, new Map(live.elements.slice(count).map((e) => [elementSpid(e)!, true])))
      const spid = added ? elementSpid(added) : null
      if (spid != null) {
        written.push({ spid, el, top: top.id })
        // a Morph name (`!!…`, docs/spec/fly-through.md 11.6) is the shape's own, so
        // PowerPoint's Morph pairs it with the same name on the next slide
        const footer = top.type === 'text' && top.footer
        const own = footer
          ? el.name || footerBoxName(footer, spid)
          : el.name?.startsWith('!!') && el.name
        if (added && own) added.anchor.originalXml = renamed(added.anchor.originalXml, own)
        if (el.type === 'media' && (el.loop || el.volume !== undefined)) {
          live.bodySuffix = patchMediaTimingXml(live.bodySuffix, [
            {
              spid,
              kind: el.kind,
              loop: !!el.loop,
              ...(el.volume !== undefined ? { volume: el.volume } : {}),
            },
          ])
          live.structureDirty = true
        }
      }
    }
    if (diagram) {
      const spid = writeSmartArt(
        opened,
        index,
        diagram.group,
        diagram.from,
        written.slice(diagram.at),
      )
      // no notice here: a save onto a file reads one as a failed write (lostOutlines tells)
      if (spid !== null) {
        written.splice(diagram.at, Infinity, { spid, el: top, top: top.id })
        continue
      }
    }
    if (real) groups.push(...real.groups)
  }
  // the groups of drawn and sketch-filled shapes, parsed once for the slide
  reparseGrouped(opened, index)
  glue(opened.deck.slides[index]!, written)
  if (groups.length) {
    // while its children are shapes of the slide
    writeLinks(opened, index, pages, written)
    writeGroups(opened, index, groups, written, () => glue(opened.deck.slides[index]!, written))
  }
  return written
}

/**
 * Connector glue written as PowerPoint's stCxn/endCxn, to elements written alongside, or
 * to any other shape on the slide `shapeOf` names (a save keeps untouched shapes' ids).
 */
export function glue(
  slide: Slide,
  written: Written,
  shapeOf: (id: string) => number | undefined = () => undefined,
): void {
  const spids = new Map(written.map((w) => [w.el.id, w.spid]))
  const ref = (end?: { id: string; site: number }) => {
    const spid = end ? (spids.get(end.id) ?? shapeOf(end.id)) : undefined
    return spid != null ? { id: spid, idx: end!.site } : undefined
  }
  for (const w of written) {
    const c = w.el.type === 'line' ? w.el.connector : undefined
    if (!c?.start && !c?.end) continue
    const engine = slide.elements.find((e) => elementSpid(e) === w.spid)
    if (engine) setElementConnection(slide, engine.id, { start: ref(c.start), end: ref(c.end) })
  }
}

/** Element links of written elements (the engine links top-level shapes only). */
export function writeLinks(
  opened: OpenedPptx,
  index: number,
  pages: string[],
  written: Written,
): void {
  for (const { spid, el } of written) {
    const target = linkTarget(pages, el.link)
    const live = opened.deck.slides[index]!.elements.find((e) => elementSpid(e) === spid)
    if (target && live) setElementLink(opened, index, live.id, target)
  }
}

export function writeSlideSettings(
  opened: OpenedPptx,
  index: number,
  doc: ArtboardDocument,
  page: Page,
  written: Written,
  notice: ExportNotice[],
  effects?: FileEffects,
): void {
  notice.push(...lostOutlines(index, page.elements, written))
  writeLinks(
    opened,
    index,
    doc.pages.map((p) => p.id),
    written,
  )
  const noteEffect = (effect: string) =>
    notice.push({ page: index, kind: 'animation-effect', element: effect })
  const animated = [
    ...cameraAnimated(
      page,
      pageContext(doc, page),
      written.filter((w) => !w.inGroup),
      noteEffect,
    ),
    ...written.flatMap(({ spid, el }) => animatedOf(spid, el)),
  ]
  // a flattened group in a group is its children's shapes, as a top one is
  const spidOf = (id: string): number | null | undefined => {
    const own = written.find((w) => w.el.id === id || w.top === id)?.spid
    const el = own === undefined ? findElement(page, id) : undefined
    if (el?.master) return null
    if (el?.type !== 'group') return own
    return el.children.map((c) => spidOf(c.id)).find((spid) => spid !== undefined)
  }
  if (animated.length) writeTiming(opened, index, animated, notice, spidOf, effects)
  if (page.transition || page.transitionSound)
    writeTransition(opened, index, page.transition, noteEffect, page.transitionSound)
  if (page.advanceAfter !== undefined)
    setSlideAdvanceTime(opened.deck.slides[index]!, page.advanceAfter)
  if (page.hidden) setSlideHidden(opened.deck.slides[index]!, true)
  if (page.notes) writeNotes(opened, index, page.notes)
}

// every slide re-reads its layout and master; one parse of each serves the whole export
export function exportPptx(
  doc: ArtboardDocument,
  options: { loadImage?: LoadImage } = {},
): Promise<{ bytes: Uint8Array; notice: ExportNotice[]; source: PptxSource }> {
  return withParseMemo(async () => {
    const sized = inSlideSize(doc)
    const made = await exportDeck(sized, options)
    if (sized !== doc) made.notice.push({ page: 0, kind: 'scaled', element: '' })
    return made
  })
}

async function exportDeck(
  doc: ArtboardDocument,
  options: { loadImage?: LoadImage },
): Promise<{ bytes: Uint8Array; notice: ExportNotice[]; source: PptxSource }> {
  const load = options.loadImage ?? loadDataUrl
  await readySounds(doc)
  const notice: ExportNotice[] = []
  const source: PptxSource = { pages: {} }
  // a deck with masters, its own or derived from its design, gets them as real parts and
  // its slides go on their layouts (pptx-mapping.md, Slide master and layouts on export)
  const deck = mastersForExport(doc)
  const parts = deck && (await masterPackage(deck, deck.masters!, deriveTheme(doc), load, notice))
  const opened = await openPptx(parts ? parts.bytes : await createBlankPptx())
  if (parts) {
    const first = [...parts.layouts.values()][0]!
    const path = (page: Page) => (parts.layouts.get(page.layout ?? '') ?? first).path
    // the package's blank slide is the first page's, the others follow on their layouts
    if (opened.deck.slides[0]!.layoutPath !== path(deck.pages[0]!))
      setSlideLayout(opened, 0, path(deck.pages[0]!))
    for (const [k, page] of deck.pages.slice(1).entries()) {
      insertSlideWithLayout(opened, k, path(page))
      await yieldToMain()
    }
    // the empty placeholders a new slide brings: the page has its own
    for (const slide of opened.deck.slides)
      for (const el of [...slide.elements]) deleteElement(opened, slide, el.id)
  } else {
    // the blank deck is 16:9; size it before adding anything
    setSlideSize(opened, emu(doc.width), emu(doc.height))
    for (let i = 1; i < doc.pages.length; i++) insertBlankSlide(opened, i - 1)
  }

  const firstCharts = new Map<string, ChartBook>()
  const books = chartBooks(opened, undefined, undefined, firstCharts)
  for (const [index, raw] of (deck ?? doc).pages.entries()) {
    const page = chained(raw)
    if (raw.timeline) notice.push({ page: index, kind: 'show-setting', element: 'Timeline' })
    background(opened, opened.deck.slides[index]!, page.background)
    if (page.backgroundImage)
      await backgroundImage(opened, opened.deck.slides[index]!, page.backgroundImage, load)
    // on its layout: the shapes the layout draws are left to it (else the slide writes its
    // copies and hides the layout's), its placeholders are the layout's
    const part = parts?.layouts.get(page.layout ?? '')
    const copies = page.elements.filter((el) => el.master)
    const fits = !!part && drawnKey(copies) === part.drawn
    if (hidesGraphics(page) || (parts && !fits))
      setSlideBgGraphicsHidden(opened, opened.deck.slides[index]!, true)
    const written = await writeElements(
      opened,
      index,
      parts && fits ? page.elements.filter((el) => !el.master) : page.elements,
      load,
      notice,
      doc.pages.map((p) => p.id),
      part && slotsFor(page.elements, part),
      books,
    )
    forEachElement(page, (el) => {
      if (objectLost(el)) notice.push({ page: index, kind: 'ole', element: el.name ?? el.id })
    })
    writeSlideSettings(opened, index, doc, page, written, notice)
    // where each element went, so the result can be the base of a save onto it
    const entry: PptxSource['pages'][string] = {
      slide: opened.deck.slides[index]!.path,
      elements: {},
      triggers: triggerIds(opened.deck.slides[index]!),
    }
    for (const w of written)
      if (w.inGroup) (entry.children ??= {})[w.el.id] = [w.spid]
      else ((entry.elements[w.top] ??= []) as number[]).push(w.spid)
    if (page.comments) {
      const refs = writeComments(opened, index, page.comments)
      if (Object.keys(refs).length) entry.comments = refs
    }
    source.pages[page.id] = entry
    await yieldToMain()
  }
  writeSections(opened, doc)
  // (with masters the theme is already written)
  if (doc.theme && !parts) writeTheme(opened, doc.theme)
  if (doc.defaultShape) writeDefaultShape(opened, doc.defaultShape)
  if (doc.guides?.length) writeGuides(opened, doc.guides)
  if (doc.customShows?.length) writeCustomShows(opened, doc)
  // the motion policy: never (and hover only: slides have no hover) is PowerPoint's Show
  // without animation (motion.md, 9.27)
  if (doc.motion?.policy === 'never' || doc.motion?.policy === 'hover-only')
    writeShowAnimation(opened, false)
  if (doc.show?.loop) writeShowLoop(opened, true)
  nameLeftOut(doc, notice)
  if (firstCharts.size) source.firstCharts = firstCharts
  return { bytes: await savePptx(opened), notice, source }
}

/** the deck's sections as PowerPoint's (p14:sectionLst) */
export function writeSections(opened: OpenedPptx, doc: ArtboardDocument): void {
  setSections(
    opened,
    sectionRanges(doc).map((r) => ({ id: '', name: r.section.name, slideIndices: r.pages })),
  )
}
