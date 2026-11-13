// SPDX-License-Identifier: Apache-2.0
// PPTX → artboard document (docs/spec/pptx-mapping.md, Import). Geometry comes from
// the pptx-render tree at 6350 EMU per px; text and styles come from the engine model.
import {
  createDocument,
  createImage,
  createLine,
  markImported,
  ADJUSTABLE,
  absoluteCommands,
  MASKS,
  maskOutline,
  shapeForPreset,
  connectionSites,
  connectorBox,
  connectorEnds,
  createShape,
  createText,
  normalizeText,
  textParagraphs,
  NUMBER_STYLES,
  safeLinkUrl,
  uid,
  warpDrawn,
  warpGlyphwise,
  type ArtboardDocument,
  type BackgroundImage,
  type Effects,
  type MasterPage,
  type NumberStyle,
  type TransitionEffect,
  type CanvasElement,
  type AnimationEffect,
  type ElementAnimation,
  type ElementLink,
  type Fill,
  type GroupElement,
  type ImageElement,
  type ImageZoom,
  type LineCap,
  type LineElement,
  type Page,
  type PlaceholderRole,
  type SlideLayout,
  type Shadow,
  type ShapeElement,
  type TextElement,
  type TextRun,
} from '@gladoffice/artboard/model'
import {
  elementSpid,
  getElementLink,
  getSlideAnimations,
  listMasterParts,
  listSlideLayouts,
  parseMasterPart,
  type SlideLayoutInfo,
  isMediaEffect,
  getSections,
  getSlideAdvanceTime,
  getSlideHidden,
  getSlideNotes,
  getSlideTransition,
  openPptx,
  type LinkTarget,
  type Paragraph,
  type PictureElement as PptxPicture,
  type OpenedPptx,
  type Slide,
  type SlideAnimation,
  type SlideElement,
  type TableElement as PptxTable,
  type TextBody,
  type TextElement as PptxText,
  type TextRun as PptxRun,
} from '@gladoffice/pptx-engine'
import {
  buildRenderSlide,
  imageSizeFromBytes,
  type ArrowEndRender,
  type ChartRenderNode,
  type FontMetricsProvider,
  type GroupRenderNode,
  type PictureRenderNode,
  type RenderFill,
  type RenderNode,
  type RenderShadow,
  type RenderStroke,
  type RenderTextLayout,
  type ShapeRenderNode,
  type TableRenderNode,
} from '@gladoffice/pptx-render'
import { assertXmlPartsWithinLimit } from '@gladoffice/platform/zip-parts'
import { chartSvg } from './chart-svg'
import { NATIVE_TRANSITIONS } from './transitions'
import { chartData, chartRepresentable } from './chart'
import { chartExSvg, parseChartEx } from './chartex'
import { mediaFromPart } from './media'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { normalizedTimingXml, readMediaTiming } from './media-timing'
import { readEffectSounds, readTransitionSound } from './sounds'
import { compatReasons, type CompatReason } from './compat'
import { tableFrom, type ImportedCell } from './table'
import {
  keepTableStyle,
  styledTable,
  tableStyleContext,
  type TableStyleContext,
} from './table-styles'
import { polygonPath, roundRectPath, viewBoxPath } from './svg-path'
import { readDefaultShape } from './defaults'
import { readGuides } from './guides'
import { readCustomShows } from './custom-shows'
import { readShowAnimation } from './show-props'
import { EMU_PER_PX } from './units'
import { partPath } from './part-path'
import { readComments, type CommentRef } from './comments'
import { pictureRecolor } from './recolor'
import { readEmbeddedFontFiles, readEmbeddedFonts, type EmbeddedFont } from './embedded-fonts'
import { readTheme } from './theme'
import { frameFields, frameMarkers } from './frame'

export interface ImportReportItem {
  /** e.g. 'text.vertical-align', 'picture.stretched-crop' */
  code: string
  severity: 'info' | 'approx' | 'lost'
  /** 0-based */
  slide: number
  count: number
}

export interface ImportReport {
  /** what the editor cannot edit yet: shown as a picture or placeholder, kept on save */
  compat: CompatReason[]
  items: ImportReportItem[]
}

/**
 * Where each page and top-level element came from, for saving onto the original
 * (docs/spec/pptx-mapping.md, Saving onto the original): the slide part of a page, and
 * per element the shape ids (`p:cNvPr id`) it was written as, or `decoration` (drawn by
 * the master or layout).
 */
export interface PptxSource {
  pages: Record<
    string,
    {
      slide: string
      elements: Record<string, number[] | 'decoration'>
      /** each child of a top-level group: the shape ids of what it is in that group */
      children?: Record<string, number[]>
      /** each comment's place in the slide's comments part */
      comments?: Record<string, CommentRef>
    }
  >
  /** master pages by id: the master or layout part, and each element's shape ids there */
  masters?: Record<string, { part: string; elements: Record<string, number[]> }>
}

export interface ImportOptions {
  /** document name, usually the file name without its extension */
  name?: string
  /** EMF, WMF and TIFF → a data URL the browser can draw; without it they import as empty frames */
  rasterize?: (bytes: Uint8Array, ext: string) => Promise<string | null>
  /** font metrics for text layout (vertical anchors); heuristic metrics without it */
  metrics?: FontMetricsProvider
  /**
   * Decodes the embedded fonts as stored (`decodeEmbeddedFonts`), for example in a
   * worker: a large compressed font takes seconds. Without it they decode here.
   */
  decodeFonts?: (files: EmbeddedFont[]) => Promise<EmbeddedFont[]>
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
  svg: 'image/svg+xml',
}
const RASTERIZE = new Set(['emf', 'wmf', 'emz', 'wmz', 'tif', 'tiff'])
/** a data URL of a picture the browser cannot draw: its extension */
const RASTER_URL = /^data:image\/(?:x-)?(emf|wmf|emz|wmz|tiff?);base64,/
const extOf = (path: string) => path.split('.').pop()!.toLowerCase()

/** engine colours are `#RRGGBB(AA)`; artboard documents write lower case */
const css = (color: string | undefined, fallback = '#000000') => (color ?? fallback).toLowerCase()
const round = (n: number) => Math.round(n * 100) / 100
/** PowerPoint's date and time field types (datetime1–datetime13) */
const DATE_FIELD_TYPE = /^datetime(?:[1-9]|1[0-3])$/

const ARROW_CAPS: Record<ArrowEndRender['type'], LineCap> = {
  arrow: 'arrow',
  triangle: 'triangle',
  stealth: 'stealth',
  oval: 'circle',
  diamond: 'diamond',
}

interface SlideContext {
  index: number
  /** engine elements by id, including group children, decorations and table cells */
  byId: Map<string, SlideElement>
  pageIds: string[]
  report: Map<string, ImportReportItem>
  /** metafiles to rasterize once every page exists, shared by slides and master pages: a
   * picture's bytes and extension, and what to do with the raster (null: a miss) */
  pictures: Array<{
    bytes: () => Uint8Array | undefined
    ext: string
    done: (url: string | null) => void
  }>
  /** imported elements by their pptx shape id, for animations */
  bySpid: Map<number, CanvasElement>
  /** the children of a slide's groups by element id: their shape id in the group */
  childSpids?: Map<string, number>
  /** element links of the slide's top-level elements, by engine element id */
  links: Map<string, LinkTarget>
  media: Map<string, Uint8Array>
  /** the chartex part a chart frame points at, as text */
  chartExXml?: (el: SlideElement) => string | null
  /** a PowerPoint 365 3D model block as the 3D model element over its frame (scene3d-embed.md, Files) */
  model3d?: (
    el: SlideElement,
  ) =>
    | ((
        box: { x: number; y: number; width: number; height: number },
        poster: string | undefined,
      ) => CanvasElement)
    | null
  /** the deck's theme accents, for charts drawn here */
  palette?: string[]
  /** Theme and custom definitions for this slide's tables. */
  tableStyles: TableStyleContext
  /** the page size in px */
  size: { width: number; height: number }
  /** shapes marked as empty picture frames, by engine element id: their marker */
  frames?: Map<string, string>
  /** connectors glued to shapes, resolved once the slide's elements exist */
  glue?: Array<{ line: LineElement; connection: NonNullable<PptxText['connection']> }>
}

function note(ctx: SlideContext, code: string, severity: ImportReportItem['severity']) {
  const key = `${ctx.index}|${code}`
  const item = ctx.report.get(key)
  if (item) item.count += 1
  else ctx.report.set(key, { code, severity, slide: ctx.index, count: 1 })
}

function indexElements(els: SlideElement[] | undefined, into: Map<string, SlideElement>) {
  for (const el of els ?? []) {
    into.set(el.id, el)
    if (el.type === 'group') indexElements(el.children, into)
    if (el.type === 'passthrough') indexElements(el.previewShapes, into)
  }
}

/** the shapes of these top-level elements, group children included, marked as empty
 * picture frames (docs/spec/pptx-mapping.md, Empty picture frames) */
function indexFrames(els: SlideElement[] | undefined, into: Map<string, string>) {
  for (const top of els ?? []) {
    const markers = frameMarkers(top.anchor?.originalXml ?? '')
    if (!markers.size) continue
    const visit = (el: SlideElement) => {
      const spid = elementSpid(el) ?? (Number(el.nvId) || null)
      const marker = spid != null ? markers.get(spid) : undefined
      if (marker && el.type !== 'group') into.set(el.id, marker)
      if (el.type === 'group') el.children.forEach(visit)
    }
    visit(top)
  }
}

/** a picture fill of a slide (`background`) or a shape (`fill`), as the artboard keeps it */
function pictureFill(
  bg: Extract<RenderFill, { kind: 'image' }>,
  ctx: SlideContext,
  what: 'background' | 'fill',
): BackgroundImage | undefined {
  // a shape's metafile or TIFF fill waits for the raster callback, with no picture yet
  const raster = what === 'fill' && bg.dataUrl ? RASTER_URL.exec(bg.dataUrl)?.[1] : undefined
  if (raster) return { src: '', mode: bg.mode }
  if (!bg.dataUrl || !/^data:image\/(png|jpeg|gif|webp|bmp|svg\+xml);/.test(bg.dataUrl)) {
    note(ctx, `${what}.picture`, 'lost')
    return undefined
  }
  const image: BackgroundImage = { src: bg.dataUrl, mode: bg.mode }
  if (bg.mode === 'tile' && bg.tile) {
    const size = imageSizeFromBytes(headBytes(bg.dataUrl))
    if (size)
      image.tile = {
        width: Math.max(1, round(size.w * bg.tile.scaleX)),
        height: Math.max(1, round(size.h * bg.tile.scaleY)),
      }
    // tiles start at the top left; PowerPoint may offset or align them elsewhere
    if (!size || bg.tile.txPx || bg.tile.tyPx || (bg.tile.algn && bg.tile.algn !== 'tl'))
      note(ctx, `${what}.tile`, 'approx')
  }
  if (bg.alpha != null && bg.alpha < 1) image.transparency = round(1 - bg.alpha)
  if (bg.duotone || bg.lum || bg.clrChange || bg.biLevel != null || bg.fillRect)
    note(ctx, `${what}.recolor`, 'approx')
  return image
}

/** the start of a base64 data URL's bytes: enough for a PNG or JPEG header */
function headBytes(url: string): Uint8Array {
  const b64 = url.slice(url.indexOf(',') + 1, url.indexOf(',') + 1 + 262144)
  return fromBase64(b64.slice(0, b64.length - (b64.length % 4)))
}

const fill = (f: RenderFill, ctx: SlideContext): Fill => {
  switch (f.kind) {
    case 'solid':
      return css(f.color)
    case 'gradient':
      if (f.scaled) note(ctx, 'fill.gradient-scaled', 'approx')
      return {
        type: f.radial ? 'radial' : 'linear',
        angle: round((f.angleDeg + 90) % 360),
        stops: f.stops.map((s) => ({ color: css(s.color), offset: s.pos })),
      }
    case 'pattern':
      note(ctx, 'fill.pattern', 'approx')
      return css(f.fg)
    case 'image':
      note(ctx, 'fill.picture', 'approx')
      return 'transparent'
    default:
      return 'transparent'
  }
}

/** PowerPoint's outer, inner and perspective shadows (docs/spec/editors.md, effects) */
const shadow = (s: RenderShadow | undefined): Shadow | undefined => {
  if (!s) return undefined
  const fine = (n: number) => Math.round(n * 1e4) / 1e4 || 0
  const out: Shadow = {
    x: round(s.offsetX) || 0,
    y: round(s.offsetY) || 0,
    blur: round(s.blurPx),
    color: css(s.color),
  }
  if (s.inner) out.inner = true
  if (s.scaleX != null && s.scaleX !== 1) out.sx = fine(s.scaleX)
  if (s.scaleY != null && s.scaleY !== 1) out.sy = fine(s.scaleY)
  if (s.skewXDeg) out.kx = fine(s.skewXDeg)
  if (s.skewYDeg) out.ky = fine(s.skewYDeg)
  if ((out.sx !== undefined || out.sy !== undefined || out.kx || out.ky) && s.algn)
    out.align = s.algn
  return out
}

const strokeStyle = (s: RenderStroke): 'solid' | 'dashed' | 'dotted' | 'dash-dot' =>
  !s.dashPreset || s.dashPreset === 'solid'
    ? 'solid'
    : /^(sysDot|dot)$/.test(s.dashPreset)
      ? 'dotted'
      : /DashDot$|^dashDot$/i.test(s.dashPreset)
        ? 'dash-dot'
        : 'dashed'

/** a shape outline's gradient, cap, join and compound type (docs/spec/editors.md) */
function strokeLook(s: RenderStroke): Partial<ShapeElement> {
  const g = s.gradient
  return {
    ...(s.dash && s.dashPreset
      ? { strokeDash: { preset: s.dashPreset, values: s.dash.map((v) => v / s.widthPx) } }
      : {}),
    ...(g && g.stops.length >= 2
      ? {
          strokeGradient: {
            type: 'linear' as const,
            angle: round((g.angleDeg + 90) % 360),
            stops: g.stops.map((st) => ({ color: css(st.color), offset: st.pos })),
          },
        }
      : {}),
    ...(s.cap === 'round' || s.cap === 'square' ? { strokeCap: s.cap } : {}),
    ...(s.join === 'bevel' || s.join === 'miter' ? { strokeJoin: s.join } : {}),
    ...(s.compound && s.compound !== 'sng' ? { strokeCompound: s.compound } : {}),
  }
}

/** glow, soft edges and reflection a box without a shape or picture cannot keep */
function effects(node: ShapeRenderNode | PictureRenderNode, ctx: SlideContext) {
  if (node.glow) note(ctx, 'effect.glow', 'approx')
  if (node.reflection) note(ctx, 'effect.reflection', 'approx')
  if (node.softEdgePx) note(ctx, 'effect.soft-edge', 'approx')
}

/** PowerPoint's glow, soft edges and reflection as a shape's or picture's (schema 3) */
function fxOf(node: ShapeRenderNode | PictureRenderNode): Effects {
  const r = node.reflection
  return {
    ...(node.glow ? { glow: { color: css(node.glow.color), size: round(node.glow.blurPx) } } : {}),
    ...(node.softEdgePx ? { softEdge: round(node.softEdgePx) } : {}),
    ...(r
      ? {
          reflection: {
            size: round(Math.min(1, Math.max(0, r.endPos))),
            distance: round(r.distPx),
            transparency: round(Math.min(1, Math.max(0, 1 - r.startAlpha))),
          },
        }
      : {}),
  }
}

// ── text ────────────────────────────────────────────────────────────────

interface RunStyle {
  fontFamily: string
  fontSize: number
  fontWeight: number
  italic: boolean
  underline: boolean
  strike: boolean
  color: string
  letterSpacing: number
  baseline: 'none' | 'super' | 'sub'
  textTransform: 'none' | 'uppercase'
  href: string
  highlight: string
}
const STYLE_KEYS = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'italic',
  'underline',
  'strike',
  'color',
  'letterSpacing',
  'baseline',
  'textTransform',
  'href',
  'highlight',
] as const

function runStyle(run: PptxRun, fallbackFamily: string, pageIds: string[] = []): RunStyle {
  // nominal sizes: a shrinking box keeps PowerPoint's scale apart (`fontScale`)
  const pt = run.fontSize ?? 18
  return {
    fontFamily: run.fontFamily ?? fallbackFamily,
    fontSize: round(pt * 2),
    fontWeight: run.bold ? 700 : 400,
    italic: !!run.italic,
    underline: !!run.underline,
    strike: !!run.strike,
    color: css(run.color),
    letterSpacing: run.letterSpacing ? round((run.letterSpacing / pt) * 1000) / 1000 : 0,
    baseline: run.baseline ? (run.baseline > 0 ? 'super' : 'sub') : 'none',
    textTransform: run.cap === 'all' ? 'uppercase' : 'none',
    href: runHref(run.hyperlink, pageIds),
    highlight: run.highlight ? css(run.highlight) : '',
  }
}

/** a run's link as the artboard keeps it: `page:<id>` or a safe web address */
function runHref(target: string | undefined, pageIds: string[]): string {
  if (!target) return ''
  const slide = /^slide:(\d+)$/.exec(target)
  if (slide) {
    const page = pageIds[Number(slide[1])]
    return page ? `page:${page}` : ''
  }
  return safeLinkUrl(target) ?? ''
}

/** artboard paragraphs from engine paragraphs; `\n` (a soft break) starts a new one */
function textRuns(body: TextBody, layout: RenderTextLayout | undefined, pageIds: string[] = []) {
  const fallback =
    layout?.lines.flatMap((l) => l.runs).find((r) => !r.isBullet)?.fontFamily ?? 'Calibri'
  const paragraphs: Array<Array<TextRun & RunStyle>> = []
  const source: Paragraph[] = []
  /** whether each artboard paragraph starts or ends its pptx paragraph (soft breaks split one) */
  const edges: Array<{ first: boolean; last: boolean }> = []
  for (const p of body.paragraphs) {
    let first = true
    let line: Array<TextRun & RunStyle> = []
    const mark = p.runs.find((r) => r.paraMark) ?? p.runs[0]
    for (const run of p.runs) {
      if (run.paraMark) continue
      const style = runStyle(run, fallback, pageIds)
      const parts = run.text.split('\n')
      parts.forEach((part, i) => {
        if (i > 0) {
          paragraphs.push(line)
          source.push(p)
          edges.push({ first, last: false })
          first = false
          line = []
        }
        if (part) line.push({ text: part, ...style })
      })
    }
    if (!line.length) line.push({ text: '', ...runStyle(mark ?? { text: '' }, fallback, pageIds) })
    paragraphs.push(line)
    source.push(p)
    edges.push({ first, last: true })
  }
  return { paragraphs, source, edges }
}

/** the most common value of each style key, weighted by characters */
function commonStyle(runs: RunStyle[]): RunStyle {
  const out: Record<string, unknown> = {}
  for (const k of STYLE_KEYS) {
    const counts = new Map<unknown, number>()
    for (const r of runs)
      counts.set(r[k], (counts.get(r[k]) ?? 0) + Math.max(1, (r as TextRun).text?.length ?? 0))
    out[k] = [...counts].sort((a, b) => b[1] - a[1])[0]![0]
  }
  return out as unknown as RunStyle
}

function textLink(body: TextBody, ctx: SlideContext): ElementLink | undefined {
  const runs = body.paragraphs.flatMap((p) => p.runs).filter((r) => r.text.trim())
  const target = runs[0]?.hyperlink
  if (!target) return undefined
  // links on part of the text stay on their runs
  if (!runs.every((r) => r.hyperlink === target)) return undefined
  const slide = /^slide:(\d+)$/.exec(target)
  if (slide) {
    const page = ctx.pageIds[Number(slide[1])]
    return page ? { page } : undefined
  }
  const url = safeLinkUrl(target)
  return url ? { url } : undefined
}

/**
 * A text element for a text body inside `box` (local px). Returns null for a body with
 * no text, unless `empty` (an empty placeholder, which shows its prompt).
 */
function textElement(
  body: TextBody,
  layout: RenderTextLayout | undefined,
  box: { x: number; y: number; w: number; h: number },
  ctx: SlideContext,
  name?: string,
  empty = false,
): TextElement | null {
  const blank = !body.paragraphs.some((p) => p.runs.some((r) => !r.paraMark && r.text.trim()))
  if (blank && !empty) return null
  if (body.extrusion3d) note(ctx, 'text.layout', 'approx')
  // WordArt warp: arches, circles and waves draw along their path, envelopes glyph by
  // glyph (approx), the buttons unwarped (approx)
  const warp = body.txWarp && body.txWarp.prst !== 'textNoShape' ? body.txWarp : undefined
  if (warp && (!warpDrawn(warp.prst) || warpGlyphwise(warp.prst))) note(ctx, 'text.warp', 'approx')
  // text direction and columns (schema 3)
  const vertical: TextElement['vertical'] =
    body.vert === 'vert'
      ? 'vert'
      : body.vert === 'vert270'
        ? 'vert270'
        : body.vert
          ? 'stacked'
          : undefined
  const columns = Math.min(16, Math.max(1, Math.round(body.numCol ?? 1)))
  const { paragraphs, source, edges } = textRuns(body, layout, ctx.pageIds)
  const all = paragraphs.flat()
  // links belong to runs (or the whole element), never to the box's base style
  const { href: _href, textTransform, ...base } = commonStyle(all)
  const p0 = source.find((_, i) => paragraphs[i]!.some((r) => r.text)) ?? source[0]!
  if (all.some((r) => r.fontFamily !== base.fontFamily)) note(ctx, 'text.mixed-fonts', 'info')
  const runs = body.paragraphs.flatMap((p) => p.runs).filter((r) => !r.paraMark && r.text)
  // a box that holds only the slide number (or a date) is that field
  const only = (test: (f: string) => boolean) =>
    runs.length > 0 && runs.every((r) => (r.field && test(r.field)) || !r.text.trim())
  const slideNumber = only((f) => f === 'slidenum')
  const date = !slideNumber && only((f) => f.startsWith('datetime'))
  if (runs.some((r) => r.field) && !slideNumber && !date) note(ctx, 'text.field', 'info')
  if (runs.some((r) => r.rawXml)) note(ctx, 'text.math', 'approx')
  if (runs.some((r) => r.latinFont && r.eaFont && r.latinFont !== r.eaFont))
    note(ctx, 'text.second-font', 'info')

  // the box takes the most common alignment; paragraphs that differ keep their own
  const aligns = new Map<string, number>()
  for (const p of source) aligns.set(p.align ?? 'left', (aligns.get(p.align ?? 'left') ?? 0) + 1)
  const boxAlign = [...aligns].sort((a, b) => b[1] - a[1])[0]![0] as TextElement['align']
  const pt = base.fontSize / 2
  const lineHeight = p0.lineExact
    ? round(p0.lineExact / pt)
    : round((1.2 * (p0.lineHeight ?? 100)) / 100)
  const bullet = p0.bullet?.type
  const listStyle =
    bullet === 'char' || bullet === 'blip' ? 'bullet' : bullet === 'number' ? 'number' : undefined
  // the symbol (a single character), its colour and size; the numbering style and start
  const b = p0.bullet
  const char = bullet === 'char' && b?.char && [...b.char].length === 1 ? b.char : undefined
  const numberStyle = NUMBER_STYLES.includes(b?.numType as NumberStyle)
    ? (b!.numType as NumberStyle)
    : undefined
  const listLook = {
    ...(char && char !== '•' ? { bulletChar: char } : {}),
    ...(b?.color && listStyle ? { bulletColor: css(b.color) } : {}),
    ...(b?.sizePct && b.sizePct !== 100 && listStyle
      ? { bulletSize: Math.min(400, Math.max(25, Math.round(b.sizePct))) }
      : {}),
    ...(bullet === 'number' && numberStyle && numberStyle !== 'arabicPeriod'
      ? { numberStyle }
      : {}),
    ...(bullet === 'number' && b?.startAt && b.startAt > 1 ? { numberStart: b.startAt } : {}),
  }
  if (runs.some((r) => r.cap === 'small')) note(ctx, 'text.small-caps', 'approx')
  // Shrink text on overflow keeps PowerPoint's cached scale (docs/spec/editors.md)
  const shrink = body.autofit === 'shrink'
  const exact = (n: number) => Math.round(n * 1e5) / 1e5
  const fontScale = shrink && body.fontScale && body.fontScale < 1 ? exact(body.fontScale) : 0
  const lnSpcReduction = shrink && body.lnSpcReduction ? exact(body.lnSpcReduction) : 0

  // the box is PowerPoint's; its internal margins pad the text
  const ins = layout?.insets ?? { l: 0, t: 0, r: 0, b: 0 }
  const insets = { l: round(ins.l), t: round(ins.t), r: round(ins.r), b: round(ins.b) }
  const padded = insets.l || insets.t || insets.r || insets.b
  // a box that grows with its text has nothing to align; a fixed one keeps its anchor
  const autoHeight = body.autofit === 'resize'
  const anchor = layout?.anchor ?? body.anchor ?? 'top'

  const el = createText({
    x: round(box.x),
    y: round(box.y),
    width: round(Math.max(1, box.w)),
    height: round(Math.max(1, box.h)),
    ...(padded ? { insets } : {}),
    ...(body.wrap === false ? { wrap: false } : {}),
    ...base,
    align: boxAlign,
    lineHeight,
    autoHeight,
    ...(shrink ? { autofit: 'shrink' as const } : {}),
    ...(fontScale ? { fontScale } : {}),
    ...(lnSpcReduction ? { lnSpcReduction } : {}),
    ...(!autoHeight && anchor !== 'top' ? { verticalAlign: anchor } : {}),
    // vertical text and columns fill their box: it keeps its size
    ...(vertical ? { vertical, autoHeight: false } : {}),
    ...(columns > 1
      ? { columns, columnGap: round((body.spcCol ?? 0) / EMU_PER_PX), autoHeight: false }
      : {}),
    ...(listStyle ? { listStyle, ...listLook } : {}),
    ...(textTransform === 'uppercase' ? { textTransform } : {}),
    ...(warp
      ? {
          warp: { preset: warp.prst, ...(warp.adj ? { adj: { ...warp.adj } } : {}) },
          // a warped box's text fills the box
          autoHeight: false,
        }
      : {}),
    ...(name ? { name } : {}),
  })
  // a text outline (WordArt) all the text shares is the box's
  const outline = runs[0]?.outline
  if (
    outline &&
    runs.every((r) => r.outline?.color === outline.color && r.outline.widthEmu === outline.widthEmu)
  ) {
    el.strokeColor = css(outline.color)
    el.strokeWidth = round(outline.widthEmu / EMU_PER_PX)
  } else if (runs.some((r) => r.outline)) note(ctx, 'text.outline', 'approx')
  const link = textLink(body, ctx)
  if (link) el.link = link
  if (slideNumber) el.field = 'slide-number'
  if (date) el.field = 'date'
  const dateType = date ? runs.find((r) => r.field)?.field : undefined
  if (dateType && DATE_FIELD_TYPE.test(dateType) && dateType !== 'datetime1')
    el.fieldType = dateType
  // each paragraph's own alignment, spacing and level (schema 3); a soft break keeps
  // the spacing on the outer ends of its pptx paragraph
  const spacing = (pts: number | undefined, pct: number | undefined, line: RunStyle[]) => {
    const size = line[0]?.fontSize ?? base.fontSize
    const px = pts ? pts * 2 : pct ? (pct / 100) * 1.2 * size : 0
    return px > 0 ? round(px) : undefined
  }
  const listLines = layout?.lines.filter((l) => l.paraStart)
  const hasMarkers = body.paragraphs.some((p) => p.bullet && p.bullet.type !== 'none')
  el.paragraphs = paragraphs.map((line, i) => {
    const p = source[i]!
    const { first, last } = edges[i]!
    const before = first ? spacing(p.spaceBefore, p.spaceBeforePct, line) : undefined
    const after = last ? spacing(p.spaceAfter, p.spaceAfterPct, line) : undefined
    const laid = listLines?.[body.paragraphs.indexOf(p)]
    const glyph = first ? laid?.runs.find((r) => r.isBullet) : undefined
    // Wingdings' check code has no glyph in ordinary fonts; keep its Unicode equivalent.
    const check = glyph?.fontFamily === 'Wingdings' && glyph.text === '\uf0fc'
    // where the layout put a centred or right-aligned line is not its indent: take the
    // paragraph's own (docs/spec/pptx-mapping.md, SmartArt)
    const aligned = !p.align || p.align === 'left' || p.align === 'justify'
    const marL = (p.marL ?? 0) / EMU_PER_PX
    const at = {
      x: round(aligned ? (glyph?.x ?? 0) : Math.max(0, marL + (p.indent ?? 0) / EMU_PER_PX)),
      indent: round(aligned ? (laid?.runs.find((r) => !r.isBullet)?.x ?? 0) : marL),
    }
    const marker =
      hasMarkers && laid
        ? {
            text: check ? '✓' : (glyph?.text ?? ''),
            fontFamily: check
              ? base.fontFamily
              : p.bullet?.font && !p.bullet.font.startsWith('+')
                ? p.bullet.font
                : (glyph?.fontFamily ?? base.fontFamily),
            fontSize: (glyph?.fontSizePx ?? base.fontSize) / (layout?.fontScale ?? 1),
            color: css(glyph?.color ?? base.color),
            ...at,
            width: round(glyph?.widthPx ?? 0),
            height: round(glyph?.ascentPx ?? 0),
            ...(glyph?.image ? { image: glyph.image } : {}),
            // the line after a soft break has no marker and keeps the count
            ...(first ? {} : { soft: true }),
            // a number keeps its scheme and start: it is counted again where it draws
            ...(glyph?.numType ? { numType: glyph.numType } : {}),
            ...(glyph?.numType && glyph.startAt && glyph.startAt > 1
              ? { startAt: glyph.startAt }
              : {}),
          }
        : undefined
    return {
      ...(marker ? { marker } : {}),
      align: p.align ?? 'left',
      ...(before ? { spaceBefore: before } : {}),
      ...(after ? { spaceAfter: after } : {}),
      ...(p.level ? { level: Math.min(8, p.level) } : {}),
      ...(p.rtl ? { rtl: true } : {}),
      // a box that links as a whole carries the link itself, not on each run
      runs: line.map(({ href, ...r }) => (href && !link ? { ...r, href } : r)),
    }
  })
  el.text = paragraphs.map((line) => line.map((r) => r.text).join('')).join('\n')
  normalizeText(el)
  return el
}

// ── nodes ───────────────────────────────────────────────────────────────

function placed(el: CanvasElement, node: RenderNode): CanvasElement {
  el.rotation = round(node.box.rotationDeg)
  return el
}

function shapeNode(node: ShapeRenderNode, ctx: SlideContext): CanvasElement | null {
  const src = ctx.byId.get(node.sourceId) as PptxText | undefined
  const name = src?.name
  const { x, y, w, h } = node.box
  if (node.line) {
    effects(node, ctx)
    return lineNode(node, ctx)
  }
  // a straight-on top bevel draws as a lighting gradient; other 3-D draws flat
  const scene = src?.scene3d
  const bevel = scene?.bevelTop
  const flatBevel =
    !!bevel && !scene!.extrusionEmu && !scene!.cameraRot && /Front$/.test(scene!.cameraPreset)
  if (bevel) note(ctx, 'shape.bevel', 'approx')
  if (node.extrusion && !flatBevel) note(ctx, 'shape.3d', 'approx')
  if (node.fillOverlay) note(ctx, 'fill.overlay', 'approx')
  const body = src?.text
  const local = { x: 0, y: 0, w, h }
  if (node.fill.kind === 'none' && !(node.stroke && node.stroke.widthPx > 0)) {
    // text only; a no-fill box's shadow falls on the glyphs
    if (!body) return null
    effects(node, ctx)
    // an empty placeholder comes as an empty box; one without a role goes (markPlaceholders)
    const text = textElement(body, node.text, { x, y, w, h }, ctx, name, !!node.placeholder)
    if (!text) return null
    const sh = shadow(node.shadow)
    if (sh) text.shadow = sh
    if (node.placeholder && text.text) note(ctx, 'placeholder.flattened', 'info')
    return placed(text, node)
  }

  const prst = src?.presetGeometry ?? (src?.customGeometry ? undefined : 'rect')
  const pill = prst === 'roundRect' && (node.cornerRadiusPx ?? 0) >= Math.min(w, h) / 2 - 0.5
  // a preset the library draws (all of PowerPoint's) keeps its adjustments and draws from
  // them; a freeform comes as its path
  const library = !pill && prst ? shapeForPreset(prst) : undefined
  const adjustable = library ? ADJUSTABLE[library] : undefined
  const exact = pill || !!library
  const shapeId = pill ? 'pill' : (library ?? 'rect')
  const path = exact ? undefined : outline(node, w, h)
  if (!exact && !path) note(ctx, 'shape.preset', 'approx')
  if (!exact && node.fill.kind !== 'none' && (node.fillPathData || node.strokePathData))
    note(ctx, 'shape.open-path', 'approx')
  // a picture or texture fill (docs/spec/editors.md, Picture and texture fill)
  const picture = node.fill.kind === 'image' ? pictureFill(node.fill, ctx, 'fill') : undefined
  // a pattern fill: PowerPoint's preset in its two colours
  const pattern =
    node.fill.kind === 'pattern'
      ? { preset: node.fill.preset, fg: css(node.fill.fg), bg: css(node.fill.bg) }
      : undefined
  const stroke = node.stroke && node.stroke.widthPx > 0 ? node.stroke : undefined
  const shape = createShape({
    shapeId,
    ...(path ? { path } : {}),
    x: round(x),
    y: round(y),
    width: round(w),
    height: round(h),
    fill: picture ? 'transparent' : pattern ? pattern.fg : fill(node.fill, ctx),
    ...(picture ? { fillImage: picture } : {}),
    ...(pattern ? { fillPattern: pattern } : {}),
    ...(bevel
      ? {
          bevel: {
            width: round(bevel.wEmu / EMU_PER_PX),
            height: round(bevel.hEmu / EMU_PER_PX),
            preset: bevel.preset,
          },
        }
      : {}),
    strokeWidth: stroke ? round(stroke.widthPx) : 0,
    ...(stroke
      ? { stroke: css(stroke.color), strokeStyle: strokeStyle(stroke), ...strokeLook(stroke) }
      : {}),
    ...(node.box.flipH ? { flipH: true } : {}),
    ...(node.box.flipV ? { flipV: true } : {}),
    ...(name ? { name } : {}),
    ...(adjustable
      ? { adjust: { ...adjustable.defaults, ...pick(src?.adjust, adjustable.defaults) } }
      : {}),
  })
  if (picture && !picture.src) {
    const url = (node.fill as Extract<RenderFill, { kind: 'image' }>).dataUrl!
    ctx.pictures.push({
      bytes: () => fromBase64(url.slice(url.indexOf(',') + 1)),
      ext: RASTER_URL.exec(url)![1]!,
      done: (raster) => {
        if (raster) shape.fillImage = { ...picture, src: raster }
        else {
          delete shape.fillImage
          note(ctx, 'fill.picture', 'lost')
        }
      },
    })
  }
  const sh = shadow(node.shadow)
  if (sh) shape.shadow = sh
  Object.assign(shape, fxOf(node))
  // ink drawn here (or PowerPoint's ink converted to shapes): a freeform with no fill named
  // as ink is ink again, which the eraser removes
  if (
    path &&
    /^(none|transparent)$/.test(shape.fill as string) &&
    /^(Ink|Highlighter)\b/.test(name ?? '')
  ) {
    shape.ink = true
    // a highlighter's translucency came as its stroke's alpha
    const stroke = shape.stroke ?? ''
    if (/^#[0-9a-f]{8}$/.test(stroke)) {
      shape.opacity = round(parseInt(stroke.slice(7), 16) / 255)
      shape.stroke = stroke.slice(0, 7)
    }
  }
  const text = body ? textElement(body, node.text, local, ctx, name) : null
  if (node.placeholder && text) note(ctx, 'placeholder.flattened', 'info')
  if (!text) return placed(shape, node)
  // a shape with text is the shape and its text, grouped (Decisions 6)
  shape.x = 0
  shape.y = 0
  const group: GroupElement = {
    id: uid(),
    type: 'group',
    x: round(x),
    y: round(y),
    width: round(w),
    height: round(h),
    rotation: round(node.box.rotationDeg),
    opacity: 1,
    children: [shape, text],
    ...(name ? { name } : {}),
  }
  return group
}

/** a shape's outline from the render tree, as a path in the 0 0 100 100 viewBox */
function outline(node: ShapeRenderNode, w: number, h: number): string | undefined {
  if (w <= 0 || h <= 0) return undefined
  const d =
    node.fill.kind === 'none'
      ? [node.pathData, node.fillPathData, node.strokePathData].filter(Boolean).join(' ')
      : (node.pathData ?? node.fillPathData ?? node.strokePathData)
  if (d) return viewBoxPath(d, w, h)
  if (node.polygonPoints?.length) return polygonPath(node.polygonPoints, w, h)
  if (node.cornerRadiusPx) return roundRectPath(node.cornerRadiusPx, w, h)
  return undefined
}

function lineNode(node: ShapeRenderNode, ctx: SlideContext): CanvasElement | null {
  const src = ctx.byId.get(node.sourceId) as PptxText | undefined
  const pts = node.line!.points
  if (pts.length < 4 || !node.stroke) return null
  const { x, y, w, h, rotationDeg } = node.box
  const cx = x + w / 2
  const cy = y + h / 2
  const rad = (rotationDeg * Math.PI) / 180
  const at = (px: number, py: number) => {
    const dx = x + px - cx
    const dy = y + py - cy
    return [
      cx + dx * Math.cos(rad) - dy * Math.sin(rad),
      cy + dx * Math.sin(rad) + dy * Math.cos(rad),
    ]
  }
  const [x1, y1] = at(pts[0]!, pts[1]!)
  const [x2, y2] = at(pts[pts.length - 2]!, pts[pts.length - 1]!)
  const length = Math.hypot(x2! - x1!, y2! - y1!)
  const width = round(node.stroke.widthPx)
  const height = Math.max(24, width * 4)
  const head = node.line!.headEnd
  const tail = node.line!.tailEnd
  // PowerPoint's connectors: elbows and curves keep their kind, a glued line its glue
  const preset = src?.presetGeometry ?? ''
  const kind = /^bentConnector/.test(preset)
    ? 'elbow'
    : /^curvedConnector/.test(preset)
      ? 'curved'
      : src?.connection
        ? 'straight'
        : null
  if (kind) {
    // three-segment elbows and curves are drawn exactly; the others approximately
    if (kind !== 'straight' && !preset.endsWith('3')) note(ctx, 'line.connector-shape', 'approx')
    const box = connectorBox({ x: x1!, y: y1! }, { x: x2!, y: y2! })
    const quarter = Math.round((((rotationDeg % 360) + 360) % 360) / 90) % 2 === 1
    const line = createLine({
      x: round(box.x),
      y: round(box.y),
      width: round(box.width),
      height: round(box.height),
      stroke: css(node.stroke.color),
      strokeWidth: width,
      strokeStyle: strokeStyle(node.stroke),
      ...lineCompound(node.stroke),
      startCap: head ? ARROW_CAPS[head.type] : 'none',
      endCap: tail ? ARROW_CAPS[tail.type] : 'none',
      ...(head
        ? { startCapSize: { length: head.lengthPx / width, width: head.widthPx / width } }
        : {}),
      ...(tail
        ? { endCapSize: { length: tail.lengthPx / width, width: tail.widthPx / width } }
        : {}),
      connector: {
        kind,
        ...(quarter && kind !== 'straight' ? { vertical: true } : {}),
        ...(box.flipH ? { flipH: true } : {}),
        ...(box.flipV ? { flipV: true } : {}),
      },
      ...(src?.name ? { name: src.name } : {}),
    })
    if (src?.connection) (ctx.glue ??= []).push({ line, connection: src.connection })
    return line
  }
  if (pts.length > 4 || node.line!.bezier) note(ctx, 'line.connector-shape', 'approx')
  let rotation = (Math.atan2(y2! - y1!, x2! - x1!) * 180) / Math.PI
  rotation = round(((rotation % 360) + 360) % 360)
  const line = createLine({
    x: round((x1! + x2!) / 2 - length / 2),
    y: round((y1! + y2!) / 2 - height / 2),
    width: round(length),
    height,
    rotation: rotation > 180 ? round(rotation - 360) : rotation,
    stroke: css(node.stroke.color),
    strokeWidth: width,
    strokeStyle: strokeStyle(node.stroke),
    ...lineCompound(node.stroke),
    startCap: head ? ARROW_CAPS[head.type] : 'none',
    endCap: tail ? ARROW_CAPS[tail.type] : 'none',
    ...(head
      ? { startCapSize: { length: head.lengthPx / width, width: head.widthPx / width } }
      : {}),
    ...(tail ? { endCapSize: { length: tail.lengthPx / width, width: tail.widthPx / width } } : {}),
    ...(src?.name ? { name: src.name } : {}),
  })
  return line
}

/** a line's compound type (`a:ln cmpd`): a double or triple rule, as on shapes */
const lineCompound = (s: RenderStroke): Partial<LineElement> => ({
  ...(s.compound && s.compound !== 'sng' ? { strokeCompound: s.compound } : {}),
  ...(s.dash && s.dashPreset
    ? { strokeDash: { preset: s.dashPreset, values: s.dash.map((v) => v / s.widthPx) } }
    : {}),
})

/** the adjustments a preset names, from the file's values */
function pick(
  values: Record<string, number> | undefined,
  names: Record<string, number>,
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const name of Object.keys(names)) if (values?.[name] !== undefined) out[name] = values[name]!
  return out
}

/**
 * Glues imported connectors to the slide's top-level elements they name. An end is glued
 * only where our connection site is where PowerPoint drew it, so a later edit never jumps
 * the line (PowerPoint's sites differ from ours on some shapes).
 */
function glueConnectors(ctx: SlideContext, elements: CanvasElement[]): void {
  for (const { line, connection } of ctx.glue ?? []) {
    const ends = connectorEnds(line)
    for (const which of ['start', 'end'] as const) {
      const ref = connection[which]
      const target = ref ? ctx.bySpid.get(ref.id) : undefined
      if (!ref || !target || !elements.includes(target)) continue
      const sites = connectionSites(target)
      const site = ref.idx % sites.length
      const at = sites[site]!
      if (Math.hypot(at.x - ends[which].x, at.y - ends[which].y) <= 2)
        line.connector![which] = { id: target.id, site }
      else note(ctx, 'line.connection', 'info')
    }
  }
  ctx.glue = []
}

/** presets that look the same flipped (PowerPoint mirrors a flipped picture's geometry) */
const SYMMETRIC = new Set(['rect', 'ellipse', 'roundRect', 'diamond'])

/**
 * A picture's geometry as its radius, circle or mask (docs/spec/editors.md, Pictures cut
 * to a shape): `roundRect` its radius (a pill at adj ≥ 50000), `ellipse` the circle,
 * another preset the library shape that draws it, a freeform the menu's mask it outlines.
 */
function pictureOutline(
  el: ImageElement,
  node: PictureRenderNode,
  src: PptxPicture | undefined,
  ctx: SlideContext,
): void {
  const { w, h, flipH, flipV } = node.box
  const prst = src?.presetGeometry
  const corner = node.clip?.cornerRadiusPx
  if (prst === 'roundRect' && (corner ?? 0) >= Math.min(w, h) / 2 - 0.5) el.mask = 'pill'
  else if (corner) el.radius = round(corner)
  else if (prst === 'ellipse') el.radius = 'circle'
  else if (prst && prst !== 'rect') {
    const mask = shapeForPreset(prst)
    if (mask) el.mask = mask
    // its yellow handles, and a flip of a shape that is not symmetric, are not kept
    if (
      !mask ||
      (src?.adjust && Object.keys(src.adjust).length) ||
      ((flipH || flipV) && !SYMMETRIC.has(prst))
    )
      note(ctx, 'picture.clip', 'approx')
  } else if (src?.customGeometry && node.clip?.pathData) {
    const mask = maskOfPath(node.clip.pathData, w, h, flipH, flipV)
    if (mask) el.mask = mask
    else note(ctx, 'picture.clip', 'approx')
  } else if (node.clip?.polygonPoints || node.clip?.pathData) note(ctx, 'picture.clip', 'approx')
}

/**
 * The Crop to shape menu's mask whose outline a freeform picture has at its size (px),
 * mirrored back when the picture is flipped (how export writes it); none: undefined.
 */
function maskOfPath(
  d: string,
  w: number,
  h: number,
  flipH: boolean,
  flipV: boolean,
): string | undefined {
  const points = (path: string) => absoluteCommands(path).flatMap((c) => c.pts)
  const got = points(d).map((v, i) => (i % 2 ? (flipV ? h - v : v) : flipH ? w - v : v))
  const tolerance = Math.max(0.5, Math.max(w, h) / 500)
  return MASKS.find((id) => {
    const want = points(maskOutline({ mask: id, width: w, height: h })!.d)
    return want.length === got.length && want.every((v, i) => Math.abs(v - got[i]!) <= tolerance)
  })
}

function pictureNode(node: PictureRenderNode, ctx: SlideContext): CanvasElement | null {
  const found = ctx.byId.get(node.sourceId)
  // an OLE object shows the preview picture PowerPoint stored with it
  const ole = found?.type === 'passthrough' ? found : undefined
  const src = (ole ? ole.previewPicture : found) as PptxPicture | undefined
  const name = found?.name
  if (ole) note(ctx, 'object.ole', 'approx')
  // a 3D model becomes the 3D model element over its picture (scene3d-embed.md, Files)
  const model3d = found ? ctx.model3d?.(found) : null
  if (model3d) {
    const { x, y, w, h } = node.box
    const poster =
      node.dataUrl && /^data:image\/(png|jpeg|webp);/.test(node.dataUrl) ? node.dataUrl : undefined
    return placed(
      model3d({ x: round(x), y: round(y), width: round(w), height: round(h) }, poster),
      node,
    )
  }
  // an embedded clip the browser plays becomes a media element over its poster
  const clip = src?.media
  if (clip && !clip.external && clip.target) {
    const bytes = ctx.media.get(clip.target)
    const { x, y, w, h } = node.box
    const el = bytes
      ? mediaFromPart(
          clip.target,
          bytes,
          clip.kind,
          { x: round(x), y: round(y), width: round(w), height: round(h) },
          node.dataUrl && /^data:image\/(png|jpeg|gif|webp);/.test(node.dataUrl)
            ? node.dataUrl
            : undefined,
          name,
        )
      : null
    if (el) return el
  }
  if (node.media) note(ctx, 'picture.media', 'lost')
  const recolor = pictureRecolor(src)
  // the effects it maps draw on the page; one it cannot map is drawn without
  if (!recolor && (node.duotone || node.clrChange || node.biLevel != null))
    note(ctx, 'picture.recolor', 'approx')
  const { x, y, w, h } = node.box
  const bytes = src?.mediaRef ? ctx.media.get(src.mediaRef) : undefined
  const size = bytes ? imageSizeFromBytes(bytes) : undefined
  const naturalAspect = size && size.h > 0 ? size.w / size.h : 0
  const el = createImage({
    src:
      node.dataUrl && !/^data:image\/(x-)?(emf|wmf|emz|wmz|tiff?)[;,]/.test(node.dataUrl)
        ? node.dataUrl
        : '',
    x: round(x),
    y: round(y),
    width: round(w),
    height: round(h),
    naturalAspect: round(naturalAspect * 10000) / 10000,
    flipH: node.box.flipH,
    flipV: node.box.flipV,
    opacity: node.opacity ?? 1,
    ...(recolor ? { recolor } : {}),
    ...(name ? { name } : {}),
  })
  const mediaRef = src?.mediaRef
  if (!el.src && mediaRef && RASTERIZE.has(extOf(mediaRef)))
    ctx.pictures.push({
      bytes: () => ctx.media.get(mediaRef),
      ext: extOf(mediaRef),
      // a miss is noted in the report of the page's own context
      done: (url) => (url ? (el.src = url) : note(ctx, 'picture.metafile', 'lost')),
    })
  // PowerPoint stretches the visible part over the box. When that part already has the
  // box's shape, the editable cover-fit crop draws the same; otherwise it is a stretch
  // crop (schema 3). Negative fractions (a letterbox) are stretch crops too.
  const r = node.srcRect ?? { l: 0, t: 0, r: 0, b: 0 }
  const visW = 1 - r.l - r.r
  const visH = 1 - r.t - r.b
  const fits =
    !!naturalAspect &&
    Math.min(r.l, r.t, r.r, r.b) >= 0 &&
    Math.abs((naturalAspect * visW) / visH / (w / h) - 1) <= 0.01
  if (fits) {
    el.cropScale = round((naturalAspect > w / h ? 1 / visH : 1 / visW) * 10000) / 10000
    el.cropX = r.l + r.r > 0 ? round((r.l / (r.l + r.r)) * 10000) / 10000 : 0.5
    el.cropY = r.t + r.b > 0 ? round((r.t / (r.t + r.b)) * 10000) / 10000 : 0.5
  } else if (node.srcRect || naturalAspect) {
    const f = (v: number) => round(v * 10000) / 10000
    el.stretch = { l: f(r.l), t: f(r.t), r: f(r.r), b: f(r.b) }
  }
  pictureOutline(el, node, src, ctx)
  if (node.stroke && node.stroke.widthPx > 0) {
    el.borderColor = css(node.stroke.color)
    el.borderWidth = round(node.stroke.widthPx)
  }
  const sh = shadow(node.shadow)
  if (sh) el.shadow = sh
  Object.assign(el, fxOf(node))
  return placed(el, node)
}

function groupNode(node: GroupRenderNode, ctx: SlideContext): CanvasElement | null {
  // a SmartArt diagram is the drawing PowerPoint stored with it: its shapes, as a group
  const source = ctx.byId.get(node.sourceId)
  if (source?.type === 'passthrough' && source.kind === 'smartart')
    note(ctx, 'object.smartart', 'approx')
  const children: CanvasElement[] = []
  for (const c of node.children) {
    const el = nodeElement(c, ctx)
    if (!el) continue
    children.push(el)
    // a child's own shape id in the group, so a save can keep it (Saving onto the original)
    const nvId = Number(ctx.byId.get(c.sourceId)?.nvId)
    if (source?.type === 'group' && Number.isInteger(nvId)) ctx.childSpids?.set(el.id, nvId)
  }
  if (!children.length) return null
  const { w, h } = node.box
  if (node.box.flipH || node.box.flipV) {
    // the artboard group has no flip: mirror the children instead
    const mirror = (c: CanvasElement, w: number, h: number) => {
      if (node.box.flipH) c.x = round(w - c.x - c.width)
      if (node.box.flipV) c.y = round(h - c.y - c.height)
      if (c.type === 'shape' || c.type === 'image') {
        if (node.box.flipH) c.flipH = !c.flipH
        if (node.box.flipV) c.flipV = !c.flipV
      }
      if (node.box.flipH !== node.box.flipV) c.rotation = -c.rotation
      if (c.type === 'group') c.children.forEach((child) => mirror(child, c.width, c.height))
    }
    children.forEach((c) => mirror(c, w, h))
  }
  const src = ctx.byId.get(node.sourceId)
  return {
    id: uid(),
    type: 'group',
    x: round(node.box.x),
    y: round(node.box.y),
    width: round(w),
    height: round(h),
    rotation: round(node.box.rotationDeg),
    opacity: 1,
    children,
    ...(src?.name ? { name: src.name } : {}),
  }
}

function tableNode(node: TableRenderNode, ctx: SlideContext): CanvasElement | null {
  const src = ctx.byId.get(node.sourceId) as PptxTable | undefined
  if (!src) return null
  const styled = styledTable(src, ctx.tableStyles)
  const cells: ImportedCell[] = node.cells.map((cell) => {
    const style = styled.cells.get(`${cell.row}:${cell.col}`)
    const model = src.rows[cell.row]?.[cell.col]
    const body = style?.body ?? model?.text
    let text = body ? textElement(body, cell.text, { x: 0, y: 0, w: cell.w, h: cell.h }, ctx) : null
    // An empty styled cell still needs its text defaults when the user starts typing.
    if (!text && style) {
      const first = body?.paragraphs.flatMap((p) => p.runs)[0]
      const defaults: PptxRun = {
        text: '',
        color: style.look.color,
        bold: style.look.bold,
        italic: style.look.italic,
        fontFamily: style.look.fontFamily,
        ...first,
      }
      text = createText({
        text: '',
        ...runStyle(defaults, 'Calibri', ctx.pageIds),
      })
    }
    // Cells have no element-level link slot; put a whole-cell link back on its runs.
    if (text?.link) {
      const href = 'page' in text.link ? `page:${text.link.page}` : text.link.url
      if (href)
        text.paragraphs = textParagraphs(text).map((p) => ({
          ...p,
          runs: p.runs.map((r) => ({ ...r, href })),
        }))
      delete text.link
    }
    const f = fill(cell.fill, ctx)
    const solid =
      style?.look.fill ??
      (styled.definitionXml ? undefined : typeof f === 'string' ? f : f.stops[0]?.color)
    const side = (s: RenderStroke | undefined) =>
      s
        ? {
            color: css(s.color),
            width: round(s.widthPx),
            ...(s.dash ? { strokeDash: strokeLook(s).strokeDash } : {}),
          }
        : undefined
    const b = cell.borders ?? {}
    const insets = cell.text?.insets
    return {
      // the model's column index counts tc elements, which is the grid column
      row: cell.row,
      col: cell.col,
      colSpan: cell.gridSpan ?? 1,
      rowSpan: cell.rowSpan ?? 1,
      text,
      verticalAlign: cell.text?.anchor ?? 'top',
      ...(typeof f !== 'string'
        ? { fill: f }
        : solid && solid !== 'transparent'
          ? { fill: solid }
          : {}),
      borders:
        style && styled.definitionXml
          ? style.look.borders
          : Object.fromEntries(
              (
                [
                  ['top', side(b.t)],
                  ['right', side(b.r)],
                  ['bottom', side(b.b)],
                  ['left', side(b.l)],
                ] as const
              ).filter(([, v]) => v),
            ),
      padding: insets ? round((insets.l + insets.r + insets.t + insets.b) / 4) : 10,
    }
  })
  const steps = (grid: number[]) => grid.slice(1).map((g, i) => round(g - grid[i]!))
  const table = tableFrom(node.box, steps(node.gridX), steps(node.gridY), cells)
  keepTableStyle(table, styled, ctx.tableStyles)
  table.rotation = round(node.box.rotationDeg)
  if (src.rtl) table.rtl = true
  if (src.name) table.name = src.name
  return table
}

function nodeElement(node: RenderNode, ctx: SlideContext): CanvasElement | null {
  const src = ctx.byId.get(node.sourceId)
  // a chartex frame (or the fallback shape PowerPoint stores beside it) drawn here
  const el =
    (src?.anchor?.originalXml.includes('<cx:chart') ? chartExElement(node, src, ctx) : null) ??
    nodeElementInner(node, ctx)
  // a group child has no XML of its own in the engine, only its shape id
  const spid = el && src ? (elementSpid(src) ?? (Number(src.nvId) || null)) : null
  if (spid != null) ctx.bySpid.set(spid, el!)
  const link = ctx.links.get(node.sourceId)
  if (el && link) {
    if (link.kind === 'action') note(ctx, 'link.action', 'approx')
    else if (link.kind === 'slide') {
      const page = ctx.pageIds[link.slideIndex]
      if (page) el.link = { page }
    } else {
      const url = safeLinkUrl(link.url)
      if (url) el.link = { url }
    }
  }
  if (el?.type === 'image' && el.link && 'page' in el.link && src) {
    const zoom = zoomOf(src)
    if (zoom) el.zoom = zoom
  }
  // an equation GladOffice saved: a picture named Equation, its LaTeX the alternative text
  if (
    el?.type === 'image' &&
    src?.type === 'picture' &&
    /^Equation\b/.test(src.name ?? '') &&
    src.descr
  )
    el.equation = src.descr
  return el
}

/**
 * A linked picture that is a zoom: PowerPoint's slide or section zoom (whose fallback
 * picture this is), or a picture named as GladOffice names the zooms it saves.
 */
function zoomOf(src: SlideElement): ImageZoom | undefined {
  const xml = src.anchor?.originalXml ?? ''
  const back = /\breturnToParent="(\d)"/.exec(xml)?.[1]
  if (/<pslz:sldZm\b/.test(xml)) return { kind: 'slide', ...(back === '1' ? { return: true } : {}) }
  if (/<psez:sectionZm\b|<psuz:summaryZm\b/.test(xml))
    return { kind: 'section', ...(back !== '0' ? { return: true } : {}) }
  if (/^Slide Zoom\b/.test(src.name ?? '')) return { kind: 'slide' }
  if (/^Section Zoom\b/.test(src.name ?? '')) return { kind: 'section', return: true }
  return undefined
}

function forEachImage(els: CanvasElement[], fn: (el: ImageElement) => void) {
  for (const el of els) {
    if (el.type === 'image') fn(el)
    if (el.type === 'group') forEachImage(el.children, fn)
  }
}

/** a shape marked as an empty picture frame: the frame again, in the shape's box */
function frameNode(node: ShapeRenderNode, marker: string): CanvasElement {
  const { x, y, w, h, flipH, flipV } = node.box
  const el = createImage({
    ...frameFields(marker),
    x: round(x),
    y: round(y),
    width: round(w),
    height: round(h),
    flipH,
    flipV,
  })
  const sh = shadow(node.shadow)
  if (sh) el.shadow = sh
  Object.assign(el, fxOf(node))
  return placed(el, node)
}

function nodeElementInner(node: RenderNode, ctx: SlideContext): CanvasElement | null {
  switch (node.type) {
    case 'shape':
    case 'text': {
      const marker = ctx.frames?.get(node.sourceId)
      if (marker) return frameNode(node as ShapeRenderNode, marker)
      return shapeNode(node as ShapeRenderNode, ctx)
    }
    case 'picture':
      return pictureNode(node as PictureRenderNode, ctx)
    case 'group':
      return groupNode(node as GroupRenderNode, ctx)
    case 'table':
      return tableNode(node as TableRenderNode, ctx)
    case 'chart': {
      const src = ctx.byId.get(node.sourceId)
      const name = src?.name
      if (src?.type === 'chart' && chartRepresentable(src.chart)) {
        // an editable chart, redrawn from its data (number formats, axis scales and text
        // sizes are PowerPoint's defaults until edited)
        note(ctx, 'chart.redrawn', 'approx')
        const { x, y, w, h } = node.box
        return {
          id: uid(),
          type: 'chart',
          x: round(x),
          y: round(y),
          width: round(w),
          height: round(h),
          rotation: round(node.box.rotationDeg),
          opacity: 1,
          chart: chartData(src.chart),
          ...(name ? { name } : {}),
        }
      }
      // otherwise drawn as a picture; the chart part is saved as it was
      note(ctx, 'object.chart', 'approx')
      const { x, y, w, h } = node.box
      return createImage({
        src: `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(chartSvg(node as ChartRenderNode)))}`,
        x: round(x),
        y: round(y),
        width: round(w),
        height: round(h),
        naturalAspect: h > 0 ? round((w / h) * 10000) / 10000 : 0,
        ...(name ? { name } : {}),
      })
    }
    default:
      note(ctx, 'object.unsupported', 'lost')
      return null
  }
}

/** waterfall, histogram, Pareto, box and whisker and treemap charts, as a picture */
function chartExElement(
  node: RenderNode,
  src: SlideElement,
  ctx: SlideContext,
): CanvasElement | null {
  const xml = ctx.chartExXml?.(src)
  const chart = xml ? parseChartEx(xml, ctx.palette) : null
  if (!chart) return null
  note(ctx, 'object.chart', 'approx')
  const { x, y, w, h } = node.box
  return createImage({
    src: `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(chartExSvg(chart, w, h)))}`,
    x: round(x),
    y: round(y),
    width: round(w),
    height: round(h),
    naturalAspect: h > 0 ? round((w / h) * 10000) / 10000 : 0,
    ...(src.name ? { name: src.name } : {}),
  })
}

/** the six theme accents of the deck's first theme, or Office's */
function themePalette(entries: Map<string, Uint8Array>): string[] | undefined {
  const bytes = entries.get('ppt/theme/theme1.xml')
  if (!bytes) return undefined
  const xml = new TextDecoder().decode(bytes)
  const accents = [1, 2, 3, 4, 5, 6].map(
    (i) => new RegExp(`<a:accent${i}>\\s*<a:srgbClr val="([0-9A-Fa-f]{6})"`).exec(xml)?.[1] ?? null,
  )
  return accents.every(Boolean) ? accents.map((c) => `#${c!.toUpperCase()}`) : undefined
}

// ── animations ──────────────────────────────────────────────────────────

const DIRECTIONS: Record<string, AnimationEffect> = {
  left: 'fly-left',
  right: 'fly-right',
  top: 'fly-down',
  bottom: 'fly-up',
}

/** PowerPoint's motion path (fractions of the slide) in page px */
function pagePath(path: string, ctx: SlideContext): string {
  let i = 0
  return path
    .replace(/\s*E\s*$/i, '')
    .replace(/-?\d*\.?\d+(?:e-?\d+)?/gi, (n) =>
      String(round(Number(n) * (i++ % 2 === 0 ? ctx.size.width : ctx.size.height))),
    )
}

const FLY_OUT: Record<string, AnimationEffect> = {
  left: 'fly-out-left',
  right: 'fly-out-right',
  top: 'fly-out-up',
  bottom: 'fly-out-down',
}

/**
 * The parameters an imported effect keeps (docs/spec/motion.md, 2.1): a wipe's side as
 * `from`, a wipe out's as `to`.
 */
function animationParams(a: SlideAnimation): ElementAnimation['params'] {
  // no side is PowerPoint's default, the bottom (the artboard effects' own is the left)
  if (a.effect === 'wipe') return { from: a.direction ?? 'bottom' }
  if (a.effect === 'wipeDown') return { from: 'top' }
  if (a.effect === 'wipeOut' && a.direction !== 'left') return { to: a.direction ?? 'bottom' }
  return undefined
}

function animationEffect(a: SlideAnimation, ctx: SlideContext): AnimationEffect | null {
  // a preset the engine keeps verbatim plays as the nearest effect of its class
  if (a.presetXml && !isMediaEffect(a.effect)) note(ctx, 'animation.effect', 'approx')
  switch (a.effect) {
    case 'fade':
    case 'appear':
      return 'fade'
    case 'flyIn':
      return DIRECTIONS[a.direction ?? 'bottom'] ?? 'fly-up'
    case 'zoom':
      return 'zoom'
    case 'mediaPlay':
    case 'mediaPause':
    case 'mediaStop':
      // a command to a clip that imported as media; anything else has nothing to play
      if (ctx.bySpid.get(a.spid)?.type === 'media' && !a.presetXml)
        return a.effect === 'mediaPlay' ? 'play' : a.effect === 'mediaPause' ? 'pause' : 'stop'
      note(ctx, 'animation.effect', 'lost')
      return null
    case 'wipe':
    case 'wipeDown':
      return 'wipe'
    case 'splitIn':
    case 'bounce':
    case 'flipIn':
      note(ctx, 'animation.effect', 'approx')
      return 'fade'
    case 'pulse':
    case 'spin':
    case 'grow':
    case 'teeter':
    case 'disappear':
      return a.effect
    case 'fadeOut':
      return 'fade-out'
    case 'flyOut':
      return FLY_OUT[a.direction ?? 'bottom'] ?? 'fly-out-down'
    case 'wipeOut':
      return 'wipe-out'
    case 'zoomOut':
      return 'zoom-out'
    case 'shrink':
      return 'shrink-turn'
    case 'motionPath':
      return 'path'
    default:
      // any other effect is listed as lost
      note(ctx, 'animation.effect', 'lost')
      return null
  }
}

/**
 * The main sequence as artboard entrance animations: each click starts a step; a
 * step's delay counts from the start of the step before it in the same group.
 */
function importAnimations(slide: Slide, ctx: SlideContext, opened: OpenedPptx) {
  let order = 0
  let prev: { start: number; end: number } | null = null
  const readable = { ...slide, bodySuffix: normalizedTimingXml(slide.bodySuffix) }
  // each effect's sound, in the engine's reading order (docs/spec/sound-effects.md)
  const sounds = readEffectSounds(opened, slide, readable.bodySuffix)
  let at = -1
  /** each text box's open By Paragraph build: its paragraph effects so far */
  const builds = new Map<CanvasElement, ElementAnimation>()
  /** each chart's build by category (export's chartBuild): its chart-grow and its steps so far */
  const grows = new Map<CanvasElement, { grow: ElementAnimation; part: number; stagger: number }>()
  for (const a of getSlideAnimations(readable)) {
    at += 1
    const el = ctx.bySpid.get(a.spid)
    if (a.trigger === 'onClick') {
      order += 1
      prev = null
    }
    const duration =
      a.effect === 'appear' || a.effect === 'disappear'
        ? 1
        : isMediaEffect(a.effect)
          ? 0
          : a.durationMs
    // the engine's delays count from the step before: its start (withPrev) or end (afterPrev)
    const start: number = !prev
      ? a.delayMs
      : a.trigger === 'afterPrev'
        ? prev.end + a.delayMs
        : prev.start + a.delayMs
    // a chart build by category is one chart-grow: its categories are part of it
    const grow = el?.type === 'chart' && a.chart?.step === 'category' ? grows.get(el) : undefined
    if (grow) {
      if (grow.part === 1) grow.stagger = a.delayMs
      grow.part += 1
      // its own duration: the categories' run plus the stagger between them (chartBuild)
      const span = grow.stagger * (grow.part - 1)
      grow.grow.duration = duration > span ? duration + span : 2 * duration
      if (grow.stagger !== 60) grow.grow.params = { stagger: grow.stagger }
      else delete grow.grow.params
      prev = { start, end: start + duration }
      continue
    }
    const charted = el?.type === 'chart' && a.chart?.step === 'gridLegend'
    const effect = charted ? 'chart-grow' : el ? animationEffect(a, ctx) : null
    if (!el) note(ctx, 'animation.target', 'lost')
    // a later paragraph of a By Paragraph build is part of the effect its first one made
    const build = el && a.paragraph != null ? builds.get(el) : undefined
    if (el && effect && build && build.effect === effect && a.trigger !== 'withPrev') {
      build.byParagraph = true
      prev = { start, end: start + duration }
      continue
    }
    if (el && a.paragraph != null && el.type !== 'text') note(ctx, 'animation.effect', 'approx')
    if (el && effect) {
      const animation: ElementAnimation = {
        effect,
        duration,
        delay: Math.max(0, start - (prev?.start ?? 0)),
        trigger: order === 0 ? 'auto' : 'click',
        order,
      }
      const params = charted ? undefined : animationParams(a)
      if (params) animation.params = params
      const sound = sounds[at]
      if (sound !== undefined) animation.sound = sound
      if (charted) grows.set(el, { grow: animation, part: 0, stagger: 60 })
      // a motion path in page px (PowerPoint's is in fractions of the slide)
      if (effect === 'path') animation.path = pagePath(a.motionPath ?? 'M 0 0 L 0.25 0', ctx)
      // a second effect on the same shape is one more of its effects (Add Animation)
      if (el.animation) el.animations = [...(el.animations ?? []), animation]
      else el.animation = animation
      if (a.paragraph != null && el.type === 'text') builds.set(el, animation)
      else builds.delete(el)
    }
    prev = { start, end: start + duration }
  }
}

// ── layouts and placeholders ────────────────────────────────────────────

const TITLES = new Set(['title', 'ctrTitle'])
const BODIES = new Set(['body', 'obj', ''])

/**
 * The roles of a layout's text placeholders, in reading order: title, subtitle, then the
 * bodies (Comparison's two short ones on top are headings).
 */
export function placeholderRoles(
  types: { type: string; x: number; y: number; cy: number }[],
  slideH: number,
) {
  const out = new Map<number, PlaceholderRole>()
  types.forEach((p, i) => {
    if (TITLES.has(p.type)) out.set(i, 'title')
    else if (p.type === 'subTitle') out.set(i, 'subtitle')
  })
  const bodies = types
    .map((p, i) => ({ ...p, i }))
    .filter((p) => BODIES.has(p.type))
    .sort((a, b) => a.y - b.y || a.x - b.x)
  const short = bodies.length >= 4 ? bodies.filter((p) => p.cy < slideH * 0.15).slice(0, 2) : []
  short.sort((a, b) => a.x - b.x).forEach((p, k) => out.set(p.i, k ? 'heading2' : 'heading'))
  bodies
    .filter((p) => !short.includes(p))
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .slice(0, 2)
    .forEach((p, k) => out.set(p.i, k ? 'body2' : 'body'))
  return out
}

/** the deck's own layouts as artboard layouts (placeholder boxes in px) */
function deckLayouts(infos: SlideLayoutInfo[], width: number, height: number): SlideLayout[] {
  const k = width / 1920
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
      name: info.name,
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
    if (role && el?.type === 'text' && elements.includes(el)) el.placeholder = role
    // PowerPoint's Header and Footer boxes stay what they are (keeping content skips them)
    const footer = FOOTER_PLACEHOLDERS[p.type]
    if (footer && el?.type === 'text' && elements.includes(el)) el.footer = footer
  })
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i]!
    if (el.type === 'text' && !el.text && !el.placeholder) elements.splice(i, 1)
  }
}

// ── deck ────────────────────────────────────────────────────────────────

const SPEED: Record<string, number> = { fast: 500, med: 750, slow: 1000 }

function transition(slide: Slide): Page['transition'] | undefined {
  const kind = getSlideTransition(slide)
  // PowerPoint 2010 and 2013 transitions GladOffice plays (docs/spec/motion.md, 2.11)
  const native = Object.keys(NATIVE_TRANSITIONS).find((id) =>
    NATIVE_TRANSITIONS[id]!.read.test(slide.bodySuffix),
  ) as TransitionEffect | undefined
  if (kind === 'none' && !native) return undefined
  // PowerPoint's Uncover is its pull transition
  const effect: TransitionEffect =
    native ?? (kind === 'pull' ? 'uncover' : (kind as TransitionEffect))
  const dur = /<p:transition\b[^>]*\bp14:dur="(\d+)"/.exec(slide.bodySuffix)?.[1]
  const spd = /<p:transition\b[^>]*\bspd="(\w+)"/.exec(slide.bodySuffix)?.[1]
  const params = native ? undefined : transitionParams(effect, slide.bodySuffix)
  return {
    effect,
    duration: dur ? Number(dur) : (SPEED[spd ?? ''] ?? 750),
    ...(params ? { params } : {}),
  }
}

/** the side each PowerPoint move comes from, and each sided transition's own side */
const FROM: Record<string, string> = { r: 'left', l: 'right', d: 'top', u: 'bottom' }
const OWN_SIDE: Record<string, string> = {
  wipe: 'left',
  push: 'right',
  cover: 'right',
  uncover: 'right',
}

/** a transition's effect options as params: a side other than its own, a fade through black */
function transitionParams(effect: string, xml: string): Record<string, string> | undefined {
  if (effect === 'fade')
    return /<p:fade\b[^>]*\bthruBlk="(?:1|true)"/.test(xml) ? { through: 'black' } : undefined
  const own = OWN_SIDE[effect]
  if (!own) return undefined
  const dir = /<p:(?:wipe|push|cover|pull)\b[^>]*\bdir="(\w+)"/.exec(xml)?.[1]
  const from = dir ? FROM[dir] : undefined
  return from && from !== own ? { from } : undefined
}

/** the reader of PowerPoint 365 3D models, loaded on use */
async function model3dReader() {
  const { isModel3d, readModel3d } = await import('./model3d')
  const { model3dElementOf } = await import('./model3d-element')
  return { isModel3d, readModel3d, model3dElementOf }
}

export async function importPptx(
  bytes: Uint8Array,
  opts: ImportOptions = {},
): Promise<{
  doc: ArtboardDocument
  report: ImportReport
  source: PptxSource
  fonts: EmbeddedFont[]
}> {
  // an XML part no parser here could hold (docs/spec/quality.md, Malformed files)
  assertXmlPartsWithinLimit(bytes)
  const opened = await openPptx(bytes)
  const source: PptxSource = { pages: {} }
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
  const palette = themePalette(archive.entries)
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

  doc.pages = deck.slides.map((slide, index) => {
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
      childSpids: new Map(),
      links: new Map(),
      frames,
      size: { width, height },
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
    }
    for (const el of slide.elements) {
      const link = getElementLink(opened, index, el.id)
      if (link) ctx.links.set(el.id, link)
    }
    const render = buildRenderSlide(slide, deck.size, {
      fitWidthPx: width,
      media,
      ...(opts.metrics ? { metrics: opts.metrics } : {}),
    })
    const elements: CanvasElement[] = []
    let background: Fill = '#ffffff'
    const from: PptxSource['pages'][string] = { slide: slide.path, elements: {} }
    source.pages[pageIds[index]!] = from
    let backgroundImage: BackgroundImage | undefined
    if (render.background.kind === 'image') {
      backgroundImage = pictureFill(render.background, ctx, 'background')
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
      const spid = engine ? elementSpid(engine) : null
      from.elements[el.id] = node.decoration ? 'decoration' : spid != null ? [spid] : []
      if (el.type === 'group' && !node.decoration)
        for (const c of el.children) {
          const id = ctx.childSpids?.get(c.id)
          if (id != null) (from.children ??= {})[c.id] = [id]
        }
      elements.push(el)
    }
    glueConnectors(ctx, elements)
    importAnimations(slide, ctx, opened)
    for (const { spid, loop } of readMediaTiming(slide.bodySuffix)) {
      const el = ctx.bySpid.get(spid)
      if (el?.type === 'media' && loop) el.loop = true
    }
    markPlaceholders(render.nodes, elements, ctx, deck.size.cy)
    for (const id of Object.keys(from.elements))
      if (!elements.some((e) => e.id === id)) delete from.elements[id]
    const page: Page = { id: pageIds[index]!, background, elements }
    if (backgroundImage) page.backgroundImage = backgroundImage
    if (slide.layoutPath && layouts.some((l) => l.id === slide.layoutPath))
      page.layout = slide.layoutPath
    if (getSlideHidden(slide)) page.hidden = true
    const t = transition(slide)
    if (t) page.transition = t
    const sound = readTransitionSound(opened, slide)
    if (sound !== undefined) page.transitionSound = sound
    // Advance Slide › After
    const after = getSlideAdvanceTime(slide)
    if (after != null) page.advanceAfter = after
    const notes = getSlideNotes(archive, slide.path)
    if (notes) page.notes = notes
    const { comments, refs } = readComments(archive, slide.path, uid)
    if (comments.length) {
      page.comments = comments
      from.comments = refs
    }
    // what the deck brings was set by hand in PowerPoint: a style leaves it
    markImported(page)
    return page
  })
  if (!doc.pages.length) doc.pages = [{ id: uid(), background: '#ffffff', elements: [] }]

  // the first slide master and its layouts, for Slide Master view
  const parts = listMasterParts(archive)
  const start = parts.findIndex((p) => p.kind === 'master')
  const group = start < 0 ? [] : [parts[start]!]
  for (const part of parts.slice(start + 1)) {
    if (part.kind === 'master') break
    group.push(part)
  }
  const masterReport = new Map<string, ImportReportItem>()
  source.masters = {}
  const masters = group.flatMap((part): MasterPage[] => {
    const partSlide = parseMasterPart(archive, part.partPath)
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
      links: new Map(),
      frames,
      palette,
      size: { width, height },
    }
    const render = buildRenderSlide(partSlide, deck.size, {
      fitWidthPx: width,
      media,
      ...(opts.metrics ? { metrics: opts.metrics } : {}),
    })
    const elements: CanvasElement[] = []
    const map: Record<string, number[]> = {}
    for (const node of render.nodes) {
      // a layout shows its master's shapes: they belong to the master page
      if (node.decoration) continue
      const el = nodeElement(node, ctx)
      if (!el) continue
      const engine = ctx.byId.get(node.sourceId)
      const spid = engine ? elementSpid(engine) : null
      map[el.id] = spid != null ? [spid] : []
      elements.push(el)
    }
    markPlaceholders(render.nodes, elements, ctx, deck.size.cy)
    for (const id of Object.keys(map)) if (!elements.some((e) => e.id === id)) delete map[id]
    const page: Page = { id: uid(), background: '#ffffff', elements }
    if (render.background.kind === 'image') {
      const image = pictureFill(render.background, ctx, 'background')
      if (image) page.backgroundImage = image
    } else if (render.background.kind !== 'none') page.background = fill(render.background, ctx)
    const mp: MasterPage = { id: uid(), name: part.name, kind: part.kind, page }
    if (part.kind === 'layout') {
      mp.layout = part.partPath
      const xml = archive.readText(part.partPath) ?? ''
      if (/<p:bg>/.test(xml)) mp.ownBackground = true
      if (/<p:sldLayout\b[^>]*\bshowMasterSp=["'](?:0|false)["']/.test(xml)) mp.hidesMaster = true
    }
    source.masters![mp.id] = { part: part.partPath, elements: map }
    return [mp]
  })
  if (masters.some((m) => m.kind === 'master')) doc.masters = masters

  // sections (p14:sectionLst): each starts at its first slide
  const sections = getSections(opened).flatMap((s) => {
    const first = Math.min(...s.slideIndices)
    const page = Number.isFinite(first) ? doc.pages[first] : undefined
    return page ? [{ id: uid(), name: s.name, start: page.id }] : []
  })
  if (sections.length) doc.sections = sections
  // the slide master's theme: colours and heading and body fonts
  const theme = readTheme(archive.entries)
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
  if (customShows) doc.customShows = customShows
  // PowerPoint's Show without animation is the motion policy never (motion.md, 9.27)
  if (!readShowAnimation(opened)) doc.motion = { ...doc.motion, policy: 'never' }

  for (const { bytes, ext, done } of pictures) {
    const data = bytes()
    done(data && opts.rasterize ? await opts.rasterize(data, ext) : null)
  }
  return {
    doc,
    report: { compat: compatReasons(opened), items: [...report.values()] },
    source,
    fonts: opts.decodeFonts
      ? await opts.decodeFonts(readEmbeddedFontFiles(archive))
      : readEmbeddedFonts(archive),
  }
}
