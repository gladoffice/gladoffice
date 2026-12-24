// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
import { strToU8 } from 'fflate'
import { fontStack } from '@gladoffice/fonts/fallback'
import { artworkStill } from '../media/artwork'
import { cropGeometry } from '../utils/crop'
import { recolorFilter } from '../utils/recolor-filter'
import { shapeGeometry, SHADES } from '../data/shapes'
import { collectFonts, embeddedFontCss, fontDataUrl, type EmbeddedFont } from '../fonts/embed'
import type { FontEmbedScope } from '@gladoffice/platform/font-embed'
import { listMarker, paragraphMarkers } from '../text/list'
import { cleanVariation, variationSettings } from '../text/axes'
import { fitted } from '../text/autofit'
import { warpGlyphs, warpLength, warpPath, type WarpGlyph } from '../text/warp'
import { isPlainShadow, shadowMatrix } from '../utils/shadow'
import { compoundBands, strokeDash, strokeLinecap, strokeLinejoin } from '../utils/outline'
import type {
  PatternFill,
  ArtboardDocument,
  BackgroundImage,
  CanvasElement,
  Fill,
  FormControlElement,
  GradientFill,
  ImageElement,
  LineElement,
  Shadow,
  ShapeElement,
  TableElement,
  TextElement,
  TextRunStyle,
} from '../types'
import { cellBoxes, cellText } from '../utils/table'
import { resolveStyle, textParagraphs, verticalShift } from '../text/runs'
import { SCRIPT_SIZE } from '../text/dom'
import { withPageNumber } from '../text/field'
import { BEVEL_LIGHT, gradientSvgCoords, gradientSvgStops, isGradient } from '../utils/fills'
import { PATTERN_CELL, patternPath } from '../utils/patterns'
import { t } from '../i18n'
import { codeAppearance, drawableDocument, unknownAppearance } from '../media/unknown-appearance'
import { pageHeight } from '../utils/pages'
import { pageShot } from '../fly-through/shot'
import { pageSlugs } from './html/assets'
import { inlineBlobImages } from './html/bundle'
import { chartSvgNow, hasChart, loadChartRenderer } from '../chart/render'
import { connectorSvg, lineCapSvg } from '../utils/connectors'
import { scalePath } from '../utils/pathCommands'
import { strokeFadeOf } from '../utils/stroke-fade'
import { fadeMaskSvg } from '../utils/fade-cuts'
import { pathLength } from '../animation/effects/path'
import { maskOutline } from '../utils/mask'
import { drawnGeometry, drawnSvg } from '../utils/drawn'
import { sketchFillSvg } from '../utils/sketchFill'
import { embedPlaceholderSvg } from '../embed/embed'
import { createText } from '../utils/factory'
import { imageFilterCss } from '../utils/image-filters'
import { grainSvg } from '../textures/grain'
import { dublinCoreMarkup } from '@gladoffice/gladformat/metadata-dc'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { caseText } from '@gladoffice/platform/text-case'

/**
 * Editable vector SVG of a page: shapes are real paths, text is real <text> (Google Fonts
 * via @import), pictures are clipped <image>s. No outlines, no rasterising.
 */

/** one line of text, in the element's own coordinates (y = baseline) */
export interface TextLine {
  y: number
  /** a paragraph aligned differently from its box (simple layout only) */
  anchor?: 'start' | 'middle' | 'end'
  /**
   * pieces of the line drawn from their left edge (list markers, items, runs, …). `style`
   * is the run's overrides (absent for list markers and plain text); a `flow` piece goes
   * on where the previous one ended (no measured position).
   */
  segments: {
    x: number
    text: string
    style?: TextRunStyle
    flow?: boolean
    image?: string
    width?: number
    height?: number
  }[]
}
type MeasureText = (el: TextElement) => TextLine[]

interface SvgOptions {
  /** line breaking as the browser lays it out; without it, only explicit line breaks wrap */
  measure?: MeasureText
  /** font files to embed as data URLs, so the SVG renders the same anywhere */
  fonts?: EmbeddedFont[]
  /** the page's number, for slide number fields */
  pageNumber?: number
  /** the prefix of every id the SVG defines; absent `p<page number>-` */
  prefix?: string
  /** the fly-through behind the page's elements */
  flyThroughStill?: string
}

const n = (v: number) => String(Math.round(v * 100) / 100)

// ───────────────────────────────────────────── paths

export { scalePath } from '../utils/pathCommands'

// ───────────────────────────────────────────── page

class Defs {
  private items: string[] = []
  private count = 0
  constructor(private prefix: string) {}
  id() {
    this.count += 1
    return `${this.prefix}${this.count}`
  }
  add(markup: string) {
    this.items.push(markup)
  }
  toString() {
    return this.items.join('\n')
  }
}

function gradientDef(defs: Defs, fill: GradientFill, box?: { w: number; h: number }): string {
  const id = defs.id()
  const stops = gradientSvgStops(fill)
    .map((s) => `<stop offset="${s.offset}" stop-color="${escapeMarkup(s.color)}"/>`)
    .join('')
  if (box) {
    // page backgrounds follow CSS gradients (the angle is in pixels, not in the box)
    const cx = box.w / 2
    const cy = box.h / 2
    if (fill.type === 'radial') {
      const r = Math.hypot(box.w, box.h) / 2
      defs.add(
        `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}">${stops}</radialGradient>`,
      )
    } else {
      const a = (fill.angle * Math.PI) / 180
      const dx = Math.sin(a)
      const dy = -Math.cos(a)
      const len = Math.abs(box.w * dx) + Math.abs(box.h * dy)
      defs.add(
        `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(cx - (dx * len) / 2)}" y1="${n(cy - (dy * len) / 2)}" x2="${n(cx + (dx * len) / 2)}" y2="${n(cy + (dy * len) / 2)}">${stops}</linearGradient>`,
      )
    }
  } else if (fill.type === 'radial')
    defs.add(`<radialGradient id="${id}">${stops}</radialGradient>`)
  else {
    const c = gradientSvgCoords(fill.angle)
    defs.add(
      `<linearGradient id="${id}" x1="${c.x1}" y1="${c.y1}" x2="${c.x2}" y2="${c.y2}">${stops}</linearGradient>`,
    )
  }
  return `url(#${id})`
}

function paint(defs: Defs, fill: Fill, box?: { w: number; h: number }): string {
  return isGradient(fill) ? gradientDef(defs, fill, box) : escapeMarkup(fill)
}

function shadowFilter(defs: Defs, shadow?: Shadow): string {
  if (!shadow) return ''
  const id = defs.id()
  defs.add(
    `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="${n(shadow.x)}" dy="${n(shadow.y)}" stdDeviation="${n(shadow.blur / 2)}" flood-color="${escapeMarkup(shadow.color)}"/></filter>`,
  )
  return ` filter="url(#${id})"`
}

/** a text's shadow, then its glow as two halos (design-styles.md, Text glow) */
function textFilter(defs: Defs, el: TextElement): string {
  if (!el.glow) return shadowFilter(defs, el.shadow)
  const drop = (x: number, y: number, blur: number, color: string) =>
    `<feDropShadow dx="${n(x)}" dy="${n(y)}" stdDeviation="${n(blur / 2)}" flood-color="${escapeMarkup(color)}"/>`
  const s = el.shadow
  const halo = drop(0, 0, el.glow.size / 2, el.glow.color)
  const id = defs.id()
  defs.add(
    `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%">${s ? drop(s.x, s.y, s.blur, s.color) : ''}${halo}${halo}</filter>`,
  )
  return ` filter="url(#${id})"`
}

/**
 * A shadow around a silhouette (`shape(attrs)`: the outline as one SVG shape element): a
 * plain outer shadow is a filter on the element; a scaled or skewed one a blurred
 * silhouette under it; an inner one the blurred inverse of the offset silhouette, clipped
 * to the shape, over it.
 */
function shadowLayers(
  defs: Defs,
  shadow: Shadow | undefined,
  shape: (attrs: string) => string,
  w: number,
  h: number,
): { filter: string; under: string; over: string } {
  if (!shadow) return { filter: '', under: '', over: '' }
  if (isPlainShadow(shadow)) return { filter: shadowFilter(defs, shadow), under: '', over: '' }
  const blur = defs.id()
  defs.add(
    `<filter id="${blur}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${n(shadow.blur / 2)}"/></filter>`,
  )
  const color = escapeMarkup(shadow.color)
  if (!shadow.inner)
    return {
      filter: '',
      under: `<g filter="url(#${blur})" transform="${shadowMatrix(shadow, w, h)}">${shape(`fill="${color}"`)}</g>`,
      over: '',
    }
  const clip = defs.id()
  const mask = defs.id()
  const pad = shadow.blur * 2 + Math.abs(shadow.x) + Math.abs(shadow.y) + 4
  const area = `x="${n(-pad)}" y="${n(-pad)}" width="${n(w + 2 * pad)}" height="${n(h + 2 * pad)}"`
  defs.add(`<clipPath id="${clip}">${shape('')}</clipPath>`)
  defs.add(
    `<mask id="${mask}" maskUnits="userSpaceOnUse" ${area}><rect ${area} fill="#fff"/><g transform="translate(${n(shadow.x)} ${n(shadow.y)})">${shape('fill="#000"')}</g></mask>`,
  )
  return {
    filter: '',
    under: '',
    over: `<g clip-path="url(#${clip})"><g filter="url(#${blur})"><rect ${area} fill="${color}" mask="url(#${mask})"/></g></g>`,
  }
}

function flip(el: { flipH?: boolean; flipV?: boolean; width: number; height: number }): string {
  if (!el.flipH && !el.flipV) return ''
  return ` transform="translate(${el.flipH ? n(el.width) : 0} ${el.flipV ? n(el.height) : 0}) scale(${el.flipH ? -1 : 1} ${el.flipV ? -1 : 1})"`
}

/** fill covers the box from its centre, cropping the overflow; stretch and tile fit it */
const aspect = (image: BackgroundImage) => (image.mode === 'fill' ? 'xMidYMid slice' : 'none')

/** a picture or texture fill as a pattern: covering the box (fill), stretched over it, or
 * tiled at its size */
function pictureFill(defs: Defs, image: BackgroundImage, w: number, h: number): string {
  const id = defs.id()
  const tile = image.mode === 'tile' && image.tile ? image.tile : { width: w, height: h }
  const size = `width="${n(tile.width)}" height="${n(tile.height)}"`
  const opacity = image.transparency ? ` opacity="${n(1 - image.transparency)}"` : ''
  defs.add(
    `<pattern id="${id}" patternUnits="userSpaceOnUse" ${size}><image href="${escapeMarkup(image.src)}" ${size} preserveAspectRatio="${aspect(image)}"${opacity}/></pattern>`,
  )
  return `url(#${id})`
}

/** a pattern fill: PowerPoint's 8 × 8 cell in its two colours, at its size in px */
function patternFill(defs: Defs, pattern: PatternFill): string {
  const id = defs.id()
  defs.add(
    `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${PATTERN_CELL}" height="${PATTERN_CELL}" viewBox="0 0 8 8"><rect width="8" height="8" fill="${escapeMarkup(pattern.bg)}"/><path d="${patternPath(pattern.preset)}" fill="${escapeMarkup(pattern.fg)}" shape-rendering="crispEdges"/></pattern>`,
  )
  return `url(#${id})`
}

function shapeSvg(el: ShapeElement, defs: Defs): string {
  const geometry = shapeGeometry(el)
  const d = scalePath(geometry.d, el.width / 100, el.height / 100)
  // a preset's own line (brackets, a cube's edges) is stroked apart from its fill
  const outline =
    geometry.line !== undefined ? scalePath(geometry.line, el.width / 100, el.height / 100) : d
  const dash = strokeDash(el)
  // the outline: its gradient or colour, cap, join and dashes
  const line = (paint: string, width: number) =>
    ` stroke="${paint}" stroke-width="${n(width)}" stroke-linecap="${strokeLinecap(el)}" stroke-linejoin="${strokeLinejoin(el)}"${dash ? ` stroke-dasharray="${dash}"` : ''}`
  // a drawn outline (utils/drawn.ts) in place of the plain one
  const drawn =
    el.strokeKind && el.strokeWidth > 0
      ? drawnSvg(
          drawnGeometry({
            id: el.id,
            kind: el.strokeKind,
            params: el.strokeParams,
            width: el.strokeWidth,
            d: outline,
            dash: el.strokeStyle,
            compound: el.strokeCompound,
            rotation: el.rotation,
            flipH: el.flipH,
            flipV: el.flipV,
            passes: el.strokePasses,
          }),
          el.stroke ?? '#000',
        )
      : ''
  const strokePaint =
    el.strokeWidth > 0 && !drawn
      ? el.strokeGradient
        ? gradientDef(defs, el.strokeGradient)
        : escapeMarkup(el.stroke ?? '#000')
      : ''
  const bands = el.strokeWidth > 0 && !drawn ? compoundBands(el.strokeCompound) : []
  const stroke = strokePaint && !bands.length ? line(strokePaint, el.strokeWidth) : ''
  const rule = geometry.fillRule ? ` fill-rule="${geometry.fillRule}"` : ''
  // a compound line: the outline cut into bands by a mask
  let compound = ''
  if (bands.length) {
    const mask = defs.id()
    const pad = el.strokeWidth * 2
    defs.add(
      `<mask id="${mask}" maskUnits="userSpaceOnUse" x="${n(-pad)}" y="${n(-pad)}" width="${n(el.width + 2 * pad)}" height="${n(el.height + 2 * pad)}">${bands
        .map(
          (b) =>
            `<path d="${outline}"${rule} fill="none"${line(b.keep ? '#fff' : '#000', el.strokeWidth * b.width)}/>`,
        )
        .join('')}</mask>`,
    )
    compound = `<path d="${outline}" fill="none"${line(strokePaint, el.strokeWidth)} mask="url(#${mask})"/>`
  }
  const shadow = shadowLayers(
    defs,
    el.shadow,
    (attrs) => `<path d="${d}"${flip(el)}${rule}${attrs ? ` ${attrs}` : ''}/>`,
    el.width,
    el.height,
  )
  // a hand-drawn fill (utils/sketchFill.ts): its pieces under the outline, in place of the fill
  const sketch = el.fillImage || el.fillPattern ? '' : sketchFillSvg(el, geometry)
  const fillPaint = el.fillImage
    ? pictureFill(defs, el.fillImage, el.width, el.height)
    : el.fillPattern
      ? patternFill(defs, el.fillPattern)
      : el.fillSketch
        ? 'none'
        : paint(defs, el.fill)
  // shaded faces and the bevel follow the shape's own fill, as on the canvas (ShapeBody): a
  // hand-drawn fill keeps them though its outline is painted 'none'
  const filled =
    !!el.fillImage ||
    !!el.fillPattern ||
    typeof el.fill !== 'string' ||
    !/^(transparent|none)$/i.test(el.fill)
  const shades = !filled
    ? ''
    : (geometry.shades ?? [])
        .map(
          (s) =>
            `<path d="${scalePath(s.d, el.width / 100, el.height / 100)}" fill="${SHADES[s.shade].color}" fill-opacity="${SHADES[s.shade].opacity}"/>`,
        )
        .join('')
  // a stroke fading out at its end: masked apart from the fill (utils/stroke-fade.ts)
  const share = stroke ? strokeFadeOf(el) : 0
  let faded = ''
  if (share) {
    const mask = defs.id()
    const box = [-el.width, -el.height, el.width * 3, el.height * 3] as const
    const cap = strokeLinecap(el)
    const cuts = fadeMaskSvg(outline, pathLength(outline), share, el.strokeWidth, cap, [...box])
    defs.add(
      `<mask id="${mask}" maskUnits="userSpaceOnUse" x="${n(box[0])}" y="${n(box[1])}" width="${n(box[2])}" height="${n(box[3])}">${cuts}</mask>`,
    )
    faded = `<path d="${outline}" fill="none"${stroke} mask="url(#${mask})"/>`
  }
  const own = outline !== d && stroke && !share ? `<path d="${outline}" fill="none"${stroke}/>` : ''
  // PowerPoint's top bevel, approximated: a lit band inside the edge
  let bevel = ''
  if (el.bevel && filled) {
    const clip = defs.id()
    const light = defs.id()
    defs.add(
      `<clipPath id="${clip}"><path d="${d}"${rule}/></clipPath><linearGradient id="${light}" x1="0" y1="0" x2="1" y2="1">${BEVEL_LIGHT.map((s) => `<stop offset="${s.offset}" stop-color="${s.color}" stop-opacity="${s.opacity}"/>`).join('')}</linearGradient>`,
    )
    bevel = `<path d="${d}" fill="none" stroke="url(#${light})" stroke-width="${n(el.bevel.width * 2)}" stroke-linejoin="round" clip-path="url(#${clip})"/>`
  }
  return `${shadow.under}<g${shadow.filter}${flip(el)}>${sketch}<path d="${d}" fill="${fillPaint}"${rule}${outline === d && !share ? stroke : ''}/>${shades}${bevel}${own}${faded}${compound}${drawn}</g>${shadow.over}`
}

/** a picture's own style: its filters, and nearest-neighbour pixels for pixel art */
function imageStyle(el: ImageElement): string {
  const css = el.filters ? imageFilterCss(el.filters, n) : ''
  const rules = [css && `filter:${css}`, el.pixelated && 'image-rendering:pixelated']
  const style = rules.filter(Boolean).join(';')
  return style ? ` style="${style}"` : ''
}

function imageSvg(el: ImageElement, defs: Defs): string {
  const clip = defs.id()
  // a picture cut to a shape (utils/mask.ts) clips to its outline, else to its radius
  const outline = maskOutline(el)
  const rule = outline?.fillRule ? ` fill-rule="${outline.fillRule}"` : ''
  const shape = outline
    ? `<path d="${outline.d}"${rule}/>`
    : el.radius === 'circle'
      ? `<ellipse cx="${n(el.width / 2)}" cy="${n(el.height / 2)}" rx="${n(el.width / 2)}" ry="${n(el.height / 2)}"/>`
      : `<rect width="${n(el.width)}" height="${n(el.height)}"${el.radius ? ` rx="${n(el.radius)}"` : ''}/>`
  defs.add(`<clipPath id="${clip}">${shape}</clipPath>`)
  const shadow = shadowLayers(
    defs,
    el.shadow,
    (attrs) => (attrs ? shape.replace('/>', ` ${attrs}/>`) : shape),
    el.width,
    el.height,
  )
  let body: string
  if (el.src) {
    const { imgW, imgH, left, top } = cropGeometry(el)
    // a recolour effect: a filter of its own, before the CSS adjustments
    const effect = recolorFilter(el.recolor)
    let recolor = ''
    if (effect) {
      const id = defs.id()
      defs.add(effect.replace('<filter ', `<filter id="${id}" `))
      recolor = ` filter="url(#${id})"`
    }
    // an animated SVG picture is its un-animated drawing (a still file, the same everywhere)
    body = `<g${flip(el)}><image href="${escapeMarkup(artworkStill(el.src))}" x="${n(left)}" y="${n(top)}" width="${n(imgW)}" height="${n(imgH)}" preserveAspectRatio="none"${recolor}${imageStyle(el)}/></g>`
  } else body = `<rect width="${n(el.width)}" height="${n(el.height)}" fill="#eef0f4"/>`
  if (el.src && el.grain)
    body += grainSvg(el.grain, defs.id(), { x: 0, y: 0, w: el.width, h: el.height })
  let border = ''
  if (el.borderWidth && el.borderColor && outline) {
    // along the shape, inside it: a stroke twice the border's width, clipped
    body += `<path d="${outline.d}"${rule} fill="none" stroke="${escapeMarkup(el.borderColor)}" stroke-width="${n(el.borderWidth * 2)}" stroke-linejoin="round"/>`
  } else if (el.borderWidth && el.borderColor) {
    const b = el.borderWidth
    border =
      el.radius === 'circle'
        ? `<ellipse cx="${n(el.width / 2)}" cy="${n(el.height / 2)}" rx="${n((el.width - b) / 2)}" ry="${n((el.height - b) / 2)}" fill="none" stroke="${escapeMarkup(el.borderColor)}" stroke-width="${n(b)}"/>`
        : `<rect x="${n(b / 2)}" y="${n(b / 2)}" width="${n(el.width - b)}" height="${n(el.height - b)}"${el.radius ? ` rx="${n(Math.max(0, el.radius - b / 2))}"` : ''} fill="none" stroke="${escapeMarkup(el.borderColor)}" stroke-width="${n(b)}"/>`
  }
  return `${shadow.under}<g${shadow.filter}><g clip-path="url(#${clip})">${body}</g>${border}</g>${shadow.over}`
}

function lineSvg(el: LineElement, defs: Defs): string {
  const w = Math.max(el.width, 1)
  const h = Math.max(el.height, el.strokeWidth + 2)
  const y = h / 2
  const sw = el.strokeWidth
  const s = Math.max(sw * 3, 10)
  const stroke = escapeMarkup(el.stroke)
  const dash = el.strokeDash
    ? el.strokeDash.values.map((v) => v * el.strokeWidth).join(' ')
    : el.strokeStyle === 'dashed'
      ? `${n(sw * 3)} ${n(sw * 2.2)}`
      : el.strokeStyle === 'dotted'
        ? `${n(sw * 0.1)} ${n(sw * 2)}`
        : el.strokeStyle === 'dash-dot'
          ? `${n(sw * 3)} ${n(sw * 1.5)} ${n(sw)} ${n(sw * 1.5)}`
          : null
  if (el.connector)
    return connectorSvg(
      el,
      dash ?? undefined,
      el.strokeCompound && !el.strokeKind ? defs.id() : undefined,
    )
  const cap = (kind: LineElement['startCap'], atStart: boolean): string => {
    const dimensions = atStart ? el.startCapSize : el.endCapSize
    return lineCapSvg(
      kind,
      atStart ? 0 : w,
      y,
      atStart ? -1 : 1,
      dimensions ? dimensions.length * sw : s,
      sw,
      stroke,
      dimensions ? dimensions.width * sw : undefined,
    )
  }
  const inset = (kind: string) => (kind === 'none' ? 0 : s * 0.55)
  const squash =
    el.height !== h || el.width !== w
      ? ` transform="scale(${n(el.width / w)} ${n(el.height / h)})"`
      : ''
  const [x1, x2] = [inset(el.startCap), w - inset(el.endCap)]
  const linecap = !el.strokeDash && el.strokeStyle === 'dotted' ? 'round' : 'butt'
  let body: string
  if (el.strokeKind && sw > 0)
    // a drawn line (utils/drawn.ts)
    body = drawnSvg(
      drawnGeometry({
        id: el.id,
        kind: el.strokeKind,
        params: el.strokeParams,
        width: sw,
        d: `M${x1} ${y}L${x2} ${y}`,
        dash: el.strokeStyle,
        compound: el.strokeCompound,
        rotation: el.rotation,
        passes: el.strokePasses,
      }),
      el.stroke,
    )
  else {
    // a compound line: cut into bands by a mask, as a shape's outline
    const bands = sw > 0 ? compoundBands(el.strokeCompound) : []
    let mask = ''
    if (bands.length) {
      const id = defs.id()
      defs.add(
        `<mask id="${id}" maskUnits="userSpaceOnUse" x="${n(-sw)}" y="${n(-sw)}" width="${n(w + 2 * sw)}" height="${n(h + 2 * sw)}">${bands
          .map(
            (b) =>
              `<line x1="${n(x1)}" y1="${n(y)}" x2="${n(x2)}" y2="${n(y)}" stroke="${b.keep ? '#fff' : '#000'}" stroke-width="${n(sw * b.width)}" stroke-linecap="${linecap}"/>`,
          )
          .join('')}</mask>`,
      )
      mask = ` mask="url(#${id})"`
    }
    body = `<line x1="${n(x1)}" y1="${n(y)}" x2="${n(x2)}" y2="${n(y)}" stroke="${stroke}" stroke-width="${n(sw)}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linecap="${linecap}"${mask}/>`
  }
  return `<g${squash}>${body}${cap(el.startCap, true)}${cap(el.endCap, false)}</g>`
}

/** a run's text in its case; its first word may begin in the runs before it */
function cased(el: TextElement, style: TextRunStyle, text: string, before: { text: string }[]) {
  const mode = resolveStyle(el, style).textTransform
  return caseText(text, mode, null, before.map((r) => r.text).join(''))?.join('') ?? text
}

/** explicit line breaks only; x follows the alignment (used without a browser) */
function simpleLines(el: TextElement): TextLine[] {
  const lh = el.fontSize * el.lineHeight
  let item = 0
  const paragraphs = textParagraphs(el)
  const own = paragraphMarkers(paragraphs)
  const content = paragraphs.reduce(
    (h, p) => h + lh + (p.spaceBefore ?? 0) + (p.spaceAfter ?? 0),
    0,
  )
  // the text sits inside the box's internal margins
  const ins = el.insets ?? { l: 0, t: 0, r: 0, b: 0 }
  const width = el.width - ins.l - ins.r
  // a fixed-height box places its text as the canvas does (vertical alignment)
  let top = ins.t + (el.height - ins.t - ins.b - content) * verticalShift(el)
  return paragraphs.map((p, i) => {
    // a paragraph's own alignment, spacing and list level (schema 3)
    const align = p.align ?? el.align
    const indent = p.marker?.indent ?? (p.level ?? 0) * 1.4 * el.fontSize
    const x = ins.l + (align === 'center' ? width / 2 : align === 'right' ? width : indent)
    const anchor =
      align === el.align
        ? undefined
        : align === 'center'
          ? 'middle'
          : align === 'right'
            ? 'end'
            : 'start'
    top += p.spaceBefore ?? 0
    const lineTop = top
    top += lh + (p.spaceAfter ?? 0)
    const line = p.runs.map((r) => r.text).join('')
    let marker = ''
    if (el.listStyle === 'bullet' && line.trim()) marker = `${listMarker(el, 1)} `
    if (el.listStyle === 'number' && line.trim()) marker = `${listMarker(el, ++item)} `
    const y = lineTop + (lh - el.fontSize) / 2 + el.fontSize * 0.8
    if (!el.paragraphs) return { y, segments: [{ x, text: marker + line }] }
    // runs flow one after another from the line's start
    const runs = p.runs
      .filter((r) => r.text)
      .map((r) => ({ x, text: r.text, style: r as TextRunStyle, flow: true }))
    const segments = p.marker
      ? [
          {
            x: ins.l + p.marker.x,
            text: own[i] ?? '',
            style: p.marker,
            image: p.marker.image,
            width: p.marker.width,
            height: p.marker.height,
          },
          ...runs.map((r, i) => ({ ...r, flow: i > 0 })),
        ]
      : marker
        ? [{ x, text: marker }, ...runs]
        : runs
    if (segments[0]) segments[0] = { ...segments[0], flow: false }
    return { y, ...(anchor ? { anchor } : {}), segments }
  })
}

/** how far a superscript rises (negative) or a subscript drops below the line, px */
function scriptShift(el: TextElement, style: TextRunStyle | undefined): number {
  if (!el.paragraphs || !style) return 0
  const s = resolveStyle(el, style)
  return s.baseline === 'super' ? -s.fontSize * 0.35 : s.baseline === 'sub' ? s.fontSize * 0.14 : 0
}

/**
 * A text's width and variable axes as attributes (docs/spec/editors.md, Font width and
 * variable axes); optical sizes never automatic, as on the canvas.
 */
function axesAttrs(
  style: Pick<TextElement, 'fontStretch' | 'fontVariation'>,
  root = false,
): string {
  const stretch =
    style.fontStretch !== undefined && style.fontStretch !== 100
      ? ` font-stretch="${n(style.fontStretch)}%"`
      : ''
  const variation = cleanVariation(style.fontVariation)
  const css = [
    variation && `font-variation-settings:${variationSettings(variation)}`,
    root && 'font-optical-sizing:none',
  ].filter(Boolean)
  return `${stretch}${css.length ? ` style="${escapeMarkup(css.join(';'))}"` : ''}`
}

/** the attributes a run's tspan needs on top of the <text> element's base attributes */
function runAttrs(el: TextElement, style: TextRunStyle | undefined): string {
  // with runs, decoration is drawn per run (a parent's decoration cannot be switched off)
  if (!el.paragraphs || !style) return ''
  const s = resolveStyle(el, style)
  const deco = [s.underline && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ')
  // letter spacing is in em: a run with its own size needs its own spacing in px
  const spacing =
    (style.letterSpacing !== undefined || style.fontSize !== undefined) &&
    (s.letterSpacing !== 0 || el.letterSpacing !== 0)
  const script = s.baseline !== 'none'
  return [
    style.fontFamily !== undefined && `font-family="${escapeMarkup(fontStack(s.fontFamily))}"`,
    (style.fontSize !== undefined || script) &&
      `font-size="${n(script ? s.fontSize * SCRIPT_SIZE : s.fontSize)}"`,
    style.fontWeight !== undefined && `font-weight="${n(s.fontWeight)}"`,
    style.fontStretch !== undefined && `font-stretch="${n(s.fontStretch)}%"`,
    style.italic !== undefined && `font-style="${s.italic ? 'italic' : 'normal'}"`,
    style.color !== undefined && `fill="${escapeMarkup(s.color)}"`,
    spacing && `letter-spacing="${n(s.letterSpacing * s.fontSize)}"`,
    deco && `text-decoration="${deco}"`,
  ]
    .filter(Boolean)
    .map((a) => ` ${a}`)
    .join('')
}

/** WordArt warp: the text along its path, stretched over it */
function warpSvg(el: TextElement, defs: Defs, d: string): string {
  const id = defs.id()
  defs.add(`<path id="${id}" d="${d}"/>`)
  const spans = textParagraphs(el)
    .flatMap((p, i) =>
      p.runs
        .filter((r) => r.text)
        .map(
          (r, j, runs) =>
            `<tspan${runAttrs(el, r)}>${escapeMarkup((i > 0 && j === 0 ? ' ' : '') + cased(el, r, r.text, runs.slice(0, j)))}</tspan>`,
        ),
    )
    .join('')
  const stroke =
    el.strokeWidth && el.strokeColor
      ? ` stroke="${escapeMarkup(el.strokeColor)}" stroke-width="${n(el.strokeWidth)}" paint-order="stroke"`
      : ''
  return `<text font-family="${escapeMarkup(fontStack(el.fontFamily))}" font-size="${n(el.fontSize)}" font-weight="${n(el.fontWeight)}"${el.italic ? ' font-style="italic"' : ''}${axesAttrs(el, true)} fill="${escapeMarkup(el.color)}"${stroke}${textFilter(defs, el)}><textPath href="#${id}" textLength="${n(warpLength(el) * 0.98)}" lengthAdjust="spacingAndGlyphs">${spans}</textPath></text>`
}

/** WordArt envelope warp: each glyph stretched between the preset's lines */
function envelopeSvg(el: TextElement, defs: Defs, glyphs: WarpGlyph[]): string {
  const stroke =
    el.strokeWidth && el.strokeColor
      ? ` stroke="${escapeMarkup(el.strokeColor)}" stroke-width="${n(el.strokeWidth)}" paint-order="stroke"`
      : ''
  return `<g${textFilter(defs, el)}>${glyphs
    .map(
      (g) =>
        `<text transform="matrix(${g.matrix.join(' ')})" font-family="${escapeMarkup(fontStack(g.style.fontFamily))}" font-size="${n(g.style.fontSize)}" font-weight="${n(g.style.fontWeight)}"${g.style.italic ? ' font-style="italic"' : ''}${axesAttrs({ fontStretch: g.style.fontStretch, fontVariation: el.fontVariation }, true)} fill="${escapeMarkup(g.style.color)}"${stroke}>${escapeMarkup(g.char)}</text>`,
    )
    .join('')}</g>`
}

function textSvg(box: TextElement, defs: Defs, measure?: MeasureText): string {
  // a shrinking box draws at its scale
  const el = fitted(box)
  const warp = el.warp ? warpPath(el) : null
  if (warp) return warpSvg(el, defs, warp)
  const glyphs = el.warp ? warpGlyphs(el) : null
  if (glyphs) return envelopeSvg(el, defs, glyphs)
  const lines = measure ? measure(el) : simpleLines(el)
  const anchor = measure
    ? 'start'
    : el.align === 'center'
      ? 'middle'
      : el.align === 'right'
        ? 'end'
        : 'start'
  const deco = el.paragraphs
    ? ''
    : [el.underline ? 'underline' : '', el.strike ? 'line-through' : ''].filter(Boolean).join(' ')
  const attrs = [
    `font-family="${escapeMarkup(fontStack(el.fontFamily))}"`,
    `font-size="${n(el.fontSize)}"`,
    `font-weight="${n(el.fontWeight)}"`,
    el.italic ? 'font-style="italic"' : '',
    axesAttrs(el, true).trim(),
    `fill="${escapeMarkup(el.color)}"`,
    el.letterSpacing ? `letter-spacing="${n(el.letterSpacing * el.fontSize)}"` : '',
    anchor !== 'start' ? `text-anchor="${anchor}"` : '',
    deco ? `text-decoration="${deco}"` : '',
    el.strokeWidth && el.strokeColor
      ? `stroke="${escapeMarkup(el.strokeColor)}" stroke-width="${n(el.strokeWidth)}"`
      : '',
  ]
    .filter(Boolean)
    .join(' ')
  const spans = lines
    .flatMap((line) =>
      line.segments
        .filter((s) => s.text.length > 0)
        .map(
          (s, i, segments) =>
            `<tspan${s.flow ? '' : ` x="${n(s.x)}" y="${n(line.y + scriptShift(el, s.style))}"${line.anchor ? ` text-anchor="${line.anchor}"` : ''}`}${runAttrs(el, s.style)}>${escapeMarkup(measure ? s.text : cased(el, s.style ?? {}, s.text, segments.slice(0, i)))}</tspan>`,
        ),
    )
    .join('')
  const bg = el.backgroundColor
    ? `<rect width="${n(el.width)}" height="${n(el.height)}" fill="${escapeMarkup(el.backgroundColor)}"/>`
    : ''
  const images = lines
    .flatMap((line) =>
      line.segments
        .filter((s) => s.image)
        .map(
          (s) =>
            `<image href="${escapeMarkup(s.image!)}" x="${n(s.x)}" y="${n(line.y - s.height!)}" width="${n(s.width!)}" height="${n(s.height!)}"/>`,
        ),
    )
    .join('')
  return `${bg}<text xml:space="preserve" ${attrs}${textFilter(defs, el)}>${spans}</text>${images}`
}

/** a table: cell fills, each cell's text as a text box, then the borders on the grid */
function tableSvg(el: TableElement, defs: Defs, opts: SvgOptions): string {
  const boxes = cellBoxes(el)
  const fills = boxes
    .filter((b) => b.fill)
    .map(
      (b) =>
        `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" fill="${paint(defs, b.fill!)}"/>`,
    )
  const texts = boxes.map((b) => {
    const text = cellText(el, b)
    return `<g transform="translate(${n(text.x)} ${n(text.y)})">${textSvg(text, defs, opts.measure)}</g>`
  })
  const lines = boxes.flatMap((b) => {
    const side = (s: 'top' | 'right' | 'bottom' | 'left') =>
      b.cell.borders?.[s] ?? { color: el.borderColor, width: el.borderWidth }
    return (
      [
        [side('top'), b.x, b.y, b.x + b.w, b.y],
        [side('bottom'), b.x, b.y + b.h, b.x + b.w, b.y + b.h],
        [side('left'), b.x, b.y, b.x, b.y + b.h],
        [side('right'), b.x + b.w, b.y, b.x + b.w, b.y + b.h],
        ...(b.cell.borders?.tlToBr
          ? [[b.cell.borders.tlToBr, b.x, b.y, b.x + b.w, b.y + b.h] as const]
          : []),
      ] as const
    )
      .filter(([s]) => s.width > 0)
      .map(
        ([s, x1, y1, x2, y2]) =>
          `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${escapeMarkup(s.color)}" stroke-width="${n(s.width)}"${s.strokeDash ? ` stroke-dasharray="${strokeDash({ strokeWidth: s.width, strokeDash: s.strokeDash })}"` : ''}/>`,
      )
  })
  return [...fills, ...texts, ...lines].join('')
}

/** Static controls in a vector export: their label, field and initial state. */
function formSvg(el: FormControlElement, defs: Defs, opts: SvgOptions): string {
  const toggle = el.control === 'checkbox' || el.control === 'radio'
  const button = el.control === 'button'
  const size = el.fontSize
  const labelHeight = size * 1.25
  const gap = size * 0.35
  const top = toggle || button ? 0 : labelHeight + gap
  const fieldHeight = Math.max(0, el.height - top)
  const label = (
    text: string,
    x: number,
    y: number,
    width: number,
    height: number,
    center = false,
  ) =>
    `<g transform="translate(${n(x)} ${n(y)})">${textSvg(
      createText({
        text,
        width,
        height,
        fontFamily: el.fontFamily,
        fontSize: size,
        fontWeight: el.fontWeight,
        color: el.color,
        autoHeight: false,
        align: center ? 'center' : 'left',
        verticalAlign: center ? 'middle' : 'top',
      }),
      defs,
      opts.measure,
    )}</g>`
  if (toggle) {
    const y = (el.height - size) / 2
    const outline =
      el.control === 'radio'
        ? `<circle cx="${n(size / 2)}" cy="${n(el.height / 2)}" r="${n(size / 2)}"`
        : `<rect y="${n(y)}" width="${n(size)}" height="${n(size)}" rx="${n(Math.min(el.radius, size / 4))}"`
    const mark = !el.checked
      ? ''
      : el.control === 'radio'
        ? `<circle cx="${n(size / 2)}" cy="${n(el.height / 2)}" r="${n(size / 4)}" fill="${escapeMarkup(el.color)}"/>`
        : `<path d="M${n(size * 0.2)} ${n(y + size * 0.5)}l${n(size * 0.2)} ${n(size * 0.2)}l${n(size * 0.4)} ${n(-size * 0.45)}" fill="none" stroke="${escapeMarkup(el.color)}" stroke-width="${n(size / 8)}"/>`
    return `${outline} fill="${escapeMarkup(el.fill)}" stroke="${escapeMarkup(el.stroke)}" stroke-width="${n(el.strokeWidth)}"/>${mark}${label(el.label, size + gap, (el.height - labelHeight) / 2, Math.max(0, el.width - size - gap), labelHeight)}`
  }
  const box = `<rect y="${n(top)}" width="${n(el.width)}" height="${n(fieldHeight)}" rx="${n(el.radius)}" fill="${escapeMarkup(el.fill)}" stroke="${escapeMarkup(el.stroke)}" stroke-width="${n(el.strokeWidth)}"/>`
  const content = button
    ? el.label
    : el.control === 'select'
      ? el.options.includes(el.value)
        ? el.value
        : (el.options[0] ?? '')
      : el.value || el.placeholder
  const inset = button ? 0 : size * 0.65
  let body =
    box +
    (button ? '' : label(el.label, 0, 0, el.width, labelHeight)) +
    label(
      content,
      inset,
      top + (button ? 0 : size * 0.5),
      Math.max(0, el.width - inset * 2),
      Math.max(0, fieldHeight - (button ? 0 : size)),
      button,
    )
  if (el.control === 'select' || el.control === 'number') {
    const x = el.width - size
    const y = top + fieldHeight / 2
    const down = `M${n(x - size / 4)} ${n(y)}l${n(size / 4)} ${n(size / 4)}l${n(size / 4)} ${n(-size / 4)}`
    const up =
      el.control === 'number'
        ? `M${n(x - size / 4)} ${n(y - size / 4)}l${n(size / 4)} ${n(-size / 4)}l${n(size / 4)} ${n(size / 4)}`
        : ''
    body += `<path d="${down}${up}" fill="none" stroke="${escapeMarkup(el.color)}" stroke-width="1.5"/>`
  }
  return body
}

function elementSvg(el: CanvasElement, defs: Defs, opts: SvgOptions): string {
  if (el.hidden) return ''
  if (el.type === 'unknown') el = unknownAppearance(el, t('Needs a newer GladOffice'))
  if (el.type === 'code') el = codeAppearance(el, t('Code'))
  let body = ''
  if (el.type === 'shape') body = shapeSvg(el, defs)
  else if (el.type === 'image') body = imageSvg(el, defs)
  else if (el.type === 'line') body = lineSvg(el, defs)
  else if (el.type === 'text')
    body = textSvg(withPageNumber(el, opts.pageNumber), defs, opts.measure)
  else if (el.type === 'group') body = el.children.map((c) => elementSvg(c, defs, opts)).join('')
  else if (el.type === 'table') body = tableSvg(el, defs, opts)
  else if (el.type === 'chart') body = chartSvgNow(el) ?? ''
  else if (el.type === 'embed') body = embedPlaceholderSvg(el, undefined, true)
  // a 3D model is its poster (scene3d-embed.md), a light field its still moment's (video.md, 14)
  else if ((el.type === 'model3d' || el.type === 'lightfield') && el.poster)
    body = `<image href="${escapeMarkup(el.poster)}" width="${n(el.width)}" height="${n(el.height)}" preserveAspectRatio="none"/>`
  else if (el.type === 'form') body = formSvg(el, defs, opts)
  const transform = `translate(${n(el.x)} ${n(el.y)})${el.rotation ? ` rotate(${n(el.rotation)} ${n(el.width / 2)} ${n(el.height / 2)})` : ''}`
  const opacity = el.opacity !== undefined && el.opacity < 1 ? ` opacity="${n(el.opacity)}"` : ''
  return `<g transform="${transform}"${opacity} data-el-id="${escapeMarkup(el.id)}">${body}</g>`
}

/** the page's background picture: covering the page (fill), stretched, or a pattern of tiles */
function backgroundImageSvg(
  defs: Defs,
  image: BackgroundImage | undefined,
  w: number,
  h: number,
): string {
  if (!image) return ''
  const opacity = image.transparency ? ` opacity="${n(1 - image.transparency)}"` : ''
  const href = escapeMarkup(image.src)
  if (image.mode !== 'tile' || !image.tile)
    return `<image href="${href}" width="${n(w)}" height="${n(h)}" preserveAspectRatio="${aspect(image)}"${opacity}/>`
  const id = defs.id()
  const { width: tw, height: th } = image.tile
  defs.add(
    `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${n(tw)}" height="${n(th)}"><image href="${href}" width="${n(tw)}" height="${n(th)}" preserveAspectRatio="none"/></pattern>`,
  )
  return `<rect width="${n(w)}" height="${n(h)}" fill="url(#${id})"${opacity}/>`
}

export function pageToSvg(doc: ArtboardDocument, pageIndex: number, opts: SvgOptions = {}): string {
  const page = doc.pages[pageIndex]
  const w = doc.width
  const h = pageHeight(doc, page)
  const defs = new Defs(opts.prefix ?? `p${pageIndex + 1}-`)
  const background =
    `<rect width="${n(w)}" height="${n(h)}" fill="${paint(defs, page.background, { w, h })}"/>` +
    backgroundImageSvg(defs, page.backgroundImage, w, h) +
    (opts.flyThroughStill
      ? backgroundImageSvg(defs, { src: opts.flyThroughStill, mode: 'stretch' }, w, h)
      : '')
  const numbered = { ...opts, pageNumber: pageIndex + 1 }
  const grain = page.grain ? `\n${grainSvg(page.grain, defs.id(), { x: 0, y: 0, w, h })}` : ''
  const body = page.elements.map((el) => elementSvg(el, defs, numbered)).join('\n') + grain
  const style = opts.fonts?.length
    ? `<style>\n${embeddedFontCss(opts.fonts, fontDataUrl)}\n</style>\n`
    : ''
  // the document's Info as Dublin Core (docs/format/README.md, In other formats)
  const info = dublinCoreMarkup(doc.info)
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n(w)}" height="${n(h)}" viewBox="0 0 ${n(w)} ${n(h)}">
${info ? `${info}\n` : ''}<defs>
${style}${defs}
</defs>
${background}
${body}
</svg>
`
}

/**
 * SVG of the chosen pages: one file, or a zip when there are several. `onMissingFonts`
 * hears the families it does not carry (docs/spec/fonts.md, Exports).
 */
export async function exportSvg(
  doc: ArtboardDocument,
  pageIndexes: number[],
  {
    onMissingFonts,
    zip = false,
    fontScope,
    ...opts
  }: SvgOptions & {
    onMissingFonts?: (families: string[]) => void
    /** a zip even of one page (Batch convert: every page in one zip; conversions.md 10.7) */
    zip?: boolean
    /** how much of each font goes in (docs/spec/font-embedding.md, 7); default Used slices */
    fontScope?: FontEmbedScope
  } = {},
): Promise<Blob> {
  // a shader background as at rest on the canvas: its gradient and still frame, which win
  // over a hand-drawn fill (docs/spec/motion.md, 9.14); on the exported pages only
  const { withShaderStills } = await import('../animation/shader-still')
  const ready = await inlineBlobImages(
    withShaderStills(drawableDocument(doc, t('Needs a newer GladOffice'), t('Code')), pageIndexes),
  )
  if (pageIndexes.some((i) => hasChart(ready.pages[i]?.elements ?? []))) await loadChartRenderer()
  const missing = new Set<string>()
  // each SVG stands alone: it carries the font files its own text needs
  const page = async (i: number) => {
    const source = ready.pages[i]!
    const embedded = await collectFonts([source], fontScope)
    for (const family of embedded.missing) missing.add(family)
    const shot = pageShot(ready, source, 'still')
    const flyThroughStill = shot?.faces
      ? await (
          await import('../fly-through/still')
        ).flyThroughStill(shot, {
          width: ready.width,
          height: pageHeight(ready, source),
        })
      : undefined
    return pageToSvg(ready, i, { ...opts, fonts: embedded.fonts, flyThroughStill })
  }
  let blob: Blob
  if (pageIndexes.length === 1 && !zip) {
    blob = new Blob([await page(pageIndexes[0])], { type: 'image/svg+xml' })
  } else {
    const slugs = pageSlugs(ready, { firstIsIndex: false })
    const files: Record<string, Uint8Array> = {}
    for (const i of pageIndexes)
      files[`${String(i + 1).padStart(2, '0')}-${slugs[i]}.svg`] = strToU8(await page(i))
    blob = await (await import('./glad-package')).zipOffPage(files)
  }
  onMissingFonts?.([...missing].sort((a, b) => a.localeCompare(b)))
  return blob
}
