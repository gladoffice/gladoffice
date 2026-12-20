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
  type ParaFrameBox,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
// the defining module, not protected-render.ts: its exports reach back here, and a module in an
// import cycle that two imports load at once hands one of them its unfinished exports
import { CHART_MAX_WIDTH_PX, chartTitleRowPx } from '../protected-render/chart'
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

/** w:framePr box: the paragraph lays out at the frame size, floating beside the text when it wraps */
export function frameBoxCss(json: string): string[] {
  let box: ParaFrameBox
  try {
    box = JSON.parse(json) as ParaFrameBox
  } catch {
    return []
  }
  const px = (twips: number): string => `${(twips / 15).toFixed(1)}px`
  const out: string[] = []
  if (box.wTwips) out.push(`width:${px(box.wTwips)}`, 'box-sizing:border-box')
  if (box.hTwips) {
    if (box.hRule === 'exact') out.push(`height:${px(box.hTwips)}`, 'overflow:hidden')
    else out.push(`min-height:${px(box.hTwips)}`)
  }
  if (box.floatSide === 'left' || box.floatSide === 'right') {
    out.push(`float:${box.floatSide}`)
    if (box.hSpaceTwips)
      out.push(`margin-${box.floatSide === 'left' ? 'right' : 'left'}:${px(box.hSpaceTwips)}`)
    if (box.vSpaceTwips) out.push(`margin-bottom:${px(box.vSpaceTwips)}`)
  }
  return out
}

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
      const write = docsHost(this.editor).copyImageToClipboard?.(dataUrl, imageMetaJson(node.attrs))
      // no bridge: keep the default HTML-only copy instead of an empty clipboard
      if (!write) return false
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
            const boxWrapper = target.closest('.doc-protected') as HTMLElement | null
            const isChart = !!boxWrapper?.classList.contains('doc-protected-chart')
            const boxEl = boxWrapper?.querySelector(
              isChart ? '.doc-chart-canvas svg' : '.doc-textbox',
            ) as HTMLElement | null
            if (!boxWrapper || !boxEl) return false
            let boxPos = -1
            view.state.doc.descendants((node, p) => {
              if (boxPos !== -1) return false
              if (node.type.name === 'docProtected' && view.nodeDOM(p) === boxWrapper) boxPos = p
              return boxPos === -1
            })
            if (boxPos === -1) return false
            const attrs = view.state.doc.nodeAt(boxPos)?.attrs
            const boxes = attrs?.textboxes as TextboxDisplay[] | null
            const chart = attrs?.chartDisplay as ChartDisplay | null
            if (!isChart && (!Array.isArray(boxes) || boxes.length !== 1)) return false
            if (isChart && !chart) return false
            event.preventDefault()
            view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, boxPos)))

            const zoomEl = document.querySelector('.doc-zoom') as HTMLElement | null
            const zoom = zoomEl ? parseFloat(getComputedStyle(zoomEl).zoom || '1') || 1 : 1
            const startRect = boxEl.getBoundingClientRect()
            const startW = isChart
              ? startRect.width / zoom
              : parseFloat(getComputedStyle(boxEl).width) || boxes![0].widthPx || 189
            const startH = isChart
              ? startRect.height / zoom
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
              boxEl.style.height = `${h}px`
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
                      widthPx: Math.round(w),
                      // the handle measures the plot SVG; heightPx spans title row + plot
                      heightPx: Math.round(h) + chartTitleRowPx(display),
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
              view.dispatch(
                view.state.tr.setNodeMarkup(boxPos, undefined, {
                  ...node.attrs,
                  textboxes: [next],
                }),
              )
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
          const zoomEl = document.querySelector('.doc-zoom') as HTMLElement | null
          const zoom = zoomEl ? parseFloat(getComputedStyle(zoomEl).zoom || '1') || 1 : 1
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

/**
 * Drag floating images and textbox shapes (wp:anchor) to update posOffset.
 * Only handles images with numeric posOffset (imageOffsetXEmu/YEmu set).
 * Inline images (no imageWrap) are auto-converted to anchor on drag start
 * with square wrap and the initial offset derived from the drag delta.
 */
/** Is the point on an actual text glyph (not just inside a text block's box)? */
function pointOnTextGlyph(x: number, y: number): boolean {
  // the standard call first; caretRangeFromPoint is WebKit's, missing from older Firefox
  const at = document.caretPositionFromPoint?.(x, y)
  const range = at ? null : document.caretRangeFromPoint?.(x, y)
  const tn = at ? at.offsetNode : range?.startContainer
  const offset = at ? at.offset : (range?.startOffset ?? 0)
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
          const wrapper = (handle ?? body ?? imgBody)!.closest(
            '.doc-protected',
          ) as HTMLElement | null
          if (!wrapper) return false

          // Find the ProseMirror node position
          let pos = -1
          view.state.doc.descendants((node, p) => {
            if (pos !== -1) return false
            if (node.type.name === 'docProtected' && view.nodeDOM(p) === wrapper) pos = p
            return pos === -1
          })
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

          const zoomEl = document.querySelector('.doc-zoom') as HTMLElement | null
          const zoom = zoomEl ? parseFloat(getComputedStyle(zoomEl).zoom || '1') || 1 : 1
          const startX = event.clientX
          const startY = event.clientY
          // Start position of the picture in its offset space (px). When the
          // attrs carry no numeric offset (fresh floats, align presets,
          // inline pictures) derive it from the rendered slot, so the drop
          // lands exactly where the user let go instead of jumping.
          const innerWrap = wrapper.querySelector('.doc-img-wrap') as HTMLElement | null
          const startVisualRect = (innerWrap ?? wrapper).getBoundingClientRect()
          const wrapperStartRect = wrapper.getBoundingClientRect()
          const anchorLocked = !!node.attrs.imageAnchorLocked
          const paragraphAnchors = isImage && !anchorLocked ? imageParagraphAnchors(view, pos) : []
          let paragraphAnchor: ImageParagraphAnchor | null = null
          const wrapMode = (node.attrs.imageWrap as string | null) ?? null
          const isSideFloat = !!wrapMode && /^(?:square|tight|through)-/.test(wrapMode)
          const imgW = innerWrap?.offsetWidth || Number(node.attrs.imageWidthPx ?? 0) || 0
          // the containing block the offsets resolve against (column width)
          let colW = wrapper.clientWidth
          if (isSideFloat && wrapper.parentElement) {
            const pcs = getComputedStyle(wrapper.parentElement)
            colW =
              wrapper.parentElement.clientWidth -
              (parseFloat(pcs.paddingLeft) || 0) -
              (parseFloat(pcs.paddingRight) || 0)
          }
          const attrX = node.attrs.imageOffsetXEmu
          const attrY = node.attrs.imageOffsetYEmu
          let startPxX: number
          if (attrX != null) {
            startPxX = Number(attrX) / EMU_PER_PX
          } else if (!wrapMode && innerWrap) {
            // inline picture: measure the visual spot inside its paragraph
            const wr = wrapper.getBoundingClientRect()
            const ir = innerWrap.getBoundingClientRect()
            startPxX = (ir.left - wr.left) / zoom
          } else {
            const posH = node.attrs.imagePosH as string | null
            const slot = wrapMode?.endsWith('-right')
              ? 'right'
              : wrapMode === 'topBottom' || posH === 'center'
                ? 'center'
                : posH === 'right'
                  ? 'right'
                  : 'left'
            startPxX =
              slot === 'center'
                ? Math.max(0, (colW - imgW) / 2)
                : slot === 'right'
                  ? Math.max(0, colW - imgW)
                  : 0
          }
          const startPxY = attrY != null ? Number(attrY) / EMU_PER_PX : 0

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
            if (isImage) {
              const clientDx = e.clientX - startX
              const clientDy = e.clientY - startY
              paragraphAnchor = pickImageParagraphAnchor(
                paragraphAnchors,
                startVisualRect.left + clientDx,
                startVisualRect.top + clientDy,
              )
              if (anchorMarker && paragraphAnchor) {
                const markerY = (paragraphAnchor.rect.top - wrapperStartRect.top) / zoom
                const markerX = (paragraphAnchor.rect.left - wrapperStartRect.left) / zoom - 32
                anchorMarker.style.transform = `translateY(${markerY.toFixed(1)}px)`
                anchorMarker.style.left = `${markerX.toFixed(1)}px`
                anchorMarker.dataset.anchorTargetPos = String(paragraphAnchor.pos)
              }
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
            const newX = Math.round((startPxX + dx) * EMU_PER_PX)
            if (isImage) {
              paragraphAnchor = pickImageParagraphAnchor(
                paragraphAnchors,
                startVisualRect.left + (e.clientX - startX),
                startVisualRect.top + (e.clientY - startY),
              )
            }
            const newY = Math.round(
              (paragraphAnchor
                ? (startVisualRect.top + (e.clientY - startY) - paragraphAnchor.rect.top) / zoom
                : startPxY + dy) * EMU_PER_PX,
            )

            const currentNode = view.state.doc.nodeAt(pos)
            if (!currentNode) return
            if (isTextbox) {
              view.dispatch(
                view.state.tr.setNodeMarkup(pos, undefined, {
                  ...currentNode.attrs,
                  imageWrap: currentNode.attrs.imageWrap ?? 'square-left',
                  imageOffsetXEmu: newX,
                  imageOffsetYEmu: newY,
                  imagePosH: null,
                  imagePosV: null,
                }),
              )
            } else {
              // pictures keep their wrap kind, but square/tight/through (and
              // fresh inline conversions) re-pick the wrap side from the drop
              // position — Word wraps text on the open side of the picture
              const prev = (currentNode.attrs.imageWrap as string | null) ?? null
              const kindMatch = prev ? /^(square|tight|through)-(?:left|right)$/.exec(prev) : null
              let nextWrap = prev ?? 'square-left'
              if (!prev || kindMatch) {
                const kind = kindMatch?.[1] ?? 'square'
                const centerX = startPxX + dx + imgW / 2
                nextWrap = `${kind}-${colW > 0 && centerX > colW / 2 ? 'right' : 'left'}`
              }
              const attrs = {
                ...currentNode.attrs,
                imageWrap: nextWrap,
                imageOffsetXEmu: newX,
                imageOffsetYEmu: newY,
                imagePosH: null,
                imagePosV: null,
              }
              if (
                paragraphAnchor &&
                !currentNode.attrs.imageAnchorLocked &&
                !currentNode.attrs.blockRevision
              ) {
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
          }

          window.addEventListener('mousemove', onMove)
          window.addEventListener('mouseup', onUp)
          return true
        },
      },
    },
  })
}
