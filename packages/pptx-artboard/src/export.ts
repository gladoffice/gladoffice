// SPDX-License-Identifier: Apache-2.0
// Artboard document → PPTX through pptx-engine (docs/spec/pptx-mapping.md, Export).
// Slide size and order, backgrounds, text boxes with their runs, pictures, shapes,
// lines, groups (flattened), links, entrance animations, transitions and speaker
// notes. Anything it cannot write is named in the notice.
import {
  ADJUSTABLE,
  adjustmentsOf,
  connectorEnds,
  drawnToneColor,
  cropGeometry,
  buildTimeline,
  effectOf,
  slamSide,
  marksAsRuns,
  pageContext,
  effectsOf,
  toChain,
  setEffects,
  TRANSITIONS,
  paragraphBuild,
  sectionRanges,
  mediaExtension,
  withPageNumber,
  resolveStyle,
  textParagraphs,
  type ArtboardDocument,
  type BackgroundImage,
  type Effects,
  type CanvasElement,
  type EffectSound,
  type ElementAnimation,
  type ElementLink,
  type Fill,
  type Page,
  type ImageElement,
  type LineCap,
  type LineElement,
  type PatternFill,
  type Shadow,
  type ShapeElement,
  type TextElement,
  type TextParagraph,
  imageMask,
  shapeById,
  shapeGeometry,
  embedAsTextBox,
  deriveTheme,
  mastersForExport,
} from '@gladoffice/artboard/model'
import {
  addElement,
  setElementConnection,
  groupElements,
  addPicture,
  createBlankPptx,
  deleteElement,
  editPictureSrcRect,
  insertSlideWithLayout,
  setSlideBgGraphicsHidden,
  setSlideLayout,
  escapeXmlAttr,
  addChart,
  addMedia,
  appendRawElements,
  elementSpid,
  ensureRunLinkRels,
  insertBlankSlide,
  nextCNvPrId,
  openPptx,
  savePptx,
  setElementFill,
  setElementImageFill,
  setElementLink,
  setPictureOpacity,
  setElementTextBodyProps,
  setShapeCustomGeometry,
  setSlideAnimations,
  setSections,
  setSlideAdvanceTime,
  setSlideBackground,
  setSlideBackgroundImage,
  setSlideHidden,
  setSlideNotes,
  setSlideSize,
  setSlideTransition,
  type GradientFillPatch,
  type OpenedPptx,
  type Paragraph,
  type Slide,
  type SlideAnimation,
  type SlideElement,
  type TextRun,
} from '@gladoffice/pptx-engine'
import { fallbackRuns } from '@gladoffice/fonts/fallback'
import { widthFamily } from '@gladoffice/fonts/width'
import { imageDpiFromBytes, imageSizeFromBytes } from '@gladoffice/pptx-render'
import { custGeomXml, type CustGeomPath } from '@gladoffice/pptx-engine/custgeom'
import { pathToCustGeom } from './svg-path'
import { drawnLineFreeform, drawnOutlineFreeform, freeformXml, type Freeform } from './drawn'
import { tableXml } from './table'
import { writeTableStyle } from './table-styles'
import { writeTableImages } from './table-images'
import { chartAreaXml, chartOptions, chartStyleXml, comboXml } from './chart'
import { NATIVE_TRANSITIONS, P14, P15 } from './transitions'
import { urlBytes } from './media'
import { patchMediaTimingXml, readMediaTiming } from './media-timing'
import { writeComments } from './comments'
import type { PptxSource } from './import'
import { recolorXml } from './recolor'
import { FRAME_FILL, FRAME_LINE, frameDescr } from './frame'
import { addSvgBlip, withSvgBlip } from './svg-blip'
import { drawnKey, masterPackage, slotsFor } from './masters-export'
import { writeTheme } from './theme'
import { writeDefaultShape } from './defaults'
import { writeGuides } from './guides'
import { writeCustomShows } from './custom-shows'
import { writeShowAnimation } from './show-props'
import { writeEffectSounds, writeTransitionSound } from './sounds'
import { EMU_PER_PX, emu, hexColor, ooxmlAngle, ptFromPx } from './units'
import { fromBase64 } from '@gladoffice/platform/base64'

/** Image bytes for a `src`; null leaves the picture out (and names it in the notice). */
export type LoadImage = (src: string) => Promise<{ bytes: Uint8Array; ext: string } | null>

export interface ExportNotice {
  page: number
  kind: CanvasElement['type'] | 'image-source' | 'animation-effect'
  /** the element's name or id */
  element: string
}

const EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tiff'])

/** `data:` URLs decode here; the host supplies everything else (no network by default). */
export const loadDataUrl: LoadImage = async (src) => {
  const m = /^data:image\/([a-z+]+);base64,([A-Za-z0-9+/=]+)$/i.exec(src)
  const ext = m?.[1]!.toLowerCase().replace('jpeg', 'jpg')
  if (!m || !ext || !EXTENSIONS.has(ext)) return null
  return { bytes: fromBase64(m[2]!), ext }
}

const offset = (el: CanvasElement) => ({
  x: emu(el.x),
  y: emu(el.y),
  cx: Math.max(1, emu(el.width)),
  cy: Math.max(1, emu(el.height)),
})

function rotate(el: SlideElement, degrees: number): void {
  if (!degrees) return
  el.transform = { ...el.transform, rot: Math.round(degrees * 60000) }
  el.dirtyTransform = true
}

/** A colour with the element's opacity folded into its alpha. */
function withOpacity(css: string, opacity: number): string | null {
  const color = hexColor(css)
  if (!color) return null
  const alpha = (color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1) * opacity
  return alpha >= 0.999
    ? color.slice(0, 7)
    : color.slice(0, 7) +
        Math.round(alpha * 255)
          .toString(16)
          .padStart(2, '0')
          .toUpperCase()
}

function gradient(fill: Exclude<Fill, string>): GradientFillPatch | null {
  const stops = fill.stops.flatMap((s) => {
    const color = hexColor(s.color)
    return color ? [{ pos: s.offset, color }] : []
  })
  if (stops.length < 2) return null
  return {
    stops,
    ...(fill.type === 'radial' ? { radial: true } : { angle: ooxmlAngle(fill.angle) }),
  }
}

/**
 * The page's background picture over its fill: `<a:blipFill>` with `a:stretch` or
 * `a:tile` at the tile's size, translucent through `alphaModFix`; a stretched SVG also
 * carries the SVG itself (`svgFill`).
 */
export async function backgroundImage(
  opened: OpenedPptx,
  slide: Slide,
  image: BackgroundImage,
  load: LoadImage,
): Promise<boolean> {
  const picture = await load(image.src).catch(() => null)
  if (!picture || !EXTENSIONS.has(picture.ext)) return false
  if (!setSlideBackgroundImage(opened, slide, picture, image.mode === 'tile')) return false
  const bg = /<p:bg>[\s\S]*?<\/p:bg>/.exec(slide.bodyPrefix)?.[0]
  if (!bg) return true
  const after = svgFill(opened, slide, blipLook(bg, image, picture.bytes), image)
  if (after !== bg) slide.bodyPrefix = slide.bodyPrefix.replace(bg, () => after)
  return true
}

/** a written `<a:blipFill>`'s transparency (`alphaModFix`, with the opacity of the shape
 * it fills) and tile size (`a:tile sx sy`) */
function blipLook(xml: string, image: BackgroundImage, bytes: Uint8Array, opacity = 1): string {
  const alpha = (1 - (image.transparency ?? 0)) * opacity
  if (alpha < 0.999)
    xml = xml.replace(
      /<a:blip ([^>]*?)\/>/,
      `<a:blip $1><a:alphaModFix amt="${Math.round(Math.max(0, alpha) * 100000)}"/></a:blip>`,
    )
  const size = image.mode === 'tile' && image.tile ? imageSizeFromBytes(bytes) : undefined
  if (size && image.tile) {
    // one picture px is 144/dpi page px (PowerPoint lays dpi-less bitmaps out at 144 dpi)
    const dpi = imageDpiFromBytes(bytes)
    const sx = image.tile.width / (size.w * (144 / (dpi?.x ?? 144)))
    const sy = image.tile.height / (size.h * (144 / (dpi?.y ?? 144)))
    xml = xml.replace(
      'sx="100000" sy="100000"',
      `sx="${Math.round(sx * 100000)}" sy="${Math.round(sy * 100000)}"`,
    )
  }
  return xml
}

/** a shape's picture or texture fill as its `<a:blipFill>`; false when the picture is missing */
async function shapePicture(
  opened: OpenedPptx,
  slide: Slide,
  id: string,
  image: BackgroundImage,
  load: LoadImage,
  opacity: number,
): Promise<boolean> {
  const picture = await load(image.src).catch(() => null)
  if (!picture || !EXTENSIONS.has(picture.ext)) return false
  if (!setElementImageFill(opened, slide, id, picture, { tile: image.mode === 'tile' }))
    return false
  const live = slide.elements.find((e) => e.id === id)
  if (live)
    live.anchor.originalXml = svgFill(
      opened,
      slide,
      blipLook(live.anchor.originalXml, image, picture.bytes, opacity),
      image,
    )
  return true
}

/**
 * A stretched SVG picture fill with its SVG beside the PNG, as an SVG picture has. A tiled
 * one stays the PNG alone: `a:tile sx sy` scale the PNG's pixel size, which an SVG does not
 * share, and the SVG would come back without its tile size.
 */
const svgFill = (opened: OpenedPptx, slide: Slide, xml: string, image: BackgroundImage) =>
  (image.mode === 'stretch' && withSvgBlip(opened, slide, xml, image.src)) || xml

export function background(opened: OpenedPptx, slide: Slide, fill: Fill): void {
  if (typeof fill === 'string') {
    const color = hexColor(fill)
    if (color) setSlideBackground(opened, slide, color)
    return
  }
  const patch = gradient(fill)
  if (patch) setSlideBackground(opened, slide, patch)
}

const DASH = { solid: undefined, dashed: 'dash', dotted: 'sysDot', 'dash-dot': 'dashDot' } as const

/** Only shapes that look the same at any aspect map to presets; the rest are freeforms. */
const PRESETS: Record<
  string,
  {
    kind: string
    adjustments?: Record<string, number>
  }
> = {
  rect: { kind: 'rect' },
  circle: { kind: 'ellipse' },
  triangle: { kind: 'triangle' },
  'right-triangle': { kind: 'rtTriangle' },
  diamond: { kind: 'diamond' },
  pill: { kind: 'roundRect', adjustments: { adj: 50000 } },
}

/** a PowerPoint preset the library draws from its definition saves as that preset */
const presetOf = (shapeId: string) => {
  const kind = shapeById(shapeId).preset
  return kind ? { kind } : undefined
}

/** The preset a library shape writes, with its yellow-handle values; none: a freeform. */
function presetFor(
  shapeId: string,
  adjust?: Record<string, number>,
): { kind: string; adjustments?: Record<string, number> } | undefined {
  // a plain rounded rectangle saves as the corners it draws (adjust.ts, `plain`)
  const adjustable = ADJUSTABLE[shapeId]
  return adjustable && (adjust || adjustable.plain)
    ? { kind: adjustable.preset, adjustments: adjustmentsOf(shapeId, adjust)! }
    : (PRESETS[shapeId] ?? presetOf(shapeId))
}

/** `<a:prstGeom>` with its adjustments */
function prstGeomXml(kind: string, adjustments?: Record<string, number>): string {
  const gds = Object.entries(adjustments ?? {})
    .map(([name, v]) => `<a:gd name="${escapeXmlAttr(name)}" fmla="val ${Math.round(v)}"/>`)
    .join('')
  return `<a:prstGeom prst="${escapeXmlAttr(kind)}"><a:avLst>${gds}</a:avLst></a:prstGeom>`
}

/** presets that look the same flipped: a flipped picture keeps them as presets */
const SYMMETRIC = new Set(['rect', 'ellipse', 'roundRect', 'diamond'])

/** a freeform mirrored in its own box, as PowerPoint's flips mirror it back */
function mirrored(geom: CustGeomPath, flipH: boolean, flipV: boolean): CustGeomPath {
  return {
    ...geom,
    cmds: geom.cmds.map((c) => ({
      op: c.op,
      pts: c.pts.map((v, i) => (i % 2 ? (flipV ? geom.h - v : v) : flipH ? geom.w - v : v)),
    })),
  }
}

/**
 * A picture's outline as PowerPoint geometry (docs/spec/editors.md, Pictures cut to a
 * shape): its mask as a shape with that id writes it, else `ellipse` for the circle and
 * `roundRect` for a radius; null for a rectangle. The box is the picture's in EMU.
 */
function pictureGeometryXml(el: ImageElement, cx: number, cy: number): string | null {
  const mask = imageMask(el)
  if (mask) {
    const flipped = el.flipH || el.flipV
    const preset = presetFor(mask)
    if (preset && (!flipped || SYMMETRIC.has(preset.kind)))
      return prstGeomXml(preset.kind, preset.adjustments)
    // PowerPoint mirrors a flipped picture's geometry: write it mirrored, so it shows as drawn
    const geom = pathToCustGeom(
      shapeGeometry({ shapeId: mask, width: el.width, height: el.height }).d,
      cx,
      cy,
    )
    return custGeomXml(flipped ? mirrored(geom, el.flipH, el.flipV) : geom)
  }
  if (el.radius === 'circle') return prstGeomXml('ellipse')
  if (el.radius > 0) {
    const adj = Math.min(50000, (el.radius / Math.max(1e-6, Math.min(el.width, el.height))) * 1e5)
    return prstGeomXml('roundRect', { adj })
  }
  return null
}

/** a colour as `<a:srgbClr>`, its alpha as `<a:alpha>` */
function colorXml(css: string): string | null {
  const c = hexColor(css)
  if (!c) return null
  const alpha = c.length === 9 ? Math.round((parseInt(c.slice(7), 16) / 255) * 100000) : 100000
  return `<a:srgbClr val="${c.slice(1, 7)}">${alpha < 100000 ? `<a:alpha val="${alpha}"/>` : ''}</a:srgbClr>`
}

/** PowerPoint's outer, inner or perspective shadow (CT_OuterShadowEffect attribute order) */
function shadowXml(s: Shadow): string | null {
  const color = colorXml(s.color)
  if (!color) return null
  const dist = emu(Math.hypot(s.x, s.y))
  const deg = dist ? ((((Math.atan2(s.y, s.x) * 180) / Math.PI) % 360) + 360) % 360 : 0
  const base = `blurRad="${emu(s.blur)}" dist="${dist}" dir="${Math.round(deg * 60000) % 21600000}"`
  if (s.inner) return `<a:innerShdw ${base}>${color}</a:innerShdw>`
  const k = (deg: number | undefined) => Math.round((deg ?? 0) * 60000)
  const persp = [
    s.sx !== undefined && s.sx !== 1 ? ` sx="${Math.round(s.sx * 100000)}"` : '',
    s.sy !== undefined && s.sy !== 1 ? ` sy="${Math.round(s.sy * 100000)}"` : '',
    s.kx ? ` kx="${k(s.kx)}"` : '',
    s.ky ? ` ky="${k(s.ky)}"` : '',
    s.align && s.align !== 'b' ? ` algn="${s.align}"` : '',
  ].join('')
  return `<a:outerShdw ${base}${persp} rotWithShape="0">${color}</a:outerShdw>`
}

/** PowerPoint's glow, shadow, reflection and soft edges for a written element, in schema order */
function addEffects(slide: Slide, id: string, el: Effects & { shadow?: Shadow }): void {
  const parts: string[] = []
  if (el.glow) {
    const color = colorXml(el.glow.color)
    if (color) parts.push(`<a:glow rad="${emu(el.glow.size)}">${color}</a:glow>`)
  }
  const shadow = el.shadow && shadowXml(el.shadow)
  if (shadow) parts.push(shadow)
  if (el.reflection) {
    const r = el.reflection
    parts.push(
      `<a:reflection blurRad="6350" stA="${Math.round((1 - r.transparency) * 100000)}" endA="300" endPos="${Math.round(r.size * 100000)}" dist="${emu(r.distance)}" dir="5400000" sy="-100000" algn="bl" rotWithShape="0"/>`,
    )
  }
  if (el.softEdge) parts.push(`<a:softEdge rad="${emu(el.softEdge)}"/>`)
  if (!parts.length) return
  const live = slide.elements.find((e) => e.id === id)
  if (!live) return
  const xml = live.anchor.originalXml
  live.anchor.originalXml = /<a:effectLst\/>/.test(xml)
    ? xml.replace(/<a:effectLst\/>/, `<a:effectLst>${parts.join('')}</a:effectLst>`)
    : xml.includes('<a:effectLst>')
      ? xml.replace('</a:effectLst>', `${parts.join('')}</a:effectLst>`)
      : xml.replace('</p:spPr>', `<a:effectLst>${parts.join('')}</a:effectLst></p:spPr>`)
}

async function shape(
  opened: OpenedPptx,
  slide: Slide,
  el: ShapeElement,
  load: LoadImage,
): Promise<boolean> {
  // a shape with its own path is always a freeform; one with yellow-handle values is
  // PowerPoint's preset with them
  const preset = el.path ? undefined : presetFor(el.shapeId, el.adjust)
  const solid = typeof el.fill === 'string' ? withOpacity(el.fill, el.opacity) : null
  // a drawn outline is a freeform of its own, grouped with the shape (writeElements)
  const stroke = el.stroke && el.strokeWidth > 0 && !el.strokeKind ? hexColor(el.stroke) : null
  // ink: a highlighter's translucency is its stroke's alpha
  const inkStroke = el.ink && stroke ? withOpacity(stroke.slice(0, 7), el.opacity) : null
  const box = offset(el)
  const added = addElement(slide, {
    kind: preset?.kind ?? 'rect',
    offset: box,
    ...(preset?.adjustments ? { adjustments: preset.adjustments } : {}),
    ...(solid ? { fillColor: solid } : {}),
    ...(stroke
      ? { stroke: { color: inkStroke ?? stroke.slice(0, 7), widthEmu: emu(el.strokeWidth) } }
      : {}),
    ...(el.flipH ? { flipH: true } : {}),
    ...(el.flipV ? { flipV: true } : {}),
  })
  // ink keeps its name, which marks it as ink when the deck comes back (import.ts)
  if (el.ink)
    added.anchor.originalXml = added.anchor.originalXml.replace(
      /(<p:cNvPr id="\d+" name=")Shape /,
      `$1${el.name === 'Highlighter' ? 'Highlighter' : 'Ink'} `,
    )
  // freeforms first: replacing the geometry resets pending patches
  if (!preset) {
    setShapeCustomGeometry(slide, added.id, pathToCustGeom(shapeGeometry(el).d, box.cx, box.cy))
  }
  // dashes, a gradient line, caps, joins and compound lines go through the engine's stroke
  const lineGradient = stroke && el.strokeGradient ? gradient(el.strokeGradient) : null
  const dash = el.strokeDash?.preset ?? (el.strokeStyle ? DASH[el.strokeStyle] : undefined)
  if (stroke && (dash || lineGradient || el.strokeCap || el.strokeJoin || el.strokeCompound)) {
    added.stroke = {
      fill: lineGradient
        ? {
            type: 'gradient',
            stops: lineGradient.stops,
            angle: lineGradient.angle ?? 0,
          }
        : { type: 'solid', color: stroke.slice(0, 7) },
      width: emu(el.strokeWidth),
      ...(dash ? { dash } : {}),
      ...(el.strokeCap ? { cap: el.strokeCap } : {}),
      ...(el.strokeJoin ? { join: el.strokeJoin } : {}),
      ...(el.strokeCompound ? { compound: el.strokeCompound } : {}),
    }
    added.dirtyStroke = true
  }
  rotate(added, el.rotation)
  addEffects(slide, added.id, el)
  if (el.fillPattern) patternFill(slide, added.id, el.fillPattern, el.opacity)
  if (el.bevel) addBevel(slide, added.id, el.bevel)
  if (typeof el.fill !== 'string') {
    const patch = gradient(el.fill)
    if (patch) setElementFill(opened, slide, added.id, patch)
  }
  // a picture or texture fill replaces the colour (the notice names a missing picture)
  if (el.fillImage) return shapePicture(opened, slide, added.id, el.fillImage, load, el.opacity)
  return true
}

/** a pattern fill as `<a:pattFill>` in place of the shape's solid fill */
function patternFill(slide: Slide, id: string, pattern: PatternFill, opacity: number): void {
  const live = slide.elements.find((e) => e.id === id)
  const fg = colorXml(withOpacity(pattern.fg, opacity) ?? '#000000')
  const bg = colorXml(withOpacity(pattern.bg, opacity) ?? '#ffffff')
  if (!live || !fg || !bg) return
  const xml = `<a:pattFill prst="${pattern.preset}"><a:fgClr>${fg}</a:fgClr><a:bgClr>${bg}</a:bgClr></a:pattFill>`
  live.anchor.originalXml = live.anchor.originalXml.replace(
    /(<\/a:prstGeom>|<\/a:custGeom>)(<a:solidFill>(?:(?!<\/a:solidFill>)[\s\S])*<\/a:solidFill>|<a:noFill\/>)?/,
    `$1${xml}`,
  )
}

/** PowerPoint's top bevel: a straight-on scene and the shape's `<a:sp3d><a:bevelT>` */
function addBevel(slide: Slide, id: string, bevel: NonNullable<ShapeElement['bevel']>): void {
  const live = slide.elements.find((e) => e.id === id)
  if (!live) return
  const xml =
    '<a:scene3d><a:camera prst="orthographicFront"/><a:lightRig rig="threePt" dir="t"/></a:scene3d>' +
    `<a:sp3d><a:bevelT w="${emu(bevel.width)}" h="${emu(bevel.height)}" prst="${bevel.preset}"/></a:sp3d>`
  live.anchor.originalXml = live.anchor.originalXml.replace('</p:spPr>', `${xml}</p:spPr>`)
}

/** Arrowheads PowerPoint can draw; square and bar caps have no equivalent. */
const ENDS: Partial<Record<LineCap, 'arrow' | 'triangle' | 'stealth' | 'diamond' | 'oval'>> = {
  arrow: 'arrow',
  triangle: 'triangle',
  circle: 'oval',
  stealth: 'stealth',
  diamond: 'diamond',
}

function line(opened: OpenedPptx, index: number, slide: Slide, el: LineElement): void {
  const color = hexColor(el.stroke)?.slice(0, 7) ?? '#000000'
  if (el.connector) return connector(slide, el, color)
  const drawn = drawnLineFreeform(el)
  if (drawn) {
    const parts = freeform(slide, drawn, el.stroke, el.opacity, el.rotation)
    // a realistic kind: its layers grouped
    if (parts.length > 1)
      groupElements(
        opened,
        index,
        parts.map((p) => p.id),
      )
    return
  }
  const added = addElement(slide, {
    kind: 'line',
    // the segment runs through the middle of the element's box
    offset: { x: emu(el.x), y: emu(el.y + el.height / 2), cx: Math.max(1, emu(el.width)), cy: 0 },
    stroke: { color, widthEmu: emu(el.strokeWidth) },
  })
  lineStroke(added, el)
  rotate(added, el.rotation)
}

/**
 * A drawn line or outline (drawn.ts) as freeforms filled with the stroke colour, no
 * outline, turned and flipped as its element: one for a plain kind, one per layer in the
 * layer's colour and alpha for a realistic kind.
 */
function freeform(
  slide: Slide,
  f: Freeform,
  color: string,
  opacity: number,
  rotation: number,
  flips: { flipH?: boolean; flipV?: boolean } = {},
): SlideElement[] {
  const plain = f.layers.length === 1 && f.layers[0]!.tone === 'body' && f.layers[0]!.alpha >= 1
  return f.layers.map((layer) =>
    freeformLayer(
      slide,
      f,
      layer,
      plain ? color : drawnToneColor(color, layer.tone),
      opacity * layer.alpha,
      rotation,
      flips,
    ),
  )
}

function freeformLayer(
  slide: Slide,
  f: Freeform,
  layer: Freeform['layers'][number],
  color: string,
  opacity: number,
  rotation: number,
  flips: { flipH?: boolean; flipV?: boolean },
): SlideElement {
  const cx = Math.max(1, emu(f.width))
  const cy = Math.max(1, emu(f.height))
  const added = addElement(slide, {
    kind: 'rect',
    offset: { x: emu(f.x), y: emu(f.y), cx, cy },
    fillColor: withOpacity(color, opacity * f.opacity) ?? '#000000',
    ...(flips.flipH ? { flipH: true } : {}),
    ...(flips.flipV ? { flipV: true } : {}),
  })
  setShapeCustomGeometry(slide, added.id, {
    w: cx,
    h: cy,
    cmds: [
      { op: 'M', pts: [0, 0] },
      { op: 'L', pts: [cx, cy] },
      { op: 'Z', pts: [] },
    ],
  })
  // one a:path per piece (the engine writes one)
  added.anchor.originalXml = added.anchor.originalXml
    .replace(/<a:custGeom>[\s\S]*?<\/a:custGeom>/, () => freeformXml(f, layer))
    .replace('</p:spPr>', '<a:ln><a:noFill/></a:ln></p:spPr>')
  rotate(added, rotation)
  return added
}

/** a line's dash and compound type (a double or triple rule) through the engine's stroke */
function lineStroke(added: ReturnType<typeof addElement>, el: LineElement): void {
  const size = (px: number) => (px < 2.5 ? 'sm' : px > 4 ? 'lg' : 'med')
  const ends = (
    [
      ['headEnd', el.startCap, el.startCapSize],
      ['tailEnd', el.endCap, el.endCapSize],
    ] as const
  )
    .map(([tag, kind, dimensions]) =>
      ENDS[kind]
        ? `<a:${tag} type="${ENDS[kind]}" w="${dimensions ? size(dimensions.width) : 'med'}" len="${dimensions ? size(dimensions.length) : 'med'}"/>`
        : '',
    )
    .join('')
  if (ends) added.anchor.originalXml = added.anchor.originalXml.replace('</a:ln>', `${ends}</a:ln>`)
  const dash = el.strokeDash?.preset ?? DASH[el.strokeStyle]
  if (!dash && !el.strokeCompound) return
  added.stroke = {
    ...added.stroke!,
    ...(dash ? { dash } : {}),
    ...(el.strokeCompound ? { compound: el.strokeCompound } : {}),
  }
  added.dirtyStroke = true
}

/**
 * A connector as PowerPoint's `p:cxnSp`: its box and flips, `bentConnector3` or
 * `curvedConnector3`. A vertical one is PowerPoint's connector turned 90°, its box the
 * page box turned back about the center.
 */
function connector(slide: Slide, el: LineElement, color: string): void {
  const c = el.connector!
  const vertical = !!c.vertical && c.kind !== 'straight'
  const { start, end } = connectorEnds(el)
  const cx = el.x + el.width / 2
  const cy = el.y + el.height / 2
  const w = vertical ? el.height : el.width
  const h = vertical ? el.width : el.height
  const flipH = vertical ? start.y > end.y : !!c.flipH
  const flipV = vertical ? start.x < end.x : !!c.flipV
  const added = addElement(slide, {
    kind: c.kind === 'elbow' ? 'lineBent' : c.kind === 'curved' ? 'lineCurved' : 'line',
    offset: { x: emu(cx - w / 2), y: emu(cy - h / 2), cx: Math.max(1, emu(w)), cy: emu(h) },
    stroke: { color, widthEmu: emu(el.strokeWidth) },
    ...(flipH ? { flipH: true } : {}),
    ...(flipV ? { flipV: true } : {}),
  })
  lineStroke(added, el)
  if (vertical) rotate(added, 90)
}

/** A group's children in page coordinates: its offset and rotation folded in. */
function flatten(group: Extract<CanvasElement, { type: 'group' }>): CanvasElement[] {
  const cx = group.x + group.width / 2
  const cy = group.y + group.height / 2
  const angle = (group.rotation * Math.PI) / 180
  return group.children.flatMap((child) => {
    const ox = group.x + child.x + child.width / 2 - cx
    const oy = group.y + child.y + child.height / 2 - cy
    const px = cx + ox * Math.cos(angle) - oy * Math.sin(angle)
    const py = cy + ox * Math.sin(angle) + oy * Math.cos(angle)
    const placed = {
      ...child,
      x: px - child.width / 2,
      y: py - child.height / 2,
      rotation: child.rotation + group.rotation,
      opacity: child.opacity * group.opacity,
      // the group's link applies to each of its children, and its effects after their own
      // (an exit leaves every child, one with an entrance of its own too)
      ...(child.link || !group.link ? {} : { link: group.link }),
    } as CanvasElement
    setEffects(placed, [...effectsOf(child), ...effectsOf(group)])
    return placed.type === 'group' ? flatten(placed) : [placed]
  })
}

/** a zoom's picture is named as PowerPoint names its zooms, which is how it comes back */
const zoomName = (el: CanvasElement, n: number) =>
  el.type === 'image' && el.zoom
    ? `${el.zoom.kind === 'section' ? 'Section' : 'Slide'} Zoom ${n + 1}`
    : el.type === 'image' && el.equation !== undefined
      ? `Equation ${n + 1}`
      : undefined

/** an effect as PowerPoint's preset (the effect registry's mapping), or null when it has none */
const animationPreset = (effect: string) => {
  const pptx = effectOf(effect).pptx
  return pptx
    ? {
        effect: pptx.effect as SlideAnimation['effect'],
        ...(pptx.direction ? { direction: pptx.direction } : {}),
        ...(pptx.lossy ? { lossy: true } : {}),
      }
    : null
}

const MEDIA_COMMANDS = new Set(['play', 'pause', 'stop'])

/** an animated element as the timing writer takes it (a clip says what it is) */
type Animated = {
  spid: number
  animation: ElementAnimation
  media?: 'video' | 'audio'
  /** a By Paragraph build: the paragraphs it plays, in order */
  paragraphs?: number[]
  /** a chart: its type and number of categories (chart builds, docs/spec/motion.md, 9.7) */
  chart?: { type: string; categories: number }
  /** its box on the slide (a block slams from its nearest edge) */
  box?: { x: number; y: number; width: number; height: number }
}
export const animatedOf = (spid: number, el: CanvasElement): Animated[] =>
  effectsOf(el).map((animation) => {
    const paragraphs = paragraphBuild(el, animation)
    return {
      spid,
      animation,
      box: { x: el.x, y: el.y, width: el.width, height: el.height },
      ...(el.type === 'media' ? { media: el.kind } : {}),
      ...(paragraphs.length ? { paragraphs } : {}),
      ...(el.type === 'chart'
        ? { chart: { type: el.chart.type, categories: el.chart.categories.length } }
        : {}),
    }
  })

/**
 * Chart grow as PowerPoint's chart build by category (docs/spec/motion.md, 9.7): the
 * background (axes, gridlines, legend), then each category 60 ms after the one before;
 * columns wipe up, bars and lines from the left, pie wedges fade in.
 */
function chartBuild(
  first: SlideAnimation,
  chart: { type: string; categories: number },
  stagger = 60,
): SlideAnimation[] {
  const pie = chart.type === 'pie' || chart.type === 'doughnut'
  const look: Pick<SlideAnimation, 'effect' | 'direction'> = pie
    ? { effect: 'fade' }
    : {
        effect: 'wipe',
        direction: chart.type === 'column' || chart.type === 'area' ? 'bottom' : 'left',
      }
  const n = chart.categories
  const duration = Math.max(Math.round(first.durationMs / 2), first.durationMs - stagger * (n - 1))
  const { direction: _side, ...base } = first
  return [
    { ...base, ...look, durationMs: duration, chart: { step: 'gridLegend' } },
    ...Array.from({ length: n }, (_, i): SlideAnimation => ({
      ...base,
      ...look,
      trigger: 'withPrev',
      delayMs: i ? stagger : 0,
      durationMs: duration,
      chart: { step: 'category', index: i },
    })),
  ]
}

/**
 * The page camera as PowerPoint motion paths (docs/spec/motion.md, 5.4): each element off
 * the page plane travels its layer's path, starting with the slide, when the slide has
 * three depth layers or fewer. An element touching the slide's edge stays (PowerPoint
 * cannot keep its edge out of view); what is left out is in the notice.
 */
export function cameraAnimated(
  page: Page,
  ctx: { width: number; height: number; seed: string },
  targets: { spid: number; top: string }[],
  note: (effect: string) => void,
): Animated[] {
  const move = page.camera?.move
  // the slide's own camera only (a parallax push is its transition); push in and pull out
  // are left out (docs/spec/motion.md, 5.4)
  const camera = (buildTimeline(page, ctx).camera ?? []).filter((s) => s.effect === move)
  if (!move || !camera.length) return []
  if (move === 'push-in' || move === 'pull-out') {
    note(move)
    return []
  }
  const box = new Map(page.elements.map((el) => [el.id, el]))
  const edge = (id: string) => {
    const el = box.get(id)
    return (
      !el ||
      el.x <= 1 ||
      el.y <= 1 ||
      el.x + el.width >= ctx.width - 1 ||
      el.y + el.height >= ctx.height - 1
    )
  }
  const moving = camera.filter((s) => !edge(s.id))
  const end = (s: (typeof camera)[number]) => s.kf?.at(-1) ?? { x: 0, y: 0 }
  const layers = new Set(moving.map((s) => `${end(s).x ?? 0} ${end(s).y ?? 0}`))
  if (layers.size > 3) {
    note(move)
    return []
  }
  if (moving.length < camera.length) note(move)
  return moving.flatMap((s) => {
    const { x = 0, y = 0 } = end(s)
    const animation: ElementAnimation = {
      effect: 'path',
      path: `M0 0 L${x} ${y}`,
      duration: s.duration,
      delay: 0,
      trigger: 'auto',
      // with the slide, before its own entrances
      order: Number.MIN_SAFE_INTEGER,
    }
    return targets.filter((t) => t.top === s.id).map((t) => ({ spid: t.spid, animation }))
  })
}

/** a path in page px as PowerPoint's: fractions of the slide (x over its width, y its height) */
function slidePath(path: string, width: number, height: number): string {
  let i = 0
  return path.replace(/-?\d*\.?\d+(?:e-?\d+)?/gi, (n) => {
    const v = Number(n) / (i++ % 2 === 0 ? width : height)
    return String(Math.round(v * 1e5) / 1e5)
  })
}

/**
 * The page's timeline as PowerPoint's main sequence. Artboard delays count from the
 * start of the step before in the same group, as the engine's `withPrev` delays do (it
 * writes PowerPoint's starts from the click, or the slide, itself).
 */
function timing(
  animated: Animated[],
  note: (effect: string) => void,
  size: { width: number; height: number },
): { anims: SlideAnimation[]; sounds: (EffectSound | undefined)[] } {
  // what PowerPoint has: effects with a preset that play with the slide or on a click
  // (loops, hover and scroll steps are left out, and listed in the notice)
  const played = animated.filter(({ animation: a }) => {
    const ok = (a.trigger === 'auto' || a.trigger === 'click') && animationPreset(a.effect) !== null
    if (!ok) note(a.effect)
    return ok
  })
  const sorted = played
    .map((item, index) => ({ ...item, index }))
    .sort(
      (a, b) =>
        (a.animation.trigger === 'click' ? 1 : 0) - (b.animation.trigger === 'click' ? 1 : 0) ||
        a.animation.order - b.animation.order ||
        a.index - b.index,
    )
  const out: SlideAnimation[] = []
  /** the sound of each effect written, by its place in `out` (its first part only) */
  const sounds = new Map<SlideAnimation, EffectSound>()
  /** the later paragraphs of By Paragraph builds, written after their group */
  const pending: SlideAnimation[] = []
  let group: string | null = null
  /** the effect written last: a group's one step comes again for each of its children */
  let last: ElementAnimation | null = null
  for (const { spid, animation, media, paragraphs, chart, box } of sorted) {
    const key = animation.trigger === 'click' ? `click ${animation.order}` : 'auto'
    const first = key !== group
    if (first) out.push(...pending.splice(0))
    group = key
    // a group's step on its next child plays with the one before, not its delay later
    const again = animation === last
    last = animation
    const preset = animationPreset(animation.effect)!
    // effects PowerPoint plays as another one; a group's wipe clips each child on its own
    if (preset.lossy || (again && (preset.effect === 'wipe' || preset.effect === 'wipeOut')))
      note(animation.effect)
    // a wipe or a fly from the side the element names (docs/spec/motion.md, 2.1, 9.7 and 9.9),
    // a wipe out towards it; so are a dragged window's fly and an annotation's wipe (9.8)
    const sided =
      preset.effect === 'wipe' ||
      preset.effect === 'flyIn' ||
      ['window-drag', 'annotate'].includes(animation.effect)
    // a wipe's side is always written: PowerPoint's own default is the bottom, ours the left
    // a block slams from its nearest edge, a grid slide along its axis (2.2, 2.7)
    const own =
      animation.effect === 'block-slam' && box
        ? slamSide({
            box: { ...box, rotation: 0 },
            page: size,
            params: animation.params ?? {},
          } as Parameters<typeof slamSide>[0])
        : animation.effect === 'grid-slide'
          ? animation.params?.axis === 'y'
            ? 'top'
            : 'left'
          : undefined
    const from = sided
      ? (animation.params?.from ?? own ?? (animation.effect === 'wipe' ? 'left' : undefined))
      : preset.effect === 'wipeOut'
        ? (animation.params?.to ?? 'left')
        : undefined
    const direction =
      from === 'left' || from === 'right' || from === 'top' || from === 'bottom'
        ? from
        : preset.direction
    const effect: SlideAnimation = {
      spid,
      effect: preset.effect,
      ...(direction ? { direction } : {}),
      ...(animation.effect === 'path' && animation.path
        ? { motionPath: slidePath(animation.path, size.width, size.height) }
        : {}),
      trigger: !first ? 'withPrev' : key === 'auto' ? 'afterPrev' : 'onClick',
      durationMs: animation.duration,
      delayMs: again ? 0 : animation.delay,
      ...(media && MEDIA_COMMANDS.has(animation.effect) ? { mediaKind: media } : {}),
    }
    if (animation.effect === 'chart-grow' && chart && chart.categories > 0) {
      const build = chartBuild(effect, chart, Number(animation.params?.stagger ?? 60) || 0)
      if (animation.sound !== undefined) sounds.set(build[0]!, animation.sound)
      out.push(...build)
      continue
    }
    const [head, ...rest] = paragraphs ?? []
    const lead = head === undefined ? effect : { ...effect, paragraph: head }
    if (animation.sound !== undefined) sounds.set(lead, animation.sound)
    out.push(lead)
    for (const paragraph of rest)
      pending.push({
        ...effect,
        paragraph,
        trigger: key === 'auto' ? 'afterPrev' : 'onClick',
        delayMs: 0,
      })
  }
  out.push(...pending)
  return { anims: out, sounds: out.map((a) => sounds.get(a)) }
}

/** PowerPoint's three transition speeds, nearest to the duration */
const speed = (ms: number) => (ms <= 600 ? 'fast' : ms <= 875 ? 'med' : 'slow')

/** a list marker's own colour and size (% of the text) */
const markerLook = (el: TextElement) => ({
  ...(el.bulletColor && hexColor(el.bulletColor)
    ? { color: hexColor(el.bulletColor)!.slice(0, 7) }
    : {}),
  ...(el.bulletSize && el.bulletSize !== 100 ? { sizePct: el.bulletSize } : {}),
})

/** An imported paragraph's own marker as PowerPoint's (docs/spec/pptx-mapping.md): its
 * scheme or character, font, colour and size, and its hanging indent. A picture marker is
 * written as a bullet in its colour. */
function ownMarker(m: NonNullable<TextParagraph['marker']>): Partial<Paragraph> {
  const color = m.color && hexColor(m.color) ? { color: hexColor(m.color)!.slice(0, 7) } : {}
  const look = {
    ...(m.fontFamily ? { font: m.fontFamily } : {}),
    ...color,
    ...(m.fontSize ? { sizePt: ptFromPx(m.fontSize) } : {}),
  }
  const bullet: Paragraph['bullet'] = m.numType
    ? {
        type: 'number',
        numType: m.numType,
        ...(m.startAt && m.startAt > 1 ? { startAt: m.startAt } : {}),
        ...look,
      }
    : m.text || m.image
      ? { type: 'char', char: m.text || '•', ...look }
      : { type: 'none' }
  return { marL: emu(m.indent), indent: emu(m.x - m.indent), bullet }
}

/** Every run written in full: the blank master has no text styles to inherit. */
function paragraphs(
  el: TextElement,
  hyperlink: (href: string) => string | undefined = () => undefined,
): Paragraph[] {
  const out: Paragraph[] = []
  for (const [i, p] of textParagraphs(el).entries()) {
    const written = writtenParagraph(el, p, hyperlink)
    // the line after a soft break goes back into its paragraph, after an <a:br/>
    const prev = out[out.length - 1]
    if (p.marker?.soft && prev && i > 0) prev.runs.push({ text: '\n' }, ...written.runs)
    else out.push(written)
  }
  return out
}

function writtenParagraph(
  el: TextElement,
  paragraph: TextParagraph,
  hyperlink: (href: string) => string | undefined,
): Paragraph {
  return {
    align: paragraph.align ?? el.align,
    // a paragraph's own spacing (px) and list level (schema 3)
    ...(paragraph.spaceBefore ? { spaceBefore: ptFromPx(paragraph.spaceBefore) } : {}),
    ...(paragraph.spaceAfter ? { spaceAfter: ptFromPx(paragraph.spaceAfter) } : {}),
    ...(paragraph.level
      ? {
          level: paragraph.level,
          marL: Math.round(paragraph.level * 1.4 * ptFromPx(el.fontSize) * 12700),
        }
      : {}),
    // a right-to-left paragraph (PowerPoint's paragraph direction)
    ...(paragraph.rtl ? { rtl: true } : {}),
    lineHeight: Math.round((el.lineHeight / 1.2) * 100),
    ...(el.listStyle === 'bullet'
      ? { bullet: { type: 'char' as const, char: el.bulletChar ?? '•', ...markerLook(el) } }
      : {}),
    ...(el.listStyle === 'number'
      ? {
          bullet: {
            type: 'number' as const,
            numType: el.numberStyle ?? 'arabicPeriod',
            ...(el.numberStart && el.numberStart > 1 ? { startAt: el.numberStart } : {}),
            ...markerLook(el),
          },
        }
      : {}),
    ...(paragraph.marker ? ownMarker(paragraph.marker) : {}),
    // a run is split where its script fallback changes (docs/spec/fonts.md, Script fallback)
    runs: paragraph.runs.flatMap((run): TextRun[] => {
      const style = resolveStyle(el, run)
      const pt = ptFromPx(style.fontSize)
      const written: TextRun = {
        text: run.text,
        // all caps is a run property in PowerPoint: the letters stay as typed
        ...(style.textTransform === 'uppercase' ? { capExplicit: 'all' } : {}),
        fontSize: pt,
        // PowerPoint has no width: a hosted narrower sibling where one is nearer (editors.md)
        fontFamily: widthFamily(style.fontFamily, style.fontStretch),
        bold: style.fontWeight >= 600,
        italic: style.italic,
        underline: style.underline,
        strike: style.strike,
        ...(hexColor(style.color) ? { color: hexColor(style.color)!.slice(0, 7) } : {}),
        ...(style.letterSpacing ? { letterSpacing: style.letterSpacing * pt } : {}),
        // PowerPoint's own superscript and subscript offsets
        ...(style.baseline === 'super' ? { baseline: 30 } : {}),
        ...(style.baseline === 'sub' ? { baseline: -25 } : {}),
        ...(style.highlight && hexColor(style.highlight)
          ? { highlight: hexColor(style.highlight)!.slice(0, 7) }
          : {}),
        // the box's text outline (WordArt) on every run
        ...(el.strokeWidth && el.strokeColor && hexColor(el.strokeColor)
          ? {
              outline: {
                color: hexColor(el.strokeColor)!.slice(0, 7),
                widthEmu: emu(el.strokeWidth),
              },
            }
          : {}),
        ...(style.href && hyperlink(style.href) ? { hyperlink: hyperlink(style.href) } : {}),
      }
      return fallbackRuns(written.fontFamily!, run.text).map((piece) => ({
        ...written,
        text: piece.text,
        fontFamily: piece.family,
      }))
    }),
  }
}

/** The layout placeholder a text box is written as (`<p:ph type idx>`). */
export interface PlaceholderSlot {
  type: string
  idx: string
  /** the layout placeholder's font and colour (`#RRGGBB`), which runs in them inherit
   * (only on a layout the export wrote itself: masters-export.ts) */
  inherits?: { font?: string; color?: string }
}

function text(
  opened: OpenedPptx,
  index: number,
  el: TextElement,
  pages: string[],
  ph?: PlaceholderSlot,
): void {
  const slide = opened.deck.slides[index]!
  // a slide number or date box is PowerPoint's field, its cached text the number or date
  const shown = withPageNumber(el, index + 1)
  const written = el.field
    ? paragraphs(shown).map((p) => ({
        ...p,
        // one field run: its text is the number or date PowerPoint fills in
        runs: p.runs.slice(0, 1).map((r) => ({
          ...r,
          text: shown.text,
          field: el.field === 'date' ? (el.fieldType ?? 'datetime1') : 'slidenum',
        })),
      }))
    : paragraphs(el, (href) => {
        if (!href.startsWith('page:')) return href
        const at = pages.indexOf(href.slice(5))
        return at >= 0 ? `slide:${at}` : undefined
      })
  // linked runs need their relationships before the box is written
  ensureRunLinkRels(opened, index, written)
  // on a layout the export wrote, a first-level run in its placeholder's font or colour
  // inherits it, so a change to the master's reaches the slide (a link keeps its colour)
  const inherits = ph?.inherits
  if (inherits)
    for (const p of written)
      if (!p.level)
        p.runs = p.runs.map((r) => ({
          ...r,
          ...(r.fontFamily && r.fontFamily === inherits.font ? { fontImplicit: true } : {}),
          ...(r.color && r.color === inherits.color && !r.hyperlink
            ? { colorInherited: true }
            : {}),
        }))
  // a placeholder takes what the box does not say from its layout: say it all (no list,
  // indent or spacing; the top), and an empty one keeps no text for its prompt to show
  const own = ph
    ? written.map((p) => ({
        ...p,
        marL: p.marL ?? 0,
        indent: p.indent ?? 0,
        spaceBefore: p.spaceBefore ?? 0,
        spaceAfter: p.spaceAfter ?? 0,
        bullet: p.bullet ?? { type: 'none' as const },
        ...(el.text ? {} : { runs: [] }),
      }))
    : written
  const added = addElement(slide, {
    kind: 'textbox',
    offset: offset(el),
    paragraphs: own,
    bodyPr: {
      ...(ph ? { anchor: 't' as const } : {}),
      // the box's internal margins (new artboard text has none)
      insetsEmu: {
        l: emu(el.insets?.l ?? 0),
        t: emu(el.insets?.t ?? 0),
        r: emu(el.insets?.r ?? 0),
        b: emu(el.insets?.b ?? 0),
      },
      wrap: el.wrap === false ? 'none' : 'square',
      // a fixed-height box keeps its text top, middle or bottom (schema 3)
      ...(el.autoHeight === false && el.verticalAlign && el.verticalAlign !== 'top'
        ? { anchor: el.verticalAlign === 'middle' ? ('ctr' as const) : ('b' as const) }
        : {}),
    },
  })
  // a fixed-height box stays fixed or shrinks its text; the engine makes new text boxes grow
  const shrink = el.autofit === 'shrink'
  if (el.autoHeight === false || shrink)
    setElementTextBodyProps(slide, added.id, { autofit: shrink ? 'shrink' : 'none' })
  // PowerPoint's cached scale of a shrinking box (its sizes stay nominal)
  const scale = shrink && el.fontScale && el.fontScale < 1 ? el.fontScale : 0
  const reduction = shrink && el.lnSpcReduction ? el.lnSpcReduction : 0
  if (scale || reduction) {
    const live = slide.elements.find((e) => e.id === added.id)
    const attrs =
      (scale ? ` fontScale="${Math.round(scale * 100000)}"` : '') +
      (reduction ? ` lnSpcReduction="${Math.round(reduction * 100000)}"` : '')
    if (live)
      live.anchor.originalXml = live.anchor.originalXml.replace(
        '<a:normAutofit/>',
        `<a:normAutofit${attrs}/>`,
      )
  }
  // text direction and columns
  if (el.vertical)
    setElementTextBodyProps(slide, added.id, {
      vert: el.vertical === 'stacked' ? 'wordArtVert' : el.vertical,
    })
  // WordArt warp: <a:prstTxWarp> is the body's first child (before the autofit)
  if (el.warp) {
    const live = slide.elements.find((e) => e.id === added.id)
    const adj = Object.entries(el.warp.adj ?? {})
      .map(([k, v]) => `<a:gd name="${k}" fmla="val ${Math.round(v)}"/>`)
      .join('')
    const warp = `<a:prstTxWarp prst="${el.warp.preset}">${adj ? `<a:avLst>${adj}</a:avLst>` : '<a:avLst/>'}</a:prstTxWarp>`
    if (live)
      live.anchor.originalXml = live.anchor.originalXml.replace(
        /<a:bodyPr\b([^>]*?)(\/?)>/,
        (_m, attrs: string, empty: string) =>
          empty ? `<a:bodyPr${attrs}>${warp}</a:bodyPr>` : `<a:bodyPr${attrs}>${warp}`,
      )
  }
  if ((el.columns ?? 1) > 1) {
    const live = slide.elements.find((e) => e.id === added.id)
    if (live)
      live.anchor.originalXml = live.anchor.originalXml.replace(
        /<a:bodyPr\b/,
        `<a:bodyPr numCol="${el.columns}" spcCol="${emu(el.columnGap ?? 0)}"`,
      )
  }
  rotate(added, el.rotation)
  // a no-fill box's shadow falls on its glyphs
  if (el.shadow) addEffects(slide, added.id, { shadow: el.shadow })
  if (ph) {
    const live = slide.elements.find((e) => e.id === added.id)
    const attrs =
      (ph.type ? ` type="${escapeXmlAttr(ph.type)}"` : '') +
      (ph.idx ? ` idx="${escapeXmlAttr(ph.idx)}"` : '')
    if (live)
      live.anchor.originalXml = live.anchor.originalXml.replace(
        '<p:cNvSpPr txBox="1"/><p:nvPr/>',
        `<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${attrs}/></p:nvPr>`,
      )
  }
}

async function picture(
  opened: OpenedPptx,
  slide: Slide,
  el: ImageElement,
  load: LoadImage,
  name?: string,
) {
  const image = await load(el.src).catch(() => null)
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
  // its outline: a circle, rounded corners or a mask (addPicture writes a rectangle)
  const geometry = pictureGeometryXml(el, box.cx, box.cy)
  if (geometry)
    added.anchor.originalXml = added.anchor.originalXml.replace(
      /<a:prstGeom\b[^>]*\/>|<a:prstGeom\b[\s\S]*?<\/a:prstGeom>/,
      geometry,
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
  // the artboard's cover-fit crop as the fraction cut from each edge
  const { imgW, imgH, left, top } = cropGeometry(el)
  const crop = {
    l: -left / imgW,
    t: -top / imgH,
    r: 1 - (el.width - left) / imgW,
    b: 1 - (el.height - top) / imgH,
  }
  if (Object.values(crop).some((v) => v > 1e-4)) editPictureSrcRect(slide, added.id, crop)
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

export function linkTarget(doc: ArtboardDocument, link: ElementLink | undefined) {
  if (!link) return null
  if ('url' in link) return { kind: 'url' as const, url: link.url }
  const slideIndex = doc.pages.findIndex((p) => p.id === link.page)
  return slideIndex >= 0 ? { kind: 'slide' as const, slideIndex } : null
}

/** What each written element became: its pptx shape id (ids change on a reparse) and the
 * top-level artboard element it came from (a group writes one shape per child). */
export type Written = Array<{ spid: number; el: CanvasElement; top: string }>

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
): Promise<Written> {
  const written: Written = []
  for (const top of elements) {
    for (const each of top.type === 'group' ? flatten(top) : [top]) {
      // PowerPoint has no web content: an embed is a box naming it, linked to its address
      // (docs/spec/editors.md, Embeds)
      const el = each.type === 'embed' ? embedAsTextBox(each) : each
      const ph = placeholders?.get(el.id)
      // hidden elements and empty placeholders have nothing to show (a layout's
      // placeholder shows its prompt)
      if (el.hidden) continue
      if (el.type === 'text' && el.placeholder && !el.text && !ph) continue
      const slide = opened.deck.slides[index]!
      const zoomed = zoomName(el, written.length)
      const name = el.name ?? zoomed ?? el.id
      const count = slide.elements.length
      // a highlighter or a drawn underline as the runs' own (docs/spec/motion.md, 9.7)
      if (el.type === 'text') text(opened, index, marksAsRuns(el), pages, ph)
      else if (el.type === 'shape') {
        if (!(await shape(opened, slide, el, load)))
          notice.push({ page: index, kind: 'image-source', element: name })
        // a drawn outline: its freeform over the shape, the two grouped
        const outline = drawnOutlineFreeform(el)
        if (outline) {
          const body = slide.elements.at(-1)!
          const drawn = freeform(
            slide,
            outline,
            el.stroke ?? '#000000',
            el.opacity,
            el.rotation,
            el,
          )
          groupElements(opened, index, [body.id, ...drawn.map((d) => d.id)])
        }
      } else if (el.type === 'line') line(opened, index, slide, el)
      else if (el.type === 'media') {
        const bytes = await urlBytes(el.src)
        const ext = mediaExtension(el.mimeType)
        const loaded = el.poster ? await load(el.poster).catch(() => null) : null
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
            name,
          })
        if (!added) notice.push({ page: index, kind: 'media', element: name })
      } else if (el.type === 'model3d') {
        // PowerPoint 365's 3D model with the poster as its picture (scene3d-embed.md)
        // the writer loads only for a deck with a 3D model (scene3d-embed.md, Budgets)
        const { writeModel3dElement } = await import('./model3d-element')
        const done = await writeModel3dElement(opened, index, el, load)
        if (!done.written) notice.push({ page: index, kind: 'model3d', element: name })
        else if (!done.poster) notice.push({ page: index, kind: 'image-source', element: name })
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
              (text) =>
                paragraphs(text, (href) => {
                  if (!href.startsWith('page:')) return href
                  const at = pages.indexOf(href.slice(5))
                  return at >= 0 ? `slide:${at}` : undefined
                }),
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
      const spid = added ? elementSpid(added) : null
      if (spid != null) {
        written.push({ spid, el, top: top.id })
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
  }
  glue(opened.deck.slides[index]!, written)
  return written
}

/** Connector glue written as PowerPoint's stCxn/endCxn, to elements written alongside. */
function glue(slide: Slide, written: Written): void {
  const spids = new Map(written.map((w) => [w.el.id, w.spid]))
  const ref = (end?: { id: string; site: number }) => {
    const spid = end ? spids.get(end.id) : undefined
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
  doc: ArtboardDocument,
  written: Written,
): void {
  for (const { spid, el } of written) {
    const target = linkTarget(doc, el.link)
    const live = opened.deck.slides[index]!.elements.find((e) => elementSpid(e) === spid)
    if (target && live) setElementLink(opened, index, live.id, target)
  }
}

/** The slide's main sequence from these animated shapes (an empty list clears it). */
export function writeTiming(
  opened: OpenedPptx,
  index: number,
  animated: Animated[],
  notice: ExportNotice[],
): void {
  const slide = opened.deck.slides[index]!
  const targets = new Set<number>()
  const collect = (elements: SlideElement[]) => {
    for (const element of elements) {
      const spid = elementSpid(element)
      if (spid != null) targets.add(spid)
      if (element.type === 'group') collect(element.children)
    }
  }
  collect(slide.elements)
  const media = readMediaTiming(slide.bodySuffix, { preserveXml: true }).filter((m) =>
    targets.has(m.spid),
  )
  const { anims, sounds } = timing(
    animated,
    (effect) => notice.push({ page: index, kind: 'animation-effect', element: effect }),
    {
      width: opened.deck.size.cx / EMU_PER_PX,
      height: opened.deck.size.cy / EMU_PER_PX,
    },
  )
  setSlideAnimations(slide, anims)
  // The engine can rebuild unfamiliar timing roots; clip loops still belong to
  // their surviving shapes even when that rebuild replaces the original tree.
  slide.bodySuffix = patchMediaTimingXml(slide.bodySuffix, media)
  // the effects' sounds, in the engine's effect order (docs/spec/sound-effects.md)
  writeEffectSounds(opened, slide, sounds)
}

/** PowerPoint's move for each side a page comes from */
const AWAY: Record<string, string> = { left: 'r', right: 'l', top: 'd', bottom: 'u' }
/** each sided transition's own side when `from` is not set (its played keyframes') */
const OWN_SIDE: Record<string, string> = {
  wipe: 'left',
  push: 'right',
  cover: 'right',
  uncover: 'right',
}

/** a plain transition's effect options as PowerPoint's attributes, or null */
function transitionOptions(t: NonNullable<Page['transition']>): string | null {
  if (t.effect === 'fade') return t.params?.through === 'black' ? ' thruBlk="1"' : null
  const own = OWN_SIDE[t.effect]
  if (!own) return null
  const from = String(t.params?.from ?? own)
  return ` dir="${AWAY[from] ?? AWAY[own]}"`
}

/**
 * The page transition with its speed, or none. A transition the engine does not write
 * (the kitsch family's, docs/spec/motion.md, 9.8; batch 1's and batch 2's, 9.7 and 9.10)
 * becomes its nearest one, `note`d when PowerPoint plays another; a batch-2 transition
 * PowerPoint 2010 or 2013 has is written as its own, with the nearest as the fallback.
 */
export function writeTransition(
  opened: OpenedPptx,
  index: number,
  transition: Page['transition'],
  note: (effect: string) => void = () => undefined,
  sound?: EffectSound,
): void {
  const live = opened.deck.slides[index]!
  const effect = transition?.effect
  const nearest = effect ? TRANSITIONS[effect]?.pptx : undefined
  const native = effect ? NATIVE_TRANSITIONS[effect] : undefined
  if (effect && nearest?.lossy) note(effect)
  type Kind = Parameters<typeof setSlideTransition>[1]
  setSlideTransition(
    live,
    effect === 'uncover'
      ? 'pull'
      : nearest?.lossy || native
        ? (nearest!.effect as Kind)
        : ((effect ?? 'none') as Kind),
  )
  // the effect options PowerPoint has: a side (its dir is the way the move goes, away from
  // the side the new page comes from) and a fade through black
  const options = effect && !nearest?.lossy && !native ? transitionOptions(transition!) : null
  if (options)
    live.bodySuffix = live.bodySuffix.replace(
      /(<p:transition\b[^>]*>)<p:(fade|wipe|push|cover|pull)\b[^>]*\/>/,
      (_m, open: string, kind: string) => `${open}<p:${kind}${options}/>`,
    )
  // p14:dur is an unsigned int of ms
  const ms = transition ? Math.max(0, Math.round(transition.duration)) : 0
  if (native && transition) {
    const spd = speed(transition.duration)
    live.bodySuffix = live.bodySuffix.replace(
      /<p:transition\b([^>]*)>([\s\S]*?)<\/p:transition>/,
      (_m, attrs: string, inner: string) =>
        '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
        `<mc:Choice xmlns:${native.ns}="${native.ns === 'p14' ? P14 : P15}" Requires="${native.ns}">` +
        `<p:transition${attrs} xmlns:p14="${P14}" spd="${spd}" p14:dur="${ms}">${native.xml}</p:transition>` +
        `</mc:Choice><mc:Fallback><p:transition${attrs} spd="${spd}">${inner}</p:transition></mc:Fallback>` +
        '</mc:AlternateContent>',
    )
  }
  if (effect === 'morph' && transition)
    // PowerPoint's p159 namespace (2015/09), and the morph's own duration
    live.bodySuffix = live.bodySuffix
      .replace(
        'xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/main"',
        'xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main"',
      )
      .replace(/(<p:transition\b[^>]*\bp14:dur=")\d+"/, `$1${ms}"`)
  if (transition)
    live.bodySuffix = live.bodySuffix.replace(
      /<p:transition\b(?![^>]*\bspd=)/,
      `<p:transition spd="${speed(transition.duration)}"`,
    )
  // the page's sound, also without a transition (docs/spec/sound-effects.md)
  writeTransitionSound(opened, live, sound)
}

/**
 * A page whose automatic steps start at absolute times (`at`, docs/spec/video.md, 1) as a
 * copy whose steps are a chain, which PowerPoint plays; any other page as it is
 */
function chained(page: Page): Page {
  const timed = (els: readonly CanvasElement[]): boolean =>
    els.some(
      (el) =>
        effectsOf(el).some((a) => a.at !== undefined) ||
        (el.type === 'group' && timed(el.children)),
    )
  if (!timed(page.elements)) return page
  const copy = JSON.parse(JSON.stringify(page)) as Page
  toChain(copy, { times: false })
  return copy
}

export async function exportPptx(
  doc: ArtboardDocument,
  options: { loadImage?: LoadImage } = {},
): Promise<{ bytes: Uint8Array; notice: ExportNotice[]; source: PptxSource }> {
  const load = options.loadImage ?? loadDataUrl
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
    deck.pages.slice(1).forEach((page, k) => insertSlideWithLayout(opened, k, path(page)))
    // the empty placeholders a new slide brings: the page has its own
    for (const slide of opened.deck.slides)
      for (const el of [...slide.elements]) deleteElement(opened, slide, el.id)
  } else {
    // the blank deck is 16:9; size it before adding anything
    setSlideSize(opened, emu(doc.width), emu(doc.height))
    for (let i = 1; i < doc.pages.length; i++) insertBlankSlide(opened, i - 1)
  }

  for (const [index, raw] of (deck ?? doc).pages.entries()) {
    const page = chained(raw)
    background(opened, opened.deck.slides[index]!, page.background)
    if (page.backgroundImage)
      await backgroundImage(opened, opened.deck.slides[index]!, page.backgroundImage, load)
    // on its layout: the shapes the layout draws are left to it (else the slide writes its
    // copies and hides the layout's), its placeholders are the layout's
    const part = parts?.layouts.get(page.layout ?? '')
    const copies = page.elements.filter((el) => el.master)
    const fits = !!part && drawnKey(copies) === part.drawn
    if (parts && !fits) setSlideBgGraphicsHidden(opened, opened.deck.slides[index]!, true)
    const written = await writeElements(
      opened,
      index,
      parts && fits ? page.elements.filter((el) => !el.master) : page.elements,
      load,
      notice,
      doc.pages.map((p) => p.id),
      part && slotsFor(page.elements, part),
    )
    writeLinks(opened, index, doc, written)
    const animated = [
      ...cameraAnimated(page, pageContext(doc, page), written, (effect) =>
        notice.push({ page: index, kind: 'animation-effect', element: effect }),
      ),
      ...written.flatMap(({ spid, el }) => animatedOf(spid, el)),
    ]
    if (animated.length) writeTiming(opened, index, animated, notice)
    if (page.transition || page.transitionSound)
      writeTransition(
        opened,
        index,
        page.transition,
        (effect) => notice.push({ page: index, kind: 'animation-effect', element: effect }),
        page.transitionSound,
      )
    if (page.advanceAfter !== undefined)
      setSlideAdvanceTime(opened.deck.slides[index]!, page.advanceAfter)
    if (page.hidden) setSlideHidden(opened.deck.slides[index]!, true)
    if (page.notes) setSlideNotes(opened, index, page.notes)
    // where each element went, so the result can be the base of a save onto it
    const entry: PptxSource['pages'][string] = {
      slide: opened.deck.slides[index]!.path,
      elements: {},
    }
    for (const w of written) ((entry.elements[w.top] ??= []) as number[]).push(w.spid)
    if (page.comments) {
      const refs = writeComments(opened, index, page.comments)
      if (Object.keys(refs).length) entry.comments = refs
    }
    source.pages[page.id] = entry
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
  return { bytes: await savePptx(opened), notice, source }
}

/** the deck's sections as PowerPoint's (p14:sectionLst) */
export function writeSections(opened: OpenedPptx, doc: ArtboardDocument): void {
  setSections(
    opened,
    sectionRanges(doc).map((r) => ({ id: '', name: r.section.name, slideIndices: r.pages })),
  )
}
