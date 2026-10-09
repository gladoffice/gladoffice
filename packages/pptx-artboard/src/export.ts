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
  type TextElement,
} from '@gladoffice/artboard/model'
import {
  addElement,
  addPicture,
  createBlankPptx,
  editPictureSrcRect,
  insertBlankSlide,
  openPptx,
  savePptx,
  setElementTextBodyProps,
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

function background(opened: OpenedPptx, slide: Slide, fill: Fill): void {
  if (typeof fill === 'string') {
    const color = hexColor(fill)
    if (color) setSlideBackground(opened, slide, color)
    return
  }
  const patch: GradientFillPatch = {
    stops: fill.stops.flatMap((s) => {
      const color = hexColor(s.color)
      return color ? [{ pos: s.offset, color }] : []
    }),
    ...(fill.type === 'radial' ? { radial: true } : { angle: ooxmlAngle(fill.angle) }),
  }
  if (patch.stops.length >= 2) setSlideBackground(opened, slide, patch)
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
    for (const el of page.elements) {
      if (el.hidden) continue
      const name = el.name ?? el.id
      if (el.type === 'text') text(slide, el)
      else if (el.type === 'image') {
        if (!(await picture(opened, slide, el, load)))
          notice.push({ page: index, kind: 'image-source', element: name })
      } else notice.push({ page: index, kind: el.type, element: name })
    }
    if (page.notes) setSlideNotes(opened, index, page.notes)
  }
  return { bytes: await savePptx(opened), notice }
}
