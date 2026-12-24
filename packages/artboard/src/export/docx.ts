// SPDX-License-Identifier: Apache-2.0
/**
 * Design → Word (docs/spec/design-docx-export.md). Each page renders offscreen with the
 * editor's own renderer; its text, solid panels, rules and pictures are read into
 * pdf2docx's extraction format and go through the same analysis and rebuild as a PDF,
 * without the PDF: characters keep their family, size and place, panels stay shapes.
 */
import type {
  ExtractedImage,
  ExtractedPage,
  PageRender,
  PageResult,
  PdfChar,
  RawPath,
} from '@gladoffice/pdf2docx/convert-pages'
import type { Options } from 'modern-screenshot'
import type {
  ArtboardDocument,
  CanvasElement,
  Effects,
  ImageElement,
  Page,
  TextElement,
} from '../types'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { pageHeight } from '../utils/pages'
import { isGradient } from '../utils/fills'
import { shownPages } from './print'
import { withRenderedPage } from './rasterize'
import { pictureFonts } from '@gladoffice/fonts/picture'
import {
  boxToPt,
  buildChar,
  firstFamily,
  flatHex,
  isPlainRect,
  isRuleBox,
  isUprightText,
  newlineChar,
  plainLineAxis,
  PX_TO_PT,
  rectPath,
  ruleKeepsWithText,
  segmentPath,
  solidFill,
  type CharStyle,
  type MeasuredGrapheme,
  type PxBox,
} from './docx-page'

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

type Capture = (node: Node, options?: Options) => Promise<HTMLCanvasElement>
type PixelPicture = typeof import('./pixel-scale').docxPixelPicture

export interface DocxExportOptions {
  /** page indexes to include, default all */
  pageIndexes?: number[]
  /** picture scale (device px per page px), default 2 */
  scale?: number
  onProgress?: (done: number, total: number) => void
  /** what the conversion noticed: pages shipped as pictures, dropped repeats */
  onReport?: (report: { warnings: string[]; pageResults: PageResult[] }) => void
}

/** Export document pages as a Word file. */
export async function exportDocx(
  doc: ArtboardDocument,
  opts: DocxExportOptions = {},
): Promise<Blob> {
  // loaded only when someone exports
  const [{ convertExtractedPagesToDocx }, { pages, renders }] = await Promise.all([
    import('@gladoffice/pdf2docx/convert-pages'),
    readDocxPages(doc, opts),
  ])
  // the engine reads optional debug switches from process.env, which a browser lacks:
  // a stand-in for the conversion only (as the PDF editor's worker does)
  const scope = globalThis as { process?: { env: Record<string, string | undefined> } }
  const shim = scope.process === undefined
  if (shim) scope.process = { env: {} }
  let out
  try {
    out = await convertExtractedPagesToDocx(pages, {
      renderScale: opts.scale ?? 2,
      // a page the analysis cannot trust ships as its picture
      renderPage: (i) => renders[i] ?? null,
      // every path is mapped paint: what Word cannot draw arrived as a picture already
      graphicsGuard: false,
      // a photo bleeding off the page must not pull the text column to the paper's edge
      behindFloatMargins: false,
      // Word's page colour pushes the body below a small top margin and does not print
      pageColorAsPicture: true,
    })
  } finally {
    if (shim) delete scope.process
  }
  opts.onReport?.({ warnings: out.warnings, pageResults: out.pageResults })
  return new Blob([out.docx as BlobPart], { type: DOCX_MIME })
}

/**
 * The document's pages read as pdf2docx's extracted pages (characters, paths, pictures),
 * with each page's whole picture for a page the analysis would rather ship as one.
 */
export async function readDocxPages(
  original: ArtboardDocument,
  opts: Pick<DocxExportOptions, 'pageIndexes' | 'scale' | 'onProgress'> = {},
): Promise<{ pages: ExtractedPage[]; renders: (PageRender | null)[] }> {
  const [{ domToCanvas }, bake] = await Promise.all([
    import('modern-screenshot'),
    import('./filter-bake'),
  ])
  const scale = opts.scale ?? 2
  const indexes = (opts.pageIndexes ?? shownPages(original)).filter(
    (i) => i >= 0 && i < original.pages.length,
  )
  // Word smooths every picture: pixel art on the exported pages goes pre-scaled by a whole
  // factor (docs/spec/editors/design-styles.md, Pixel-art pictures)
  const doc = await bake.withPixelScaled(original, bake.pixelCodecInBrowser, indexes)
  // the font slices each picture draws, each file fetched once (docs/spec/fonts.md, Exports)
  const pictureFont = pictureFonts()
  const pages: ExtractedPage[] = []
  const renders: (PageRender | null)[] = []
  let done = 0
  for (const i of indexes) {
    const page = doc.pages[i]!
    const [w, h] = [doc.width, pageHeight(doc, page)]
    const read = await withRenderedPage(
      page,
      w,
      h,
      async (node) => {
        const font = await pictureFont(node)
        const capture: Capture = (n, o) => domToCanvas(n, { ...o, font })
        const reader = { capture, pixelPicture: bake.docxPixelPicture }
        return readPage(node, page, pages.length, w, h, scale, reader)
      },
      i + 1,
    )
    pages.push(read.page)
    renders.push(read.render)
    // each page's progress paints before the next page is drawn
    if (opts.onProgress) {
      opts.onProgress(++done, indexes.length)
      await nextPaint()
    }
  }
  return { pages, renders }
}

/** One rendered page as pdf2docx's extracted page, and its whole picture. */
async function readPage(
  node: HTMLElement,
  page: Page,
  index: number,
  width: number,
  height: number,
  scale: number,
  { capture, pixelPicture }: { capture: Capture; pixelPicture: PixelPicture },
): Promise<{ page: ExtractedPage; render: PageRender | null }> {
  const reader = new PageReader(node, height, scale, capture, pageColor(page), pixelPicture)
  const out: ExtractedPage = {
    index,
    widthPt: width * PX_TO_PT,
    heightPt: height * PX_TO_PT,
    rotation: 0,
    chars: reader.chars,
    images: reader.images,
    paths: reader.paths,
    degraded: false,
    scanned: false,
    hasStructTree: false,
    vectorRegions: [],
    badUnicodeRatio: 0,
  }
  const background = solidPageBackground(page)
  if (background) {
    out.paths.push(
      rectPath(
        { x0: 0, y0: 0, x1: out.widthPt, y1: out.heightPt },
        { fill: background, z: reader.z++ },
      ),
    )
  } else {
    // a gradient or a picture: the page's background alone, pinned behind everything
    const bg = await reader.capturePng(null)
    if (bg) out.bgRender = bg
  }
  await reader.visit(page.elements)
  const render = await reader.capturePng(undefined)
  return { page: out, render }
}

/** a group that draws its children as they are: no clip, blend or effect of its own */
const openGroup = (g: CanvasElement) => {
  const fx = g as Partial<Effects & { shadow: unknown }>
  return !g.clipShape && !g.blend && !fx.shadow && !fx.glow && !fx.softEdge && !fx.reflection
}

/** The page colour panels and rules blend their opacity into. */
function pageColor(page: Page): string {
  return typeof page.background === 'string' && !isGradient(page.background)
    ? page.background
    : '#ffffff'
}

/** RRGGBB of a solid page background with no picture over it, else null. */
function solidPageBackground(page: Page): string | null {
  if (page.backgroundImage || isGradient(page.background)) return null
  return flatHex(page.background) ?? 'FFFFFF'
}

const HREF = /^(https?:|mailto:)/i

class PageReader {
  readonly chars: PdfChar[] = []
  readonly images: ExtractedImage[] = []
  readonly paths: RawPath[] = []
  /** paint order of paths and pictures */
  z = 0
  private objects = 0
  /**
   * design paragraphs read so far: each text element, and each paragraph block in it
   * (own alignment, spacing or list row). A line break alone does not part them: a
   * title broken over two lines keeps its measured line pitch as one paragraph.
   */
  private paragraphs = 0
  private readonly origin: DOMRect
  private readonly view: Window
  private readonly fonts = new FontMetrics()

  constructor(
    private readonly page: HTMLElement,
    private readonly heightPx: number,
    private readonly scale: number,
    private readonly capture: Capture,
    private readonly under: string,
    private readonly pixelPicture: PixelPicture,
  ) {
    this.origin = page.getBoundingClientRect()
    this.view = page.ownerDocument.defaultView!
  }

  /**
   * `scope`: the group the elements belong to (ids repeat across copied groups); `open`: no
   * group around them clips, masks, blends or adds effects (a pixel sprite's own bytes would
   * show what it hides)
   */
  async visit(
    elements: CanvasElement[],
    scope: HTMLElement = this.page,
    open = true,
  ): Promise<void> {
    for (const el of elements) {
      if (el.hidden) continue
      const node = this.nodeOf(el.id, scope)
      if (!node) continue
      if (el.type === 'group') {
        // a turned group turns its text too: one picture
        if (el.rotation % 360 === 0) await this.visit(el.children, node, open && openGroup(el))
        else await this.picture(node, true)
        continue
      }
      if (el.type === 'text') {
        if (!isUprightText(el)) {
          await this.picture(node, true)
          continue
        }
        if (el.backgroundColor) this.panel(node, el.backgroundColor)
        this.text(node, el)
        continue
      }
      if (el.type === 'shape' && isPlainRect(el) && this.keepsAsPath(node)) {
        this.shape(node, el)
        continue
      }
      if (el.type === 'line') {
        const axis = plainLineAxis(el)
        if (axis && this.keepsAsPath(node)) {
          this.line(node, el.stroke, el.strokeWidth, axis)
          continue
        }
      }
      if (el.type === 'table') {
        // the cells' text stays text; the grid, fills and borders are a picture under it
        this.text(node, null)
        await this.picture(node, false, true)
        continue
      }
      // a plain pixel-art picture: its pre-scaled bytes at its box
      if (el.type === 'image' && open && this.pixelImage(node, el)) continue
      // pictures, other shapes, icons, charts, media: the rendered element; pixel art as a
      // PNG, whose colours stay exact (JPEG would blur its edges)
      const pixelArt = el.type === 'image' && !!el.pixelated
      await this.picture(node, el.type !== 'image', false, pixelArt)
    }
  }

  /** the text boxes of the page (page px), for placing its rules */
  private textBoxes: PxBox[] | null = null

  /** a panel stays a path; a rule only next to the text it belongs to */
  private keepsAsPath(node: Element): boolean {
    const b = this.box(node)
    if (!isRuleBox(b)) return true
    this.textBoxes ??= [...this.page.querySelectorAll('[data-el-type="text"]')].flatMap((el) => {
      const range = el.ownerDocument.createRange()
      range.selectNodeContents(el)
      const r = range.getBoundingClientRect()
      return r.width > 0 && r.height > 0 ? [this.box({ getBoundingClientRect: () => r })] : []
    })
    return ruleKeepsWithText(b, this.textBoxes)
  }

  /** the rendered node of an element that sits directly in `scope` */
  private nodeOf(id: string, scope: HTMLElement): HTMLElement | null {
    for (const node of scope.querySelectorAll<HTMLElement>(`[data-el-id="${CSS.escape(id)}"]`)) {
      const owner = node.parentElement?.closest('[data-el-id]') ?? null
      if (scope === this.page ? owner === null : owner === scope) return node
    }
    return null
  }

  // ───────────────────────────── paths

  private box(node: Pick<Element, 'getBoundingClientRect'>): PxBox {
    const r = node.getBoundingClientRect()
    return {
      left: r.left - this.origin.left,
      top: r.top - this.origin.top,
      right: r.right - this.origin.left,
      bottom: r.bottom - this.origin.top,
    }
  }

  /** opacity of the node and every group around it */
  private opacity(node: Element): number {
    let o = 1
    for (let e: Element | null = node; e && e !== this.page; e = e.parentElement) {
      const v = parseFloat(this.view.getComputedStyle(e).opacity)
      if (Number.isFinite(v)) o *= v
    }
    return o
  }

  private panel(node: Element, color: string): void {
    const fill = flatHex(color, this.opacity(node), this.under)
    if (fill)
      this.paths.push(rectPath(boxToPt(this.box(node), this.heightPx), { fill, z: this.z++ }))
  }

  private shape(node: Element, el: Extract<CanvasElement, { type: 'shape' }>): void {
    const opacity = this.opacity(node)
    const solid = solidFill(el)
    const fill = solid ? flatHex(solid, opacity, this.under) : null
    const stroke = el.strokeWidth > 0 && el.stroke ? flatHex(el.stroke, opacity, this.under) : null
    if (!fill && !stroke) return
    this.paths.push(
      rectPath(boxToPt(this.box(node), this.heightPx), {
        ...(fill ? { fill } : {}),
        ...(stroke ? { stroke, strokeWidthPt: el.strokeWidth * PX_TO_PT } : {}),
        z: this.z++,
      }),
    )
  }

  private line(node: Element, color: string, widthPx: number, axis: 'h' | 'v'): void {
    const stroke = flatHex(color, this.opacity(node), this.under)
    if (!stroke || widthPx <= 0) return
    const b = boxToPt(this.box(node), this.heightPx)
    const [cx, cy] = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]
    const [from, to] =
      axis === 'h'
        ? [
            { x: b.x0, y: cy },
            { x: b.x1, y: cy },
          ]
        : [
            { x: cx, y: b.y1 },
            { x: cx, y: b.y0 },
          ]
    this.paths.push(segmentPath(from, to, stroke, widthPx * PX_TO_PT, this.z++))
  }

  // ───────────────────────────── pictures

  /** whether a node around `node` (below the page) clips, masks or filters what it draws */
  private clippedAbove(node: Element): boolean {
    for (let e = node.parentElement; e && e !== this.page; e = e.parentElement) {
      const s = this.view.getComputedStyle(e)
      const set = (v: string | undefined, plain = 'none') => !!v && v !== plain
      if (set(s.clipPath) || set(s.maskImage) || set(s.filter) || set(s.mixBlendMode, 'normal'))
        return true
    }
    return false
  }

  /** a pixel-art picture with nothing drawn over it, as its own pre-scaled PNG; false: not one */
  private pixelImage(node: HTMLElement, el: ImageElement): boolean {
    // wholly on the page: the page hides what lies past its edges
    const b = this.box(node)
    const inside =
      b.left > -0.5 &&
      b.top > -0.5 &&
      b.right < this.origin.width + 0.5 &&
      b.bottom < this.origin.height + 0.5
    const shown = inside && this.opacity(node) === 1 && !this.clippedAbove(node)
    const picture = shown ? this.pixelPicture(el) : null
    if (!picture) return false
    this.images.push({
      box: boxToPt(b, this.heightPx),
      data: picture.data,
      mime: 'image/png',
      pixelWidth: picture.width,
      pixelHeight: picture.height,
      z: this.z++,
    })
    return true
  }

  /**
   * The rendered element as a picture: the page captured with only this element (and
   * the nodes around it) kept, cut to the element's painted pixels. `decor`: drawn
   * shapes and art (floated behind the text), not a photo the author placed. `png`: never a
   * JPEG, even when every pixel is opaque.
   */
  private async picture(
    node: HTMLElement,
    decor: boolean,
    hideText = false,
    png = false,
  ): Promise<void> {
    const canvas = await this.captureCanvas(node, hideText)
    if (!canvas) return
    const pad = 64
    const b = this.box(node)
    const region = {
      left: Math.max(0, Math.floor(b.left - pad)),
      top: Math.max(0, Math.floor(b.top - pad)),
      right: Math.min(this.origin.width, Math.ceil(b.right + pad)),
      bottom: Math.min(this.origin.height, Math.ceil(b.bottom + pad)),
    }
    const cut = cropToInk(canvas, region, this.scale)
    if (!cut) return
    const { image, box } = cut
    const opaque = cut.opaque && !png
    const mime = opaque ? 'image/jpeg' : 'image/png'
    const blob = await new Promise<Blob | null>((resolve) =>
      image.toBlob(resolve, mime, opaque ? 0.9 : undefined),
    )
    if (!blob) return
    this.images.push({
      box: boxToPt(box, this.heightPx),
      data: new Uint8Array(await blob.arrayBuffer()),
      mime,
      pixelWidth: image.width,
      pixelHeight: image.height,
      z: this.z++,
      ...(decor ? { synthetic: true as const } : {}),
    })
  }

  /**
   * The page captured with only `target` and the nodes around it; `null`: the page's
   * own background and picture without any element; `undefined`: the whole page.
   */
  private async captureCanvas(
    target: Element | null | undefined,
    hideText = false,
  ): Promise<HTMLCanvasElement | null> {
    const keep = (n: Node): boolean => {
      if (target === undefined) return true
      if (!(n instanceof Element)) return true
      if (target === null) return !n.hasAttribute('data-el-id')
      return n === target || n.contains(target) || target.contains(n)
    }
    const hidden = hideText ? hideTextIn(target as Element) : null
    try {
      return await this.capture(this.page, {
        scale: this.scale,
        filter: keep,
        // an element alone: no page colour behind it
        ...(target ? { style: { background: 'transparent' } } : {}),
      })
    } catch {
      return null
    } finally {
      hidden?.()
    }
  }

  /** a PNG of the whole page (`undefined`) or of its background alone (`null`) */
  async capturePng(target: null | undefined): Promise<PageRender | null> {
    const canvas = await this.captureCanvas(target)
    if (!canvas) return null
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) return null
    return {
      data: new Uint8Array(await blob.arrayBuffer()),
      mime: 'image/png',
      pixelWidth: canvas.width,
      pixelHeight: canvas.height,
    }
  }

  // ───────────────────────────── text

  /** the characters of a text element (or of a table's cells: `el` null) */
  private text(root: HTMLElement, el: TextElement | null): void {
    const objectId = this.objects++
    const elementHref =
      el?.link && 'url' in el.link && HREF.test(el.link.url) ? el.link.url : undefined
    const doc = root.ownerDocument
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    const range = doc.createRange()
    const styles = new Map<Element, CharStyle | null>()
    let paragraph = this.paragraphs++
    let block: Element | null = null
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      const parent = n.parentElement
      if (!parent || parent.closest('svg') || !n.data) continue
      // paragraphs with their own alignment, spacing or list row render as blocks
      const own = parent.closest('[data-para-index]')
      if (own !== block) {
        if (block) paragraph = this.paragraphs++
        block = own
      }
      let style = styles.get(parent)
      if (style === undefined) {
        style = this.charStyle(parent, root, objectId, elementHref)
        styles.set(parent, style)
      }
      if (!style) continue
      const transform = this.view.getComputedStyle(parent).textTransform
      const clip = this.clipOf(parent)
      for (const { segment, index } of segmenter.segment(n.data)) {
        if (segment === '\n' || segment === '\r\n') {
          const prev = this.chars.at(-1)
          if (prev && prev.textObjId === objectId && prev.code !== 0x0a) {
            this.chars.push(newlineChar(prev))
          }
          continue
        }
        range.setStart(n, index)
        range.setEnd(n, index + segment.length)
        const r = range.getBoundingClientRect()
        // collapsed white space at a wrap draws nothing
        if (r.width <= 0 || r.height <= 0) continue
        const box = {
          left: r.left - this.origin.left,
          top: r.top - this.origin.top,
          right: r.right - this.origin.left,
          bottom: r.bottom - this.origin.top,
        }
        if (!visibleIn(box, clip, this.origin)) continue
        const text = transformed(segment, transform)
        const g: MeasuredGrapheme = { ...box, text, ink: this.fonts.ink(parent, text, this.view) }
        this.chars.push(buildChar(g, style, this.heightPx, paragraph))
      }
    }
  }

  private charStyle(
    element: Element,
    root: Element,
    objectId: number,
    elementHref: string | undefined,
  ): CharStyle | null {
    const s = this.view.getComputedStyle(element)
    if (s.visibility !== 'visible') return null
    const color = flatHex(s.color)
    if (!color) return null
    // a scale between the element and the page (none in the editor's renderer, but cheap)
    const ratio =
      element instanceof HTMLElement && element.offsetWidth
        ? element.getBoundingClientRect().width / element.offsetWidth
        : 1
    const sizePx = parseFloat(s.fontSize) * (Number.isFinite(ratio) && ratio > 0 ? ratio : 1)
    const metrics = this.fonts.metrics(element, this.view)
    let underline = false
    let strike = false
    let highlight: string | undefined
    // decorations are drawn by the box that declares them, not inherited as values
    for (let e: Element | null = element; e; e = e.parentElement) {
      const es = this.view.getComputedStyle(e)
      const lines = es.textDecorationLine
      if (lines.includes('underline')) underline = true
      if (lines.includes('line-through')) strike = true
      if (e === root) break
      if (!highlight) {
        const bg = flatHex(es.backgroundColor)
        if (bg && parseColorAlpha(es.backgroundColor) > 0) highlight = bg
      }
    }
    const link = element.closest<HTMLElement>('[data-link-url]')?.dataset.linkUrl
    const href = link && HREF.test(link) ? link : elementHref
    const letterSpacing = parseFloat(s.letterSpacing)
    return {
      family: firstFamily(s.fontFamily),
      weight: Number(s.fontWeight) || 400,
      italic: s.fontStyle === 'italic' || s.fontStyle.startsWith('oblique'),
      sizePx,
      color,
      letterSpacingPx: Number.isFinite(letterSpacing) ? letterSpacing : 0,
      ascent: metrics.ascent,
      descent: metrics.descent,
      ...(underline ? { underline } : {}),
      ...(strike ? { strike } : {}),
      ...(highlight ? { highlight } : {}),
      ...(href ? { href } : {}),
      objectId,
    }
  }

  /** where overflow-clipping ancestors cut the element, in page px */
  private clipOf(element: Element): PxBox | null {
    let clip: PxBox | null = null
    for (let e: Element | null = element; e && e !== this.page; e = e.parentElement) {
      const s = this.view.getComputedStyle(e)
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue
      const b = this.box(e)
      clip = clip
        ? {
            left: Math.max(clip.left, b.left),
            top: Math.max(clip.top, b.top),
            right: Math.min(clip.right, b.right),
            bottom: Math.min(clip.bottom, b.bottom),
          }
        : b
    }
    return clip
  }
}

function parseColorAlpha(css: string): number {
  const m = /rgba?\(([^)]+)\)/.exec(css)
  if (!m) return css === 'transparent' ? 0 : 1
  const parts = m[1]!.split(/[\s,/]+/).filter(Boolean)
  return parts.length > 3 ? Number(parts[3]) : 1
}

/** Some of the grapheme lies inside both the page and the clip. */
function visibleIn(b: PxBox, clip: PxBox | null, page: DOMRect): boolean {
  const left = Math.max(clip?.left ?? 0, 0)
  const top = Math.max(clip?.top ?? 0, 0)
  const right = Math.min(clip?.right ?? page.width, page.width)
  const bottom = Math.min(clip?.bottom ?? page.height, page.height)
  return b.left < right && b.right > left && b.top < bottom && b.bottom > top
}

/** CSS text-transform applied to a grapheme (the DOM keeps the untransformed text). */
function transformed(text: string, transform: string): string {
  if (transform === 'uppercase') return text.toUpperCase()
  if (transform === 'lowercase') return text.toLowerCase()
  return text
}

/** Hide the text in `root` while it is captured (its characters are read as text). */
function hideTextIn(root: Element): () => void {
  const style = root.ownerDocument.createElement('style')
  const mark = 'data-docx-hide-text'
  root.setAttribute(mark, '')
  style.textContent = `[${mark}],[${mark}] *{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;text-decoration-color:transparent!important}`
  root.ownerDocument.head.append(style)
  return () => {
    root.removeAttribute(mark)
    style.remove()
  }
}

/**
 * Cut `region` (page px) out of a page capture at `scale` and trim it to the pixels that
 * paint. Null when nothing paints.
 */
function cropToInk(
  canvas: HTMLCanvasElement,
  region: PxBox,
  scale: number,
): { image: HTMLCanvasElement; box: PxBox; opaque: boolean } | null {
  const sx = Math.round(region.left * scale)
  const sy = Math.round(region.top * scale)
  const sw = Math.min(canvas.width - sx, Math.round((region.right - region.left) * scale))
  const sh = Math.min(canvas.height - sy, Math.round((region.bottom - region.top) * scale))
  if (sw <= 0 || sh <= 0) return null
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  const px = ctx.getImageData(sx, sy, sw, sh).data
  let [x0, y0, x1, y1] = [sw, sh, -1, -1]
  let opaque = true
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const a = px[(y * sw + x) * 4 + 3]!
      if (a === 0) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  if (x1 < 0) return null
  const [w, h] = [x1 - x0 + 1, y1 - y0 + 1]
  for (let y = y0; y <= y1 && opaque; y++) {
    for (let x = x0; x <= x1; x++) {
      if (px[(y * sw + x) * 4 + 3]! < 255) {
        opaque = false
        break
      }
    }
  }
  const image = document.createElement('canvas')
  image.width = w
  image.height = h
  image.getContext('2d')!.drawImage(canvas, sx + x0, sy + y0, w, h, 0, 0, w, h)
  return {
    image,
    box: {
      left: (sx + x0) / scale,
      top: (sy + y0) / scale,
      right: (sx + x0 + w) / scale,
      bottom: (sy + y0 + h) / scale,
    },
    opaque,
  }
}

/** Font ascent and descent, and each grapheme's ink, measured on a canvas in the computed font. */
class FontMetrics {
  private readonly context = document.createElement('canvas').getContext('2d')!
  private readonly lines = new Map<string, { ascent: number; descent: number }>()
  private readonly inks = new Map<string, MeasuredGrapheme['ink']>()

  private font(element: Element, view: Window): string {
    const s = view.getComputedStyle(element)
    return `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
  }

  metrics(element: Element, view: Window): { ascent: number; descent: number } {
    const font = this.font(element, view)
    let m = this.lines.get(font)
    if (!m) {
      this.context.font = font
      const t = this.context.measureText('Hg')
      m = { ascent: t.fontBoundingBoxAscent, descent: t.fontBoundingBoxDescent }
      this.lines.set(font, m)
    }
    return m
  }

  ink(element: Element, text: string, view: Window): MeasuredGrapheme['ink'] {
    const font = this.font(element, view)
    const key = `${font}\u0000${text}`
    if (!this.inks.has(key)) {
      this.context.font = font
      const t = this.context.measureText(text)
      this.inks.set(key, {
        ascent: t.actualBoundingBoxAscent,
        descent: t.actualBoundingBoxDescent,
        left: t.actualBoundingBoxLeft,
        right: t.actualBoundingBoxRight,
      })
    }
    return this.inks.get(key)
  }
}
