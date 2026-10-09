// SPDX-License-Identifier: Apache-2.0
// Artboard document → PPTX through pptx-engine (docs/spec/pptx-mapping.md, Export).
// Step 1: slide size and order, backgrounds, text boxes with their runs, pictures with
// their crop and rotation, speaker notes. Anything else is named in the notice.
import {
  cropGeometry,
  resolveStyle,
  textParagraphs,
  type ArtboardDocument,
  type CanvasElement,
  type Fill,
  type ImageElement,
  type LineCap,
  type LineElement,
  type ShapeElement,
  type TextElement,
  shapeById,
} from '@gladoffice/artboard/model'
import {
  addElement,
  addPicture,
  createBlankPptx,
  editPictureSrcRect,
  insertBlankSlide,
  openPptx,
  savePptx,
  setElementFill,
  setElementTextBodyProps,
  setShapeCustomGeometry,
  setSlideBackground,
  setSlideNotes,
  setSlideSize,
  type GradientFillPatch,
  type OpenedPptx,
  type Paragraph,
  type Slide,
  type SlideElement,
  type TextRun,
} from '@gladoffice/pptx-engine'
import { pathToCustGeom } from './svg-path'
import { emu, hexColor, ooxmlAngle, ptFromPx } from './units'

/** Image bytes for a `src`; null leaves the picture out (and names it in the notice). */
export type LoadImage = (src: string) => Promise<{ bytes: Uint8Array; ext: string } | null>

export interface ExportNotice {
  page: number
  kind: CanvasElement['type'] | 'image-source'
  /** the element's name or id */
  element: string
}

const EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tiff'])

/** `data:` URLs decode here; the host supplies everything else (no network by default). */
export const loadDataUrl: LoadImage = async (src) => {
  const m = /^data:image\/([a-z+]+);base64,([A-Za-z0-9+/=]+)$/i.exec(src)
  const ext = m?.[1]!.toLowerCase().replace('jpeg', 'jpg')
  if (!m || !ext || !EXTENSIONS.has(ext)) return null
  return { bytes: Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0)), ext }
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

function background(opened: OpenedPptx, slide: Slide, fill: Fill): void {
  if (typeof fill === 'string') {
    const color = hexColor(fill)
    if (color) setSlideBackground(opened, slide, color)
    return
  }
  const patch = gradient(fill)
  if (patch) setSlideBackground(opened, slide, patch)
}

const DASH = { solid: undefined, dashed: 'dash', dotted: 'sysDot' } as const

/** Only shapes that look the same at any aspect map to presets; the rest are freeforms. */
const PRESETS: Record<
  string,
  {
    kind: 'rect' | 'ellipse' | 'triangle' | 'rtTriangle' | 'diamond' | 'roundRect'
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

function shape(opened: OpenedPptx, slide: Slide, el: ShapeElement): void {
  const preset = PRESETS[el.shapeId]
  const solid = typeof el.fill === 'string' ? withOpacity(el.fill, el.opacity) : null
  const stroke = el.stroke && el.strokeWidth > 0 ? hexColor(el.stroke) : null
  const box = offset(el)
  const added = addElement(slide, {
    kind: preset?.kind ?? 'rect',
    offset: box,
    ...(preset?.adjustments ? { adjustments: preset.adjustments } : {}),
    ...(solid ? { fillColor: solid } : {}),
    ...(stroke ? { stroke: { color: stroke.slice(0, 7), widthEmu: emu(el.strokeWidth) } } : {}),
    ...(el.flipH ? { flipH: true } : {}),
    ...(el.flipV ? { flipV: true } : {}),
  })
  // freeforms first: replacing the geometry resets pending patches
  if (!preset) {
    const def = shapeById(el.shapeId)
    setShapeCustomGeometry(
      slide,
      added.id,
      pathToCustGeom(def.pathFor?.(el.width, el.height) ?? def.path, box.cx, box.cy),
    )
  }
  if (stroke && el.strokeStyle && DASH[el.strokeStyle]) {
    added.stroke = {
      fill: { type: 'solid', color: stroke.slice(0, 7) },
      width: emu(el.strokeWidth),
      dash: DASH[el.strokeStyle],
    }
    added.dirtyStroke = true
  }
  rotate(added, el.rotation)
  if (typeof el.fill !== 'string') {
    const patch = gradient(el.fill)
    if (patch) setElementFill(opened, slide, added.id, patch)
  }
}

/** Arrowheads PowerPoint can draw; square and bar caps have no equivalent. */
const ENDS: Partial<Record<LineCap, 'arrow' | 'triangle' | 'oval'>> = {
  arrow: 'arrow',
  triangle: 'triangle',
  circle: 'oval',
}

function line(slide: Slide, el: LineElement): void {
  const head = ENDS[el.startCap]
  const tail = ENDS[el.endCap]
  const color = hexColor(el.stroke)?.slice(0, 7) ?? '#000000'
  const added = addElement(slide, {
    kind: head && tail ? 'lineArrowDouble' : head || tail ? 'lineArrow' : 'line',
    // the segment runs through the middle of the element's box
    offset: { x: emu(el.x), y: emu(el.y + el.height / 2), cx: Math.max(1, emu(el.width)), cy: 0 },
    stroke: { color, widthEmu: emu(el.strokeWidth) },
    // an arrow only at the start points the other way
    ...(head && !tail ? { flipH: true } : {}),
  })
  // the engine writes triangles; name the actual ends in the new fragment
  let xml = added.anchor.originalXml
  if (head && tail) xml = xml.replace('<a:headEnd type="triangle"', `<a:headEnd type="${head}"`)
  if (tail || head)
    xml = xml.replace('<a:tailEnd type="triangle"', `<a:tailEnd type="${tail ?? head}"`)
  added.anchor.originalXml = xml
  if (DASH[el.strokeStyle]) {
    added.stroke = { ...added.stroke!, dash: DASH[el.strokeStyle] }
    added.dirtyStroke = true
  }
  rotate(added, el.rotation)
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
    } as CanvasElement
    return placed.type === 'group' ? flatten(placed) : [placed]
  })
}

/** Every run written in full: the blank master has no text styles to inherit. */
function paragraphs(el: TextElement): Paragraph[] {
  return textParagraphs(el).map((paragraph) => ({
    align: el.align,
    lineHeight: Math.round((el.lineHeight / 1.2) * 100),
    ...(el.listStyle === 'bullet' ? { bullet: { type: 'char' as const, char: '•' } } : {}),
    ...(el.listStyle === 'number' ? { bullet: { type: 'number' as const } } : {}),
    runs: paragraph.runs.map((run): TextRun => {
      const style = resolveStyle(el, run)
      const pt = ptFromPx(style.fontSize)
      return {
        text: el.textTransform === 'uppercase' ? run.text.toUpperCase() : run.text,
        fontSize: pt,
        fontFamily: style.fontFamily,
        bold: style.fontWeight >= 600,
        italic: style.italic,
        underline: style.underline,
        strike: style.strike,
        ...(hexColor(style.color) ? { color: hexColor(style.color)!.slice(0, 7) } : {}),
        ...(style.letterSpacing ? { letterSpacing: style.letterSpacing * pt } : {}),
      }
    }),
  }))
}

function text(slide: Slide, el: TextElement): void {
  const added = addElement(slide, {
    kind: 'textbox',
    offset: offset(el),
    paragraphs: paragraphs(el),
    bodyPr: { insetsEmu: { l: 0, t: 0, r: 0, b: 0 }, wrap: 'square' },
  })
  // a fixed-height box stays fixed; the engine makes new text boxes grow
  if (el.autoHeight === false) setElementTextBodyProps(slide, added.id, { autofit: 'none' })
  rotate(added, el.rotation)
}

async function picture(opened: OpenedPptx, slide: Slide, el: ImageElement, load: LoadImage) {
  const image = await load(el.src).catch(() => null)
  if (!image || !EXTENSIONS.has(image.ext)) return false
  const added = addPicture(opened, slide, {
    bytes: image.bytes,
    ext: image.ext,
    offset: offset(el),
  })
  if (!added) return false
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
  return true
}

export async function exportPptx(
  doc: ArtboardDocument,
  options: { loadImage?: LoadImage } = {},
): Promise<{ bytes: Uint8Array; notice: ExportNotice[] }> {
  const load = options.loadImage ?? loadDataUrl
  const notice: ExportNotice[] = []
  const opened = await openPptx(await createBlankPptx())
  // the blank deck is 16:9; size it before adding anything
  setSlideSize(opened, emu(doc.width), emu(doc.height))
  for (let i = 1; i < doc.pages.length; i++) insertBlankSlide(opened, i - 1)

  for (const [index, page] of doc.pages.entries()) {
    const slide = opened.deck.slides[index]!
    background(opened, slide, page.background)
    const elements = page.elements.flatMap((el) => (el.type === 'group' ? flatten(el) : [el]))
    for (const el of elements) {
      // hidden elements, and picture frames still waiting for a picture, have nothing to show
      if (el.hidden || (el.type === 'image' && !el.src)) continue
      const name = el.name ?? el.id
      if (el.type === 'text') text(slide, el)
      else if (el.type === 'shape') shape(opened, slide, el)
      else if (el.type === 'line') line(slide, el)
      else if (el.type === 'image') {
        if (!(await picture(opened, slide, el, load)))
          notice.push({ page: index, kind: 'image-source', element: name })
      } else notice.push({ page: index, kind: el.type, element: name })
    }
    if (page.notes) setSlideNotes(opened, index, page.notes)
  }
  return { bytes: await savePptx(opened), notice }
}
