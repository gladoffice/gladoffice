// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { docsHost } from '../../host'
import { Extension } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import {
  parseLazyMediaUrl,
  type ChartDisplay,
  type ImageEffects,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
// the defining module, not protected-render.ts: its exports reach back here, and a module in an
// import cycle that two imports load at once hands one of them its unfinished exports
import {
  CHART_MAX_WIDTH_PX,
  chartHeight,
  chartPlotWidth,
  chartTitleRowPx,
} from '../protected-render/chart'
import { withWrapFields } from '../floating-z-order'
import { isBoxInText, setPictureAttrs } from '../run-picture'
import { isStraightLineKind } from '../shape-svg'
import { PERSISTABLE_IMAGE_URL } from '../sanitize-markdown-html'

export type ImageResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

export const IMAGE_RESIZE_HANDLES: readonly ImageResizeHandle[] = [
  'nw',
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
]

/** Protected whole-unit blocks: images, passthrough (charts, math, ...). */
/**
 * Copying an embedded picture must put a REAL bitmap on the OS clipboard:
 * ProseMirror's HTML-only write left external apps with nothing to paste
 * (Gmail: blank) and other documents with a placeholder shell (r136). The
 * main process writes image + <img> html; in-document paste rebuilds the
 * picture through DocProtected's img parse rule.
 */

/** an SVG picture's SVG and PNG from a copied picture's meta payload; null for any other */
export function svgPictureOfMeta(
  meta: Record<string, unknown>,
): { imageSvg: string; imageDataUrl: string } | null {
  const { imageSvg, imagePng } = meta
  return typeof imageSvg === 'string' &&
    imageSvg.startsWith('data:image/svg+xml;base64,') &&
    typeof imagePng === 'string' &&
    PERSISTABLE_IMAGE_URL.test(imagePng)
    ? { imageSvg, imageDataUrl: imagePng }
    : null
}

let lazyMediaHashes = new Set<string>()
/** pictures served lazily from the open document persist by part reference */
export function setLazyMediaHashes(hashes: Iterable<string>): void {
  lazyMediaHashes = new Set(hashes)
}
const isLazyImage = (src: string): boolean => {
  const hash = parseLazyMediaUrl(src)?.hash
  return hash !== undefined && lazyMediaHashes.has(hash)
}
export const persistableImage = (src: string): boolean =>
  PERSISTABLE_IMAGE_URL.test(src) || isLazyImage(src)

/** display attrs a copied picture needs to round-trip through clipboard HTML */
/**
 * CSS filter pair for the affine map y = slope * (x + offset - 0.5) + 0.5.
 * contrast() pivots at 0.5 and brightness() at 0, so the two compose to any
 * such line; the order is chosen so the intermediate value never clips.
 */
function affineFilterCss(slope: number, offset: number): string[] {
  if (offset >= 0) {
    const m = 1 + 2 * slope * offset
    return [`contrast(${(slope / m).toFixed(4)})`, `brightness(${m.toFixed(4)})`]
  }
  const k = slope * (1 - 2 * offset)
  return [`brightness(${(1 / (1 - 2 * offset)).toFixed(4)})`, `contrast(${k.toFixed(4)})`]
}

/** a:lum / a:grayscl / a:biLevel → `filter:` declaration ('' when none) */
export function pictureFilterCss(fx: ImageEffects | null | undefined): string {
  if (!fx) return ''
  const fns: string[] = []
  if (fx.grayscale || fx.biLevelThresh !== undefined) fns.push('grayscale(1)')
  if (fx.bright || fx.contrast) {
    // Word: contrast scales about mid-grey by (1 + c), brightness then adds b
    // (measured against Word's rendering of bright/contrast +40%)
    const slope = Math.max(0.01, 1 + Math.max(-1, Math.min(1, fx.contrast ?? 0)))
    const bright = Math.max(-1, Math.min(1, fx.bright ?? 0))
    fns.push(...affineFilterCss(slope, bright / slope))
  }
  if (fx.biLevelThresh !== undefined) {
    fns.push(...affineFilterCss(1000, 0.5 - Math.max(0, Math.min(1, fx.biLevelThresh))))
  }
  return fns.length ? `filter:${fns.join(' ')}` : ''
}

/** what a picture may carry beside its size, alignment and wrap (paste-picture.ts reads it) */
const PLACE_AND_LOOK = [
  ...['imageCrop', 'imageRotDeg', 'imageFlipH', 'imageFlipV', 'imageOffsetXEmu'],
  ...['imageOffsetYEmu', 'imageRelH', 'imageRelV', 'imagePosH', 'imagePosV'],
]

export const imageMetaJson = (attrs: Record<string, unknown>): string =>
  JSON.stringify({
    imageWidthPx: attrs.imageWidthPx ?? null,
    imageHeightPx: attrs.imageHeightPx ?? null,
    imageAlign: attrs.imageAlign ?? null,
    imageWrap: attrs.imageWrap ?? null,
    // a 3D picture keeps its model through copy and paste (docs/spec/docs-model3d.md)
    ...(attrs.model3d ? { model3d: attrs.model3d } : {}),
    // an SVG picture shows its SVG: the PNG fallback travels beside it (docs-insert-ui.md, SVG pictures)
    ...(attrs.imageSvg ? { imageSvg: attrs.imageSvg, imagePng: attrs.imageDataUrl } : {}),
    ...Object.fromEntries(
      PLACE_AND_LOOK.flatMap((key) => (attrs[key] != null ? [[key, attrs[key]]] : [])),
    ),
  })

export const ImageCopyExtension = Extension.create({
  name: 'imageClipboardCopy',
  addProseMirrorPlugins() {
    const copyImage = (view: EditorView, event: ClipboardEvent, cut: boolean): boolean => {
      const sel = view.state.selection
      if (!(sel instanceof NodeSelection)) return false
      const node = sel.node
      if (node.type.name !== 'docProtected' || node.attrs.blockType !== 'image') return false
      let dataUrl = node.attrs.imageDataUrl
      if (typeof dataUrl !== 'string') return false
      if (!dataUrl.startsWith('data:image/') && !isLazyImage(dataUrl)) return false
      const lazyPart = parseLazyMediaUrl(dataUrl)?.partPath
      const directlyCopyable = lazyPart
        ? /\.(?:png|jpe?g|gif)$/i.test(lazyPart)
        : PERSISTABLE_IMAGE_URL.test(dataUrl)
      // the save pipeline persists only png/jpeg/gif; display-only formats
      // (bmp/webp/svg/tiff...) are transcoded to PNG from the already-decoded
      // DOM img so the copy stays saveable — undecodable ones keep the
      // default HTML copy (a lazy picture is read from the file by the main process)
      if (!directlyCopyable) {
        const dom = view.nodeDOM(sel.from) as HTMLElement | null
        const img = dom?.querySelector?.('img.doc-protected-img') as HTMLImageElement | null
        if (!img || !img.naturalWidth || !img.naturalHeight) return false
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const ctx = canvas.getContext('2d')
        if (!ctx) return false
        ctx.drawImage(img, 0, 0)
        try {
          dataUrl = canvas.toDataURL('image/png')
        } catch {
          return false
        }
      }
      const { copyImageToClipboard } = docsHost(this.editor)
      // no bridge: keep the default HTML-only copy instead of an empty clipboard
      if (!copyImageToClipboard) return false
      const { dom } = view.serializeForClipboard(sel.content())
      dom.querySelector('img')?.setAttribute('src', dataUrl)
      const write = copyImageToClipboard(dataUrl, dom.innerHTML)
      event.preventDefault()
      // cut deletes only AFTER the clipboard write is confirmed, and only if
      // the same picture is still selected — a failed write must not lose data
      void write.then((ok) => {
        if (!ok || !cut || !view.editable) return
        const cur = view.state.selection
        if (cur instanceof NodeSelection && cur.from === sel.from && cur.node === node) {
          view.dispatch(view.state.tr.deleteSelection().scrollIntoView())
        }
      })
      return true
    }
    return [
      new Plugin({
        key: new PluginKey('imageClipboardCopy'),
        props: {
          handleDOMEvents: {
            copy: (view, event) => copyImage(view, event as ClipboardEvent, false),
            cut: (view, event) => copyImage(view, event as ClipboardEvent, true),
          },
        },
      }),
    ]
  },
})

/** a picture's size while one of its handles is dragged by (dx, dy) unzoomed pixels */
export function resizeGeometry(
  direction: string,
  startW: number,
  startH: number,
  dx: number,
  dy: number,
) {
  const west = direction.includes('w')
  const east = direction.includes('e')
  const north = direction.includes('n')
  const south = direction.includes('s')
  let w = startW
  let h = startH
  if ((west || east) && (north || south)) {
    // Project the pointer onto the aspect-ratio diagonal. Corner
    // handles keep picture proportions, matching Word's default.
    const sx = west ? -1 : 1
    const sy = north ? -1 : 1
    const delta =
      (dx * sx * startW + dy * sy * startH) / Math.max(1, startW * startW + startH * startH)
    const minScale = Math.max(24 / startW, 24 / startH)
    const scale = Math.max(minScale, 1 + delta)
    w = startW * scale
    h = startH * scale
  } else if (west || east) {
    w = Math.max(24, startW + (west ? -dx : dx))
  } else if (north || south) {
    h = Math.max(24, startH + (north ? -dy : dy))
  }
  return { w, h, shiftX: west ? startW - w : 0, shiftY: north ? startH - h : 0 }
}

/** drag the corner handle of a selected image to resize it */
export function imageResizePlugin(): Plugin {
  return new Plugin({
    props: {
      handleDOMEvents: {
        mousedown: (view, event) => {
          const target = event.target as HTMLElement
          if (target.classList?.contains('box-resize-handle')) {
            const boxWrapper = target.closest<HTMLElement>(OBJECT)
            const isChart = !!boxWrapper?.classList.contains('doc-protected-chart')
            const boxEl = boxWrapper?.querySelector(
              isChart ? '.doc-chart-canvas svg' : '.doc-textbox',
            ) as HTMLElement | null
            if (!boxWrapper || !boxEl) return false
            const boxPos = objectPos(view, boxWrapper)
            if (boxPos === -1) return false
            const attrs = view.state.doc.nodeAt(boxPos)?.attrs
            const boxes = attrs?.textboxes as TextboxDisplay[] | null
            const chart = attrs?.chartDisplay as ChartDisplay | null
            if (!isChart && (!Array.isArray(boxes) || boxes.length !== 1)) return false
            if (isChart && !chart) return false
            event.preventDefault()
            view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, boxPos)))

            const zoom = zoomOf(view.dom)
            // the plot is only a part of a chart, whose size is what the file says
            const startW = isChart
              ? chartPlotWidth(chart!)
              : parseFloat(getComputedStyle(boxEl).width) || boxes![0].widthPx || 189
            const startH = isChart
              ? chartHeight(chart!)
              : parseFloat(getComputedStyle(boxEl).height) || boxes![0].heightPx || 113
            const startX = event.clientX
            const startY = event.clientY

            // horizontal lines resize in length only (their saved extent is zero-height)
            const lockH = !isChart && isStraightLineKind(boxes![0].prst)
            const minW = isChart ? 120 : 24
            const minH = isChart ? 80 : 8
            // charts never draw wider than the render cap, so don't let the model exceed it
            const maxW = isChart ? CHART_MAX_WIDTH_PX : Infinity
            const sizeAt = (e: MouseEvent) => ({
              w: Math.min(maxW, Math.max(minW, startW + (e.clientX - startX) / zoom)),
              h: lockH ? startH : Math.max(minH, startH + (e.clientY - startY) / zoom),
            })
            const onMove = (e: MouseEvent) => {
              const { w, h } = sizeAt(e)
              boxEl.style.width = `${w}px`
              boxEl.style.height = `${isChart ? h - chartTitleRowPx(chart!) : h}px`
            }
            const onUp = (e: MouseEvent) => {
              window.removeEventListener('mousemove', onMove)
              window.removeEventListener('mouseup', onUp)
              const { w, h } = sizeAt(e)
              const node = view.state.doc.nodeAt(boxPos)
              if (!node) return
              if (isChart) {
                const display = node.attrs.chartDisplay as ChartDisplay | null
                if (!display) return
                view.dispatch(
                  view.state.tr.setNodeMarkup(boxPos, undefined, {
                    ...node.attrs,
                    chartDisplay: {
                      ...display,
                      ...(e.clientX === startX ? {} : { widthPx: Math.round(w) }),
                      ...(e.clientY === startY ? {} : { heightPx: Math.round(h) }),
                    },
                  }),
                )
                return
              }
              const box = (node.attrs.textboxes as TextboxDisplay[] | null)?.[0]
              if (!box) return
              // straight lines keep their zero-height extent: never give them a heightPx
              const next = lockH
                ? { ...box, widthPx: Math.round(w) }
                : {
                    ...box,
                    widthPx: Math.round(w),
                    heightPx: Math.round(h),
                    minHeightPx: Math.round(h),
                  }
              view.dispatch(setPictureAttrs(view.state.tr, boxPos, node, { textboxes: [next] }))
            }
            window.addEventListener('mousemove', onMove)
            window.addEventListener('mouseup', onUp)
            return true
          }
          const handle = target.closest('.img-resize-handle') as HTMLElement | null
          const direction = handle?.dataset.resizeHandle as ImageResizeHandle | undefined
          if (!handle || !direction || !IMAGE_RESIZE_HANDLES.includes(direction)) return false
          const wrapper = handle.closest('.doc-protected') as HTMLElement | null
          const imageBox = handle.closest('.doc-img-wrap') as HTMLElement | null
          const img = wrapper?.querySelector('img.doc-protected-img') as HTMLImageElement | null
          if (!wrapper || !imageBox || !img) return false
          event.preventDefault()
          event.stopPropagation()

          let pos = -1
          view.state.doc.descendants((node, p) => {
            if (pos !== -1) return false
            if (node.type.name === 'docProtected' && view.nodeDOM(p) === wrapper) pos = p
            return pos === -1
          })
          if (pos === -1) return false

          view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)))
          view.focus()

          // CSS `zoom` scales client coordinates; divide it back out
          const zoom = zoomOf(view.dom)
          // Layout-box measurements: getBoundingClientRect would include the
          // rotation/flip transform, swapping width/height for 90°-rotated images
          const selectedNode = view.state.doc.nodeAt(pos)
          const modelW = Number(selectedNode?.attrs.imageWidthPx)
          const modelH = Number(selectedNode?.attrs.imageHeightPx)
          const startW = modelW > 0 ? modelW : imageBox.offsetWidth || img.offsetWidth
          const startH = modelH > 0 ? modelH : imageBox.offsetHeight || img.offsetHeight
          if (!(startW > 0) || !(startH > 0)) return false
          const priorBoxStyle = imageBox.getAttribute('style')
          const priorImgStyle = img.getAttribute('style')
          const cropped = imageBox.classList.contains('doc-img-crop')
          const startImgW = parseFloat(img.style.width) || img.offsetWidth || startW
          const startImgH = parseFloat(img.style.height) || img.offsetHeight || startH
          const startImgLeft = parseFloat(img.style.left) || 0
          const startImgTop = parseFloat(img.style.top) || 0
          const pxLeft = /^-?\d+(?:\.\d+)?px$/.test(imageBox.style.left)
            ? parseFloat(imageBox.style.left)
            : null
          const pxTop = /^-?\d+(?:\.\d+)?px$/.test(imageBox.style.top)
            ? parseFloat(imageBox.style.top)
            : null
          const shiftsInFlow = imageBox.style.position !== 'absolute'
          const startX = event.clientX
          const startY = event.clientY
          const west = direction.includes('w')
          const north = direction.includes('n')

          const geometryAt = (e: MouseEvent) =>
            resizeGeometry(
              direction,
              startW,
              startH,
              (e.clientX - startX) / zoom,
              (e.clientY - startY) / zoom,
            )

          const restorePreview = () => {
            if (priorBoxStyle === null) imageBox.removeAttribute('style')
            else imageBox.setAttribute('style', priorBoxStyle)
            if (priorImgStyle === null) img.removeAttribute('style')
            else img.setAttribute('style', priorImgStyle)
          }
          const onMove = (e: MouseEvent) => {
            const { w, h, shiftX, shiftY } = geometryAt(e)
            imageBox.style.width = `${w}px`
            imageBox.style.height = `${h}px`
            if (pxLeft !== null) imageBox.style.left = `${pxLeft + shiftX}px`
            else if (west && shiftsInFlow) imageBox.style.left = `${shiftX}px`
            if (pxTop !== null) imageBox.style.top = `${pxTop + shiftY}px`
            else if (north && shiftsInFlow) imageBox.style.top = `${shiftY}px`
            if (cropped) {
              const sx = w / startW
              const sy = h / startH
              img.style.left = `${startImgLeft * sx}px`
              img.style.top = `${startImgTop * sy}px`
              img.style.width = `${startImgW * sx}px`
              img.style.height = `${startImgH * sy}px`
            } else {
              img.style.width = `${w}px`
              img.style.height = `${h}px`
            }
          }
          const onUp = (e: MouseEvent) => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
            // A plain click on the handle must not rewrite the stored size
            if (Math.abs(e.clientX - startX) < 2 && Math.abs(e.clientY - startY) < 2) {
              restorePreview()
              return
            }
            const node = view.state.doc.nodeAt(pos)
            if (!node) {
              restorePreview()
              return
            }
            const geometry = geometryAt(e)
            const w = Math.round(geometry.w)
            const h = Math.round(geometry.h)
            const attrs: Record<string, unknown> = {
              ...node.attrs,
              imageWidthPx: w,
              imageHeightPx: h,
            }
            if (west && node.attrs.imageOffsetXEmu != null) {
              attrs.imageOffsetXEmu =
                Number(node.attrs.imageOffsetXEmu) + Math.round((startW - w) * EMU_PER_PX)
            }
            if (north && node.attrs.imageOffsetYEmu != null) {
              attrs.imageOffsetYEmu =
                Number(node.attrs.imageOffsetYEmu) + Math.round((startH - h) * EMU_PER_PX)
            }
            view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, attrs))
          }
          window.addEventListener('mousemove', onMove)
          window.addEventListener('mouseup', onUp)
          return true
        },
      },
    },
  })
}

export const EMU_PER_PX = 9525

/** ranks stay well inside this: wilder ones are re-ranked from 0 on opening (normalizeImageZOrders) */
const Z_BAND = 20000

/**
 * The z-index of a front or behind picture or text box of stacking rank `z`: behind-text
 * objects stay under the body text and front ones over it, the rank ordering them within each
 * band, below 0 (Send to Back) as above Word's usual steps of 1024. The clamp keeps the band, so
 * the wrap always wins over the rank. No ceiling: the editor content root is isolated
 * (styles.css), so no rank climbs above the editor chrome.
 */
export const floatZIndex = (wrap: 'front' | 'behind', z: number): number =>
  Math.round(wrap === 'behind' ? Math.min(-1, z - Z_BAND) : Math.max(1, z + Z_BAND))

export const zoomOf = (el: Element) => {
  const zoomEl = el.closest('.doc-zoom')
  return zoomEl ? parseFloat(getComputedStyle(zoomEl).zoom || '1') || 1 : 1
}

/**
 * Drag floating images and textbox shapes (wp:anchor) to update posOffset.
 * Only handles images with numeric posOffset (imageOffsetXEmu/YEmu set).
 * Inline images (no imageWrap) are auto-converted to anchor on drag start
 * with square wrap and the initial offset derived from the drag delta.
 */
/** where in the page's text a press at the point puts the caret */
export function caretFromPoint(x: number, y: number) {
  // the standard call first; caretRangeFromPoint is WebKit's, missing from older Firefox
  const at = document.caretPositionFromPoint?.(x, y)
  if (at) return { node: at.offsetNode, offset: at.offset }
  const range = document.caretRangeFromPoint?.(x, y)
  return range ? { node: range.startContainer, offset: range.startOffset } : null
}

/** Is the point on an actual text glyph (not just inside a text block's box)? */
function pointOnTextGlyph(x: number, y: number): boolean {
  const { node: tn, offset = 0 } = caretFromPoint(x, y) ?? {}
  // `Node` in this module is TipTap's node class, so use the DOM Text check
  if (!(tn instanceof Text)) return false
  const probe = document.createRange()
  probe.setStart(tn, Math.max(0, offset - 1))
  probe.setEnd(tn, Math.min(tn.length, offset + 1))
  for (const r of probe.getClientRects()) {
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true
  }
  return false
}

/**
 * Word parity: a press on empty text area falls through to the floating
 * picture painted below. Behind-text images are covered by the text layer's
 * hit box, so plain DOM hit-testing can never reach them; glyphs still win
 * (clicking on a character places the caret, like Word).
 */
export function findFloatImageAt(x: number, y: number): HTMLElement | null {
  if (pointOnTextGlyph(x, y)) return null
  for (const el of document.elementsFromPoint(x, y)) {
    if (!(el instanceof HTMLElement)) continue
    const wrap = el.classList.contains('doc-img-wrap')
      ? el
      : (el.closest('.doc-img-wrap') as HTMLElement | null)
    if (wrap && wrap.closest('.doc-img-float')) return wrap
    if (el.matches('img.doc-inline-img--behind')) return el
  }
  return null
}

/** what the resize and move handles of a shape belong to */
const OBJECT = '.doc-protected, .doc-box-in-text'

/** the position of the node drawn as `dom`, or -1 */
function objectPos(view: EditorView, dom: HTMLElement): number {
  let found = -1
  view.state.doc.descendants((node, pos) => {
    if (found === -1 && node.isAtom && view.nodeDOM(pos) === dom) found = pos
    return found === -1
  })
  return found
}

/** the position of the run picture (docInlineImage) drawn by `el`, or -1 */
export function runPicturePos(view: EditorView, el: Element): number {
  if (!el.matches('img.doc-inline-img')) return -1
  let found = -1
  view.state.doc.descendants((node, pos) => {
    if (found !== -1) return false
    if (node.type.name === 'docInlineImage') {
      const dom = view.nodeDOM(pos)
      if (dom === el || (dom instanceof HTMLElement && dom.contains(el))) found = pos
    }
    return found === -1
  })
  return found
}

interface ImageParagraphAnchor {
  pos: number
  node: PmNode
  dom: HTMLElement
  rect: DOMRect
}

const IMAGE_ANCHOR_NODE_TYPES = new Set(['docParagraph', 'docHeading', 'docListItem'])

function imageParagraphAnchors(view: EditorView, imagePos: number): ImageParagraphAnchor[] {
  const anchors: ImageParagraphAnchor[] = []
  view.state.doc.forEach((node, pos) => {
    if (pos === imagePos || !IMAGE_ANCHOR_NODE_TYPES.has(node.type.name)) return
    const dom = view.nodeDOM(pos)
    if (!(dom instanceof HTMLElement)) return
    anchors.push({ pos, node, dom, rect: dom.getBoundingClientRect() })
  })
  return anchors
}

function pickImageParagraphAnchor(
  anchors: ImageParagraphAnchor[],
  x: number,
  y: number,
): ImageParagraphAnchor | null {
  let best: ImageParagraphAnchor | null = null
  let bestScore = Infinity
  for (const anchor of anchors) {
    const rect = anchor.dom.getBoundingClientRect()
    anchor.rect = rect
    const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0
    const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0
    // Vertical proximity determines the paragraph; horizontal proximity only
    // breaks ties for multi-column lines at a similar Y.
    const score = dy * 10000 + dx
    // Stacked paragraphs share a bottom/top edge. At that exact boundary,
    // prefer the paragraph beginning there instead of the one that just ended.
    if (score < bestScore || (score === bestScore && rect.top > (best?.rect.top ?? -Infinity))) {
      best = anchor
      bestScore = score
    }
  }
  return best
}

/** how far the column layout moves a block, into a later text column or a narrower page */
const columnShift = (block: HTMLElement) =>
  ['--col-dx', '--page-cx'].reduce(
    (sum, name) => sum + (parseFloat(block.style.getPropertyValue(name)) || 0),
    0,
  )

export function floatingObjectDragPlugin(): Plugin {
  return new Plugin({
    props: {
      handleDOMEvents: {
        mousedown: (view, event) => {
          if (event.button !== 0) return false
          const target = event.target as HTMLElement | null
          if (!target) return false
          // Activate on the move handle of an image block, anywhere on the
          // image body (Word parity: grab the picture itself), or on a
          // textbox/shape body — its text isn't edited in place, so the
          // body gesture is unambiguous
          const handle = target.closest('.doc-move-handle') as HTMLElement | null
          const body = handle ? null : (target.closest('.doc-textbox') as HTMLElement | null)
          let imgBody: HTMLElement | null = null
          if (
            !handle &&
            !body &&
            !target.closest('.img-resize-handle') &&
            !document.body.classList.contains('docs-crop-active')
          ) {
            imgBody = target.closest('.doc-img-wrap') as HTMLElement | null
            // behind-text pictures sit under the text layer: a press that
            // hits no glyph falls through to the picture painted below
            if (!imgBody) imgBody = findFloatImageAt(event.clientX, event.clientY)
          }
          if (!handle && !body && !imgBody) return false
          const wrapper = (handle ?? body ?? imgBody)!.closest(OBJECT) as HTMLElement | null
          if (!wrapper) return false

          const pos = objectPos(view, wrapper)
          if (pos === -1) return false
          const node = view.state.doc.nodeAt(pos)
          if (!node) return false
          const isImage = node.attrs.blockType === 'image'
          const isTextbox = Array.isArray(node.attrs.textboxes) && node.attrs.textboxes.length > 0
          if (!isImage && !isTextbox) return false
          // Body activation is for prst shapes and pictures: plain text
          // boxes keep click-to-type
          const isShapeBody = isTextbox && !!(node.attrs.textboxes as TextboxDisplay[])[0]?.prst
          if (!handle && !isShapeBody && !(imgBody && isImage)) return false

          event.preventDefault()
          event.stopPropagation()
          view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)))
          // preventDefault suppressed the native focus: restore it, or
          // keyboard follow-ups (Delete, undo, arrows) go nowhere
          view.focus()

          const zoom = zoomOf(wrapper)
          const startX = event.clientX
          const startY = event.clientY
          // Start position of the picture in its offset space (px). When the
          // attrs carry no numeric offset (fresh floats, align presets,
          // inline pictures) it is measured from the column, so the drop
          // lands exactly where the user let go instead of jumping. A given
          // offset keeps counting from its anchor's own base (imageRelH/V); an
          // alignment's base goes with it, as that number is the column's.
          const innerWrap = wrapper.querySelector('.doc-img-wrap') as HTMLElement | null
          const drawn = innerWrap ?? wrapper.querySelector<HTMLElement>('.doc-textbox') ?? wrapper
          const startVisualRect = drawn.getBoundingClientRect()
          const wrapperStartRect = wrapper.getBoundingClientRect()
          // a text box among words has its place in its own model (docs-page-pieces.md)
          const inText = isBoxInText(node) ? (node.attrs.textboxes as [TextboxDisplay])[0] : null
          const attrX = inText ? inText.offsetXEmu : node.attrs.imageOffsetXEmu
          const attrY = inText ? inText.offsetYEmu : node.attrs.imageOffsetYEmu
          const relH = attrX != null ? node.attrs.imageRelH : null
          const relV = attrY != null ? node.attrs.imageRelV : null
          // a page's place does not change with the paragraph the picture is anchored to
          const ownAnchor = !!node.attrs.imageAnchorLocked || !!relV
          const paragraphAnchors = isImage && !ownAnchor ? imageParagraphAnchors(view, pos) : []
          let paragraphAnchor: ImageParagraphAnchor | null = null
          const pickAnchor = (e: MouseEvent) => {
            paragraphAnchor = pickImageParagraphAnchor(
              paragraphAnchors,
              startVisualRect.left + e.clientX - startX,
              startVisualRect.top + e.clientY - startY,
            )
          }
          // a centred one has no side in its wrap, but is drawn at one (shapeWrapOf)
          const wrapMode = (
            inText?.wrapSide
              ? `square-${inText.wrapSide}`
              : inText
                ? node.attrs.wrap
                : node.attrs.imageWrap
          ) as string | null
          // a picture in line becomes a square one
          const sideKind = /^(square|tight|through)-/.exec(wrapMode ?? 'square-')?.[1]
          const imgW = innerWrap?.offsetWidth || Number(node.attrs.imageWidthPx ?? 0) || 0
          // the column: the page's inside its padding for a side float, else the
          // picture's paragraph with the indents an in-line picture has
          const frame = (wrapMode && sideKind && wrapper.parentElement) || wrapper
          const fcs = getComputedStyle(frame)
          const inset = (side: 'Left' | 'Right') =>
            frame === wrapper
              ? parseFloat(fcs[`margin${side}`]) || 0
              : -parseFloat(fcs[`padding${side}`]) || 0
          const colW =
            parseFloat(wrapper.style.getPropertyValue('--col-w')) ||
            frame.clientWidth + inset('Left') + inset('Right')
          const startShift = columnShift(wrapper)
          // by the centre, which a turned text box shares with its frame
          const visualX =
            (startVisualRect.left +
              startVisualRect.width / 2 -
              frame.getBoundingClientRect().left) /
              zoom -
            drawn.offsetWidth / 2 +
            inset('Left') -
            (frame === wrapper ? 0 : startShift)
          // a shape in line with text shows its offset as a shift from where it stands
          const startPxX =
            attrX != null ? Number(attrX) / EMU_PER_PX : isImage || wrapMode ? visualX : 0
          const visualY = isImage ? (startVisualRect.top - wrapperStartRect.top) / zoom : 0
          const startPxY = attrY != null ? Number(attrY) / EMU_PER_PX : visualY

          // Visual feedback: apply CSS translate during drag. Cropped pictures put
          // rot/flip (and the front/behind offset) on the overflow-hidden crop
          // wrapper — translate that, or the image slides inside the fixed window
          const visual = wrapper.querySelector(
            isTextbox ? '.doc-textbox' : '.doc-img-crop, .doc-protected-img',
          ) as HTMLElement | null
          // Images may already carry a rotation/flip transform: the drag translate
          // must compose with it (prepended = applied in screen space) and the
          // original must come back on mouseup, or the orientation vanishes
          const baseTransform = visual?.style.transform ?? ''
          const anchorMarker = isImage
            ? (wrapper.querySelector('.doc-image-anchor-marker') as HTMLElement | null)
            : null
          const anchorMarkerTransform = anchorMarker?.style.transform ?? ''
          const anchorMarkerLeft = anchorMarker?.style.left ?? ''

          // 3px threshold keeps plain clicks (select, first click of a
          // double-click-to-edit) from nudging the object
          let dragging = false
          const onMove = (e: MouseEvent) => {
            const dx = (e.clientX - startX) / zoom
            const dy = (e.clientY - startY) / zoom
            if (!dragging && Math.abs(dx) < 3 && Math.abs(dy) < 3) return
            dragging = true
            if (visual) {
              visual.style.transform =
                `translate(${dx}px, ${dy}px)` + (baseTransform ? ` ${baseTransform}` : '')
            }
            pickAnchor(e)
            if (anchorMarker && paragraphAnchor) {
              const markerY = (paragraphAnchor.rect.top - wrapperStartRect.top) / zoom
              const markerX = (paragraphAnchor.rect.left - wrapperStartRect.left) / zoom - 32
              anchorMarker.style.transform = `translateY(${markerY.toFixed(1)}px)`
              anchorMarker.style.left = `${markerX.toFixed(1)}px`
              anchorMarker.dataset.anchorTargetPos = String(paragraphAnchor.pos)
            }
          }

          const onUp = (e: MouseEvent) => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
            if (visual) visual.style.transform = baseTransform
            if (anchorMarker) {
              anchorMarker.style.transform = anchorMarkerTransform
              anchorMarker.style.left = anchorMarkerLeft
              delete anchorMarker.dataset.anchorTargetPos
            }

            const dx = (e.clientX - startX) / zoom
            const dy = (e.clientY - startY) / zoom
            // Only commit a real drag (past the threshold)
            if (!dragging) return

            // Word allows negative offsets (into the page margin / above the
            // anchor paragraph): no clamping
            pickAnchor(e)
            // dropped beside a paragraph of another text column, it counts from that one
            const across = paragraphAnchor ? columnShift(paragraphAnchor.dom) - startShift : 0
            const newX = Math.round((startPxX + dx - (relH === 'page' ? 0 : across)) * EMU_PER_PX)
            const newY = Math.round(
              (paragraphAnchor
                ? (startVisualRect.top + (e.clientY - startY) - paragraphAnchor.rect.top) / zoom
                : startPxY + dy) * EMU_PER_PX,
            )

            const currentNode = view.state.doc.nodeAt(pos)
            if (!currentNode) return
            if (inText) {
              const box = (currentNode.attrs.textboxes as [TextboxDisplay])[0]
              const right = box.wrapSide === 'right'
              const moved: TextboxDisplay = {
                // from its line it gets a place beside the text, as a locked one does
                ...(wrapMode ? box : withWrapFields(box, 'square-left')),
                offsetXEmu: newX,
                offsetYEmu: newY,
              }
              delete moved.wrapCentered
              if (moved.wrapSide)
                moved.wrapEdgePx = wrapMode
                  ? (box.wrapEdgePx ?? 0) + (right ? -dx : dx)
                  : startPxX + dx
              if (moved.bandTopPx !== undefined) moved.bandTopPx += dy
              if (moved.bandBottomPx !== undefined) moved.bandBottomPx += dy
              view.dispatch(
                setPictureAttrs(view.state.tr, pos, currentNode, { textboxes: [moved] }),
              )
              return
            }
            // pictures keep their wrap kind, but square/tight/through (and
            // fresh inline conversions) re-pick the wrap side from the drop
            // position — Word wraps text on the open side of the picture
            const side = colW > 0 && visualX + dx - across + imgW / 2 > colW / 2 ? 'right' : 'left'
            const attrs = {
              ...currentNode.attrs,
              imageWrap: isImage && sideKind ? `${sideKind}-${side}` : (wrapMode ?? 'square-left'),
              imageOffsetXEmu: newX,
              imageOffsetYEmu: newY,
              imageRelH: relH,
              imageRelV: relV,
              imagePosH: null,
              imagePosV: null,
            }
            if (paragraphAnchor && !currentNode.attrs.blockRevision) {
              // A floating picture's top-level atom is its OOXML anchor
              // paragraph. Move that atom immediately before the paragraph
              // selected by the drag, preserving docxIndex as the patch
              // identity and rebasing Y to the new paragraph above.
              const movedNode = currentNode.type.create(
                attrs,
                currentNode.content,
                currentNode.marks,
              )
              const tr = view.state.tr.delete(pos, pos + currentNode.nodeSize)
              const insertPos = tr.mapping.map(paragraphAnchor.pos)
              tr.insert(insertPos, movedNode)
              tr.setSelection(NodeSelection.create(tr.doc, insertPos))
              view.dispatch(tr)
            } else {
              view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, attrs))
            }
          }

          window.addEventListener('mousemove', onMove)
          window.addEventListener('mouseup', onUp)
          return true
        },
      },
    },
  })
}
