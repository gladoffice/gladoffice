// SPDX-License-Identifier: Apache-2.0
// PPTX → artboard document (docs/spec/pptx-mapping.md, Import). Geometry comes from
// the pptx-render tree at 6350 EMU per px; text and styles come from the engine model.
import {
  createDocument,
  markImported,
  masterOf,
  uid,
  type ArtboardDocument,
  type BackgroundImage,
  type MasterPage,
  type CanvasElement,
  type Fill,
  type Page,
  type PlaceholderRole,
  type SlideLayout,
  type TextElement,
} from '@gladoffice/artboard/model'
import {
  elementSpid,
  footerBoxOf,
  getSlideLinks,
  listMasterParts,
  type MasterPartInfo,
  listSlideLayouts,
  type SlideLayoutInfo,
  getSections,
  getSlideAdvanceTime,
  getSlideHidden,
  readSlideTransitionSoundXml,
  openPptx,
  readShowSetup,
  type PackageArchive,
  unescapeXml,
  withParseMemo,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import { buildRenderSlide, type RenderNode } from '@gladoffice/pptx-render'
import { assertXmlPartsWithinLimit } from '@gladoffice/platform/zip-parts'
import { toBase64 } from '@gladoffice/platform/base64'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import { mediaVolume, normalizedTimingXml, PLAIN_VOLUME, readMediaTiming } from './media-timing'
import { hiddenIds } from './hidden'
import { readLiving } from './living'
import { masterOfOwnIds, slideOfOwnIds } from './shape-ids'
import { readTransitionSound } from './sounds'
import { compatReasons } from './compat'
import { equationPictures } from './equations'
import { tableStyleContext } from './table-styles'
import { readDefaultShape } from './defaults'
import { readGuides } from './guides'
import { readNotes } from './notes'
import { readCustomShows } from './custom-shows'
import { readShowAnimation, readShowLoop } from './show-props'
import { EMU_PER_PX } from './units'
import { partPath } from '@gladoffice/platform/part-path'
import { readComments, readThreads } from './comments'
import {
  readEmbeddedFontFiles,
  readEmbeddedFonts,
  readFontEmbedding,
  type EmbeddedFont,
} from './embedded-fonts'
import type { FileEffects } from './file-effects'
import { readTheme } from './theme'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import {
  type ImportOptions,
  type ImportReport,
  type ImportReportItem,
  MIME,
  type PptxSource,
  RASTERIZE,
  type SlideContext,
  extOf,
  indexElements,
  indexFrames,
  note,
  round,
} from './import-context'
import { filledPicture, fill, ownBackground, pictureFill } from './import-fill'
import { forEachImage, glueConnectors, nodeElement } from './import-nodes'
import { importAnimations, transition } from './import-motion'
import { slideScale } from '@gladoffice/artboard/utils/pages'
import { applyRaster, type ImportPicture } from './import-pictures'
import { placeholderRoles } from './placeholder-roles'

export {
  type ImportReportItem,
  type ImportReport,
  type PptxSource,
  type ImportOptions,
} from './import-context'
export { placeholderRoles } from './placeholder-roles'

/** the six theme accents of the deck's first theme, or Office's */
function themePalette(archive: PackageArchive): string[] | undefined {
  const xml = archive.readText('ppt/theme/theme1.xml')
  if (!xml) return undefined
  const accents = [1, 2, 3, 4, 5, 6].map(
    (i) => new RegExp(`<a:accent${i}>\\s*<a:srgbClr val="([0-9A-Fa-f]{6})"`).exec(xml)?.[1] ?? null,
  )
  return accents.every(Boolean) ? accents.map((c) => `#${c!.toUpperCase()}`) : undefined
}

/** the deck's own layouts as artboard layouts (placeholder boxes in px) */
function deckLayouts(infos: SlideLayoutInfo[], width: number, height: number): SlideLayout[] {
  const k = slideScale({ width, height })
  const size: Record<PlaceholderRole, number> = {
    title: 88,
    subtitle: 48,
    body: 56,
    body2: 56,
    heading: 48,
    heading2: 48,
  }
  return infos.map((info) => {
    const byRole = placeholderRoles(info.placeholders, height * EMU_PER_PX)
    return {
      id: info.path,
      // the engine reads `<p:cSld name>` as written: `&amp;` and the like decoded here
      name: unescapeXml(info.name),
      placeholders: info.placeholders.flatMap((p, i) => {
        const role = byRole.get(i)
        if (!role) return []
        return [
          {
            role,
            x: round(p.x / EMU_PER_PX),
            y: round(p.y / EMU_PER_PX),
            width: round(p.cx / EMU_PER_PX),
            height: round(p.cy / EMU_PER_PX),
            fontSize: Math.round(size[role] * k),
          },
        ]
      }),
    }
  })
}

/** PowerPoint's date, footer and slide number placeholders as Header and Footer boxes */
const FOOTER_PLACEHOLDERS: Record<string, TextElement['footer']> = {
  dt: 'date',
  ftr: 'text',
  sldNum: 'number',
}

/** imported placeholder text boxes keep their role (title, subtitle, bodies); an empty
 * one without a role (a footer's, a picture's) shows nothing and goes */
function markPlaceholders(
  nodes: RenderNode[],
  elements: CanvasElement[],
  ctx: SlideContext,
  slideH: number,
) {
  const top = nodes
    .filter((n) => !n.decoration)
    .map((n) => ctx.byId.get(n.sourceId))
    .filter((e): e is SlideElement => !!e)
  const placed = top
    .map((e) => ({
      e,
      type: (e as { placeholder?: string }).placeholder,
      x: e.transform?.offset.x ?? 0,
      y: e.transform?.offset.y ?? 0,
      cy: e.transform?.offset.cy ?? 0,
    }))
    .filter((p): p is typeof p & { type: string } => p.type !== undefined)
  const byRole = placeholderRoles(placed, slideH)
  placed.forEach((p, i) => {
    const role = byRole.get(i)
    const spid = elementSpid(p.e)
    const el = spid != null ? ctx.bySpid.get(spid) : undefined
    if (role && el?.type === 'text' && elements.includes(el)) {
      el.placeholder = role
      const values = el.paragraphs?.[0]?.inherited
      if (values && !/<a:(?:normAutofit|noAutofit|spAutoFit)\b/.test(p.e.anchor.originalXml))
        values.autofit = 'none'
    }
    // PowerPoint's Header and Footer boxes stay what they are (keeping content skips them)
    const footer = FOOTER_PLACEHOLDERS[p.type]
    if (footer && el?.type === 'text' && elements.includes(el)) el.footer = footer
  })
  for (const el of elements) {
    const footer = el.type === 'text' && !el.master && footerBoxOf(el.name)
    if (footer) el.footer = footer
  }
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i]!
    if (el.type === 'text' && !el.text && !el.placeholder) elements.splice(i, 1)
  }
}

// ── deck ────────────────────────────────────────────────────────────────

/** the reader of PowerPoint 365 3D models, loaded on use */
async function model3dReader() {
  const { isModel3d, readModel3d } = await import('./model3d')
  const { model3dElementOf } = await import('./model3d-element')
  return { isModel3d, readModel3d, model3dElementOf }
}

export function importPptx(bytes: Uint8Array, opts: ImportOptions = {}) {
  return importPptxWithPictures(bytes, opts, async (pictures) => {
    for (const { bytes, ext, target, context } of pictures) {
      const data = bytes()
      applyRaster(target, data && opts.rasterize ? await opts.rasterize(data, ext) : null, context)
    }
  })
}

type FinishPictures = (
  pictures: ImportPicture[],
  report: Map<string, ImportReportItem>,
) => Promise<void>
type Imported = {
  doc: ArtboardDocument
  report: ImportReport
  source: PptxSource
  fonts: EmbeddedFont[]
}

/**
 * Let the import worker finish pictures that need the page's canvas. Every slide re-reads its
 * layout and master; one parse of each serves the whole import.
 */
export function importPptxWithPictures(
  bytes: Uint8Array,
  opts: ImportOptions,
  finishPictures: FinishPictures,
): Promise<Imported> {
  return withParseMemo(() => importDeck(bytes, opts, finishPictures))
}

async function importDeck(
  bytes: Uint8Array,
  opts: ImportOptions,
  finishPictures: FinishPictures,
): Promise<Imported> {
  // an XML part no parser here could hold (docs/spec/quality.md, Malformed files)
  assertXmlPartsWithinLimit(bytes)
  // the parse, too, gives the page back after each slide (presentation.md, Opening PowerPoint files)
  const parsed = () => (opts.parsed?.(), yieldToMain())
  const opened = await openPptx(bytes, parsed, true)
  const effects: FileEffects = { known: {}, told: {} }
  const source: PptxSource = { pages: {}, effects }
  const { deck, archive } = opened
  // PowerPoint 365 3D models: their reader loads only for a deck with a GLB part, so the
  // deck's code in Slides' first open holds none of it (scene3d-embed.md, Budgets)
  const model3dCode = [...archive.entries.keys()].some((path) => /\.glb$/i.test(path))
    ? await model3dReader()
    : null
  const width = Math.round(deck.size.cx / EMU_PER_PX)
  const height = Math.round(deck.size.cy / EMU_PER_PX)
  const doc = createDocument({ width, height, name: opts.name ?? 'Presentation' })
  doc.kind = 'deck'
  const layouts = deckLayouts(listSlideLayouts(archive), width, height)
  if (layouts.length) doc.layouts = layouts
  const pageIds = deck.slides.map(() => uid())
  const palette = themePalette(archive)
  // the slide master's theme: colours and heading and body fonts
  const theme = readTheme(archive)
  const report = new Map<string, ImportReportItem>()
  const pictures: SlideContext['pictures'] = []
  const dataUrls = new Map<string, string | undefined>()
  const media = (ref: string) => {
    if (!dataUrls.has(ref)) {
      const data = archive.entries.get(ref)
      const ext = extOf(ref)
      const mime = MIME[ext] ?? (RASTERIZE.has(ext) ? `image/${ext}` : undefined)
      dataUrls.set(ref, data && mime ? `data:${mime};base64,${toBase64(data)}` : undefined)
    }
    return dataUrls.get(ref)
  }

  const importSlide = (slide: (typeof deck.slides)[number], index: number): Page => {
    slide.elements = equationPictures(slide.elements, (rId) => {
      const rel = archive.readRels(slide.path).get(rId)
      const path = rel && partPath(slide.path, rel.target)
      return path && archive.entries.has(path) ? path : undefined
    })
    const byId = new Map<string, SlideElement>()
    indexElements(slide.elements, byId)
    indexElements(slide.decorations, byId)
    const frames = new Map<string, string>()
    indexFrames(slide.elements, frames)
    indexFrames(slide.decorations, frames)
    const ctx: SlideContext = {
      index,
      byId,
      pageIds,
      report,
      pictures,
      media: archive.entries,
      tableStyles: tableStyleContext(archive, slide.path),
      bySpid: new Map(),
      byParagraph: new Set(
        [
          ...normalizedTimingXml(slide.bodySuffix).matchAll(
            /<p:spTgt\b[^>]*\bspid="(\d+)"[^>]*>\s*<p:txEl\b/g,
          ),
        ].map((m) => Number(m[1])),
      ),
      effects,
      childSpids: new Map(),
      links: new Map(getSlideLinks(opened, index).map((l) => [l.elementId, l.target])),
      frames,
      size: { width, height },
      tagPart: (rId) => {
        const rel = archive.readRels(slide.path).get(rId)
        const path = rel && partPath(slide.path, rel.target)
        return path ? archive.readText(path) : null
      },
      model3d: (el) => {
        if (!model3dCode) return null
        const { isModel3d, readModel3d, model3dElementOf } = model3dCode
        const xml = el.anchor?.originalXml ?? ''
        if (!isModel3d(xml)) return null
        const relsXml = archive.readText(slide.path.replace(/([^/]+)$/, '_rels/$1.rels')) ?? ''
        const model = readModel3d(xml, { slidePath: slide.path, relsXml })
        const glb = model && archive.entries.get(model.glbPartPath)
        return model && glb ? (box, poster) => model3dElementOf(model, glb, box, poster) : null
      },
      chartExXml: (el) => {
        const rid = /<cx:chart\b[^>]*\br:id="([^"]+)"/.exec(el.anchor?.originalXml ?? '')?.[1]
        const rel = rid ? archive.readRels(slide.path).get(rid) : undefined
        const path = rel && partPath(slide.path, rel.target)
        const bytes = path ? archive.entries.get(path) : undefined
        return bytes ? new TextDecoder().decode(bytes) : null
      },
      palette,
      ...(theme && { theme }),
    }
    const render = buildRenderSlide(slide, deck.size, {
      fitWidthPx: width,
      media,
      ...(opts.metrics ? { metrics: opts.metrics } : {}),
    })
    const elements: CanvasElement[] = []
    const hidden = hiddenIds(slide)
    let background: Fill = '#ffffff'
    const from: PptxSource['pages'][string] = { slide: slide.path, elements: {} }
    source.pages[pageIds[index]!] = from
    let backgroundImage: BackgroundImage | undefined
    if (render.background.kind === 'image') {
      backgroundImage = pictureFill(render.background, ctx, 'background')
      if (backgroundImage)
        backgroundImage = filledPicture(
          backgroundImage,
          ownBackground(slide.bodyPrefix),
          deck.size.cx,
          deck.size.cy,
        )
    } else if (render.background.kind !== 'none') {
      background = fill(render.background, ctx)
    }
    if (slide.decorations?.length) note(ctx, 'master.decorations', 'info')
    for (const node of render.nodes) {
      const el = nodeElement(node, ctx)
      if (!el) continue
      // PowerPoint's background graphics: Hide background graphics hides them
      if (node.decoration) Object.assign(el, { locked: true, master: true })
      const engine = ctx.byId.get(node.sourceId)
      // a date, footer or number the master shows is no graphic, and follows the master's box
      const box = node.decoration && FOOTER_PLACEHOLDERS[engine?.placeholder ?? '']
      if (box && el.type === 'text') el.footer = box
      const spid = engine ? elementSpid(engine) : null
      from.elements[el.id] = node.decoration ? 'decoration' : spid != null ? [spid] : []
      if (!node.decoration && spid != null && hidden.has(spid)) el.hidden = true
      const inGroup = (els: CanvasElement[]) => {
        for (const c of els) {
          const id = ctx.childSpids?.get(c.id)
          if (id != null) (from.children ??= {})[c.id] = [id]
          if (id != null && hidden.has(id)) c.hidden = true
          if (c.type === 'group') inGroup(c.children)
        }
      }
      if (el.type === 'group' && !node.decoration) inGroup(el.children)
      elements.push(el)
    }
    glueConnectors(ctx)
    from.triggers = importAnimations(slide, ctx, opened)
    for (const { spid, loop, rawXml } of readMediaTiming(slide.bodySuffix, { preserveXml: true })) {
      const el = ctx.bySpid.get(spid)
      if (el?.type !== 'media') continue
      if (loop) el.loop = true
      const volume = mediaVolume(rawXml!)
      if (volume !== undefined && volume !== PLAIN_VOLUME) el.volume = volume
    }
    readLiving(opened, slide.path, ctx.bySpid, source)
    markPlaceholders(render.nodes, elements, ctx, deck.size.cy)
    for (const id of Object.keys(from.elements))
      if (!elements.some((e) => e.id === id)) delete from.elements[id]
    const page: Page = { id: pageIds[index]!, background, elements }
    if (backgroundImage) page.backgroundImage = backgroundImage
    if (slide.layoutPath && layouts.some((l) => l.id === slide.layoutPath))
      page.layout = slide.layoutPath
    if (getSlideHidden(slide)) page.hidden = true
    if (slide.masterSpHidden) page.hidesGraphics = true
    const t = transition(slide)
    if (t) page.transition = t
    const sound = readTransitionSound(opened, slide)
    if (sound !== undefined) {
      page.transitionSound = sound
      const start = readSlideTransitionSoundXml(slide.bodySuffix)
      if (start.kind === 'file' && start.loop) from.loopingSound = sound
    }
    // Advance Slide › After
    const after = getSlideAdvanceTime(slide)
    if (after != null) page.advanceAfter = after
    const notes = readNotes(archive, slide.path)
    if (notes) page.notes = notes
    const { comments, refs } = readComments(archive, slide.path, uid)
    if (comments.length) from.comments = refs
    const threads = readThreads(archive, slide.path, uid, (spid) =>
      elements.find((e) => {
        const ids = from.elements[e.id]
        return Array.isArray(ids) && ids.includes(spid)
      }),
    )
    if (comments.length || threads.length) page.comments = [...comments, ...threads]
    // what the deck brings was set by hand in PowerPoint: a style leaves it
    markImported(page)
    return page
  }
  // one slide at a time, the page given back in between (presentation.md, Opening
  // PowerPoint files): a large deck is no single long task
  doc.pages = []
  for (const index of deck.slides.keys()) {
    doc.pages.push(importSlide(slideOfOwnIds(opened, index), index))
    opts.progress?.(index + 1, deck.slides.length)
    await yieldToMain()
  }
  if (!doc.pages.length) doc.pages = [{ id: uid(), background: '#ffffff', elements: [] }]

  // the slide masters, each followed by its layouts, for Slide Master view
  const masterReport = new Map<string, ImportReportItem>()
  source.masters = {}
  const importMaster = (part: MasterPartInfo): MasterPage[] => {
    const partSlide = masterOfOwnIds(archive, part.partPath)
    if (!partSlide) return []
    const byId = new Map<string, SlideElement>()
    indexElements(partSlide.elements, byId)
    const frames = new Map<string, string>()
    indexFrames(partSlide.elements, frames)
    const ctx: SlideContext = {
      index: 0,
      byId,
      pageIds,
      // master pages report nothing: what they show is reported on the slides
      report: masterReport,
      pictures,
      media: archive.entries,
      tableStyles: tableStyleContext(archive, part.partPath),
      bySpid: new Map(),
      childSpids: new Map(),
      links: new Map(),
      frames,
      palette,
      ...(theme && { theme }),
      size: { width, height },
    }
    const render = buildRenderSlide(partSlide, deck.size, {
      fitWidthPx: width,
      media,
      ...(opts.metrics ? { metrics: opts.metrics } : {}),
    })
    const elements: CanvasElement[] = []
    const map: Record<string, number[]> = {}
    const children: Record<string, number[]> = {}
    const hidden = hiddenIds(partSlide)
    const hide = (el: CanvasElement, spid: number | null | undefined) => {
      if (spid != null && hidden.has(spid)) el.hidden = true
      if (el.type !== 'group') return
      for (const c of el.children) {
        const id = ctx.childSpids!.get(c.id)
        if (id != null) children[c.id] = [id]
        hide(c, id)
      }
    }
    for (const node of render.nodes) {
      // a layout shows its master's shapes: they belong to the master page
      if (node.decoration) continue
      const el = nodeElement(node, ctx)
      if (!el) continue
      const engine = ctx.byId.get(node.sourceId)
      const spid = engine ? elementSpid(engine) : null
      map[el.id] = spid != null ? [spid] : []
      hide(el, spid)
      elements.push(el)
    }
    markPlaceholders(render.nodes, elements, ctx, deck.size.cy)
    for (const id of Object.keys(map)) if (!elements.some((e) => e.id === id)) delete map[id]
    const page: Page = { id: uid(), background: '#ffffff', elements }
    if (render.background.kind === 'image') {
      const image = pictureFill(render.background, ctx, 'background')
      if (image)
        page.backgroundImage = filledPicture(
          image,
          ownBackground(archive.readText(part.partPath) ?? ''),
          deck.size.cx,
          deck.size.cy,
        )
    } else if (render.background.kind !== 'none') page.background = fill(render.background, ctx)
    const mp: MasterPage = { id: uid(), name: unescapeXml(part.name), kind: part.kind, page }
    if (part.kind === 'layout') {
      mp.layout = part.partPath
      const xml = archive.readText(part.partPath) ?? ''
      if (ownBackground(xml)) mp.ownBackground = true
      if (/<p:sldLayout\b[^>]*\bshowMasterSp=["'](?:0|false)["']/.test(xml)) mp.hidesMaster = true
    }
    source.masters![mp.id] = { part: part.partPath, elements: map, children }
    return [mp]
  }
  const masters: MasterPage[] = []
  for (const part of listMasterParts(archive)) {
    masters.push(...importMaster(part))
    await yieldToMain()
  }
  if (masters.some((m) => m.kind === 'master')) doc.masters = masters
  function fit(page: Page, parent: Page | undefined, master = false) {
    for (const el of page.elements) {
      if (el.type !== 'text' || !el.placeholder) continue
      const values = el.paragraphs?.[0]?.inherited
      if (!values?.autofit) continue
      const role = master && el.placeholder !== 'title' ? 'body' : el.placeholder
      const box = parent?.elements.find((b) => b.type === 'text' && b.placeholder === role)
      if (box?.type !== 'text') continue
      el.autoHeight = box.autoHeight
      el.autofit = box.autofit
      values.autofit = box.autoHeight ? 'resize' : (box.autofit ?? 'none')
    }
  }
  for (const m of masters) if (m.kind === 'layout') fit(m.page, masterOf(masters, m)?.page, true)
  for (const page of doc.pages)
    if (page.layout) fit(page, masters.find((m) => m.layout === page.layout)?.page)
  // a box hidden on its layout is not a new slide's
  for (const layout of doc.layouts ?? []) {
    const boxes = masters
      .find((m) => m.layout === layout.id)
      ?.page.elements.filter((el) => el.hidden)
    const hides = (role: PlaceholderRole) =>
      boxes?.some((el) => el.type === 'text' && el.placeholder === role)
    layout.placeholders = layout.placeholders.filter((p) => !hides(p.role))
  }

  // sections (p14:sectionLst): each starts at its first slide
  const sections = getSections(opened).flatMap((s) => {
    const first = Math.min(...s.slideIndices)
    const page = Number.isFinite(first) ? doc.pages[first] : undefined
    return page ? [{ id: uid(), name: s.name, start: page.id }] : []
  })
  if (sections.length) doc.sections = sections
  if (theme) doc.theme = theme
  // a section zoom points at the section its link starts
  for (const page of doc.pages)
    forEachImage(page.elements, (el) => {
      if (el.zoom?.kind !== 'section' || !el.link || !('page' in el.link)) return
      const start = el.link.page
      const section = sections.find((s) => s.start === start)
      if (section) el.zoom = { ...el.zoom, section: section.id }
    })
  const defaultShape = readDefaultShape(opened)
  if (defaultShape) doc.defaultShape = defaultShape
  const guides = readGuides(opened)
  if (guides) doc.guides = guides
  const customShows = readCustomShows(opened, pageIds)
  if (customShows) {
    doc.customShows = customShows
    source.startupShow = readShowSetup(opened).customShow ?? undefined
  }
  // PowerPoint's Show without animation is the motion policy never (motion.md, 9.27)
  if (!readShowAnimation(opened)) doc.motion = { ...doc.motion, policy: 'never' }
  // Loop continuously until 'Esc' (design-slide-tools.md, Present button and its menu)
  if (readShowLoop(opened)) doc.show = { ...doc.show, loop: true }
  // the deck's font embedding is the document's setting (docs/spec/font-embedding.md, 1)
  const fontEmbedding = readFontEmbedding(archive)
  if (fontEmbedding) doc.fonts = fontEmbedding
  // the deck's Document properties › Info (docs/spec/document-info.md, Editors)
  const info = readDocInfo(archive.entries)
  if (Object.keys(info).length) doc.info = info

  await finishPictures(pictures, report)
  return {
    doc,
    report: { compat: compatReasons(opened), items: [...report.values()] },
    source,
    fonts: opts.decodeFonts
      ? await opts.decodeFonts(readEmbeddedFontFiles(archive))
      : readEmbeddedFonts(archive),
  }
}
