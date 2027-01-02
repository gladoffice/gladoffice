// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import {
  hfDrawingImage,
  type HfImage,
  type HfParagraph,
  type HfTextBox,
  type SectionSettings,
  type WordArtPaint,
} from '@gladoffice/docx-engine'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { hexAlphaCss } from '../text-color'

/** page (paper) geometry a floating header image positions against, px */
export interface HfFloatBox {
  pageW: number
  pageH: number
  marginLeft: number
  marginRight: number
  /** effective top margin after header push-down (mirrors the strip layout) */
  marginTop: number
  marginBottom: number
  /** header strip top (w:headerDist, px): origin of paragraph-relative vertical offsets */
  headerDist: number
  /** footer images: the footer strip top (page bottom - footerDist - strip height) replaces headerDist as that origin */
  paraOriginY?: number
  /** raw sectPr top margin (px, before push-down): origin wrapped margin-relative images reserve from */
  sectMarginTop: number
  /** raw sectPr bottom margin (px, before footer push-up): the bottomMargin band; absent = marginBottom */
  sectMarginBottom?: number
  /** left edge of this page on the shared canvas paper (differing-width documents center narrower pages) */
  paperX?: number
  /** inset of the lead host's content box from the paper edge (the canvas padding: the first section's odd-page left margin); absent = marginLeft */
  hostLeft?: number
}

/**
 * Position of a floating header image in page coordinates (px from the page's
 * top-left corner), with the translate that resolves center/right/bottom
 * anchors without knowing the image's natural size. wp:posOffset offsets win;
 * alignment fields reproduce the legacy VML placement (margin-box corners).
 */
export function hfFloatPagePos(
  img: HfImage | HfTextBox,
  box: HfFloatBox,
): { x: number; y: number; translateX: 0 | -50 | -100; translateY: 0 | -50 | -100 } {
  // horizontal band the offset/alignment measures in (relativeFrom)
  const [bandL, bandR]: [number, number] =
    img.posHRel === 'page'
      ? [0, box.pageW]
      : img.posHRel === 'leftMargin'
        ? [0, box.marginLeft]
        : img.posHRel === 'rightMargin'
          ? [box.pageW - box.marginRight, box.pageW]
          : [box.marginLeft, box.pageW - box.marginRight]
  let x: number
  let translateX: 0 | -50 | -100 = 0
  if (img.posXPx != null) {
    x = bandL + img.posXPx
  } else if (img.posH === 'center') {
    // legacy VML entries carry no rel and keep the page center
    x = img.posHRel ? (bandL + bandR) / 2 : box.pageW / 2
    translateX = -50
  } else if (img.posH === 'right') {
    x = bandR
    translateX = -100
  } else {
    x = bandL
  }
  const vRel = img.posVRel
  const [bandT, bandB]: [number, number] =
    vRel === 'page'
      ? [0, box.pageH]
      : vRel === 'topMargin'
        ? [0, box.sectMarginTop]
        : vRel === 'bottomMargin'
          ? [box.pageH - (box.sectMarginBottom ?? box.marginBottom), box.pageH]
          : [box.marginTop, box.pageH - box.marginBottom]
  let y: number
  let translateY: 0 | -50 | -100 = 0
  if (img.posYPx != null) {
    // paragraph/margin-rel wrapped images use the same origins the body
    // push-down estimate measures from (header strip top / raw sectPr margin),
    // so the image never chases the pushed-down margin; watermarks keep the
    // effective margin
    const wrapped = img.wrap && img.wrap !== 'none' && !img.behind
    y =
      vRel === 'paragraph'
        ? (box.paraOriginY ?? box.headerDist) + img.posYPx
        : vRel === 'margin' && wrapped
          ? box.sectMarginTop + img.posYPx
          : bandT + img.posYPx
  } else if (img.posV === 'center') {
    y = vRel && vRel !== 'paragraph' ? (bandT + bandB) / 2 : box.pageH / 2
    translateY = -50
  } else if (img.posV === 'bottom') {
    y = bandB
    translateY = -100
  } else {
    y = bandT
  }
  return { x, y, translateX, translateY }
}

/**
 * Floating header image (picture watermark) for the canvas print view, drawn
 * once per page behind the body text (z-index -1; .view-print .doc-page
 * isolates). host 'gap': anchored in a page gap, whose bottom edge sits
 * marginTop above the next page's content. host 'lead': anchored in the
 * zero-height first-page widget at the content-box origin.
 */

/**
 * v:imagedata gain/blacklevel as a CSS filter chain. Measured against Word's
 * rendering of its washout preset (gain 0.3, blacklevel 0.35): black maps to
 * 0.805 and everything above 1 - blacklevel is white, i.e. brightness adds
 * blacklevel first (clamped at white), then gain scales the distance from
 * white: out = 1 - gain * (1 - min(1, in + blacklevel)).
 * brightness(1/(1-b)) is that clamped add; invert-brightness-invert the scale.
 */
export function hfWashoutFilter(w: NonNullable<HfImage['washout']>): string {
  const b = Math.max(0, Math.min(0.99, w.blackLevel))
  const g = Math.max(0, Math.min(1, w.gain))
  const r = (v: number) => Math.round(v * 1000) / 1000
  return `brightness(${r(1 / (1 - b))}) invert(1) brightness(${r(g * (1 - b))}) invert(1)`
}

/** CSS transform of a floating header/footer shape: anchor translate, then the VML rotation about the box center */
export function hfFloatTransform(
  img: Pick<HfImage, 'rotationDeg'>,
  p: { translateX: number; translateY: number },
): string | undefined {
  const parts: string[] = []
  if (p.translateX || p.translateY) parts.push(`translate(${p.translateX}%, ${p.translateY}%)`)
  if (img.rotationDeg) parts.push(`rotate(${img.rotationDeg}deg)`)
  return parts.length > 0 ? parts.join(' ') : undefined
}

let inkCtx: CanvasRenderingContext2D | null | undefined

/** a document colour as an SVG paint: hex only, anything else falls back */
const svgHex = (hex: string | undefined, fallback: string): string =>
  /^[0-9a-fA-F]{6}$/.test(hex ?? '') ? `#${hex}` : fallback

/**
 * WordArt string stretched onto a w x h box as Word draws a watermark: the font size is the
 * box's height with the descent at its foot, the advance width its width. With textpath
 * trim, or small letters (Word's rule for those is not known), the glyph ink box is scaled
 * to the box instead. Attributes of the <svg> and its <text>; null when the environment cannot measure text.
 */
export function wordArtSvgParts(
  wa: WordArtPaint,
  w: number,
  h: number,
): { svg: Record<string, string>; text: Record<string, string> } | null {
  if (w <= 0 || h <= 0) return null
  if (inkCtx === undefined) inkCtx = document.createElement('canvas').getContext('2d')
  if (!inkCtx || typeof inkCtx.measureText !== 'function') return null
  const family = wa.fontFamily ? `"${wa.fontFamily.replace(/"/g, '')}", sans-serif` : 'sans-serif'
  const weight = wa.bold ? 'bold' : 'normal'
  const styleKw = wa.italic ? 'italic' : 'normal'
  inkCtx.font = `${styleKw} ${weight} 100px ${family}`
  const m = inkCtx.measureText(wa.text)
  const ink = wa.trim || wa.text !== wa.text.toUpperCase()
  const left = ink ? (m.actualBoundingBoxLeft ?? 0) : 0
  const textW = ink ? left + (m.actualBoundingBoxRight ?? m.width) : m.width
  const ascent = ink ? (m.actualBoundingBoxAscent ?? 0) : 100 - (m.fontBoundingBoxDescent ?? 25)
  const textH = ink ? ascent + (m.actualBoundingBoxDescent ?? 0) : 100
  if (!(textW > 0) || !(textH > 0)) return null
  const r = (v: number) => Math.round(v * 1000) / 1000
  return {
    svg: { width: String(w), height: String(h), viewBox: `0 0 ${w} ${h}` },
    text: {
      transform: `scale(${r(w / textW)} ${r(h / textH)}) translate(${r(left)} ${r(ascent)})`,
      'font-family': family,
      'font-size': '100',
      'font-weight': weight,
      'font-style': styleKw,
      fill: svgHex(wa.colorHex, '#c0c0c0'),
      'fill-opacity': String(Math.max(0, Math.min(1, Number(wa.opacity) || 0))),
      // the VML outline keeps its page width whatever the stretch
      ...(wa.strokeHex
        ? {
            stroke: svgHex(wa.strokeHex, '#000000'),
            'stroke-width': String(Math.max(0, Number(wa.strokeWidthPx) || 1)),
            'vector-effect': 'non-scaling-stroke',
          }
        : {}),
      'xml:space': 'preserve',
    },
  }
}

/** WordArt watermark as inline SVG markup (wordArtSvgParts); empty when text cannot be measured */
export function wordArtSvgMarkup(img: HfImage): string {
  const wa = img.wordArt
  const parts = wa ? wordArtSvgParts(wa, img.widthPx ?? 0, img.heightPx ?? 0) : null
  if (!wa || !parts) return ''
  const attrs = (a: Record<string, string>) =>
    Object.entries(a)
      .map(([k, v]) => ` ${k}="${escapeMarkup(v)}"`)
      .join('')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg"${attrs(parts.svg)}>` +
    `<text${attrs(parts.text)}>${escapeMarkup(wa.text)}</text></svg>`
  )
}

/** <img> for a header/footer picture; an a:srcRect crop becomes an
 *  overflow-hidden window over a scaled and offset image (body-path technique) */
export function hfImgNode(img: {
  dataUrl: string
  widthPx?: number
  heightPx?: number
  crop?: HfImage['crop']
}): HTMLElement {
  const im = document.createElement('img')
  im.src = img.dataUrl
  im.alt = ''
  im.draggable = false
  const c = img.crop
  if (c && img.widthPx && img.heightPx) {
    const span = (a: number, b: number) => Math.max(0.01, 1 - a - b)
    const sw = img.widthPx / span(c.l, c.r)
    const sh = img.heightPx / span(c.t, c.b)
    const win = document.createElement('span')
    win.style.display = 'inline-block'
    win.style.overflow = 'hidden'
    win.style.width = `${img.widthPx}px`
    win.style.height = `${img.heightPx}px`
    im.style.cssText =
      `position:absolute;left:${(-c.l * sw).toFixed(1)}px;top:${(-c.t * sh).toFixed(1)}px;` +
      `width:${sw.toFixed(1)}px;height:${sh.toFixed(1)}px;max-width:none`
    // the window anchors the absolute img even when the caller's class does
    // not position the wrapper itself
    win.style.position = 'relative'
    win.append(im)
    return win
  }
  if (img.widthPx) im.style.width = `${img.widthPx}px`
  if (img.heightPx) im.style.height = `${img.heightPx}px`
  return im
}

export function makeHfFloatImgEl(img: HfImage, box: HfFloatBox, host: 'gap' | 'lead'): HTMLElement {
  let el: HTMLElement
  if (img.wordArt) {
    el = document.createElement('span')
    el.innerHTML = trustedHtml(wordArtSvgMarkup(img))
  } else {
    el = hfImgNode(img)
  }
  el.className = 'page-hf-float-img'
  if (!img.behind) el.style.zIndex = '1'
  // a crop wrapper carries an inline position:relative for the strip hosts;
  // the float path must stay absolute (inline style beats the class)
  el.style.position = 'absolute'
  const p = hfFloatPagePos(img, box)
  const paperX = (box.paperX ?? 0) + p.x
  if (host === 'gap') {
    el.style.left = `${paperX}px`
    // alignGapHfStrips re-anchors it to the paper: gap boxes don't start at the paper edge
    el.dataset.paperX = paperX.toFixed(1)
    el.style.top = `calc(100% + ${p.y - box.marginTop}px)`
  } else {
    el.style.left = `${paperX - (box.hostLeft ?? box.marginLeft)}px`
    el.style.top = `${p.y - box.marginTop}px`
  }
  const transform = hfFloatTransform(img, p)
  if (transform) el.style.transform = transform
  if (img.widthPx) el.style.width = `${img.widthPx}px`
  if (img.heightPx) el.style.height = `${img.heightPx}px`
  if (img.washout) el.style.filter = hfWashoutFilter(img.washout)
  return el
}

/** page geometry (px) a strip's floating textboxes position against */
export interface HfStripGeom {
  pageW: number
  pageH: number
  marginLeft: number
  marginRight: number
  /** raw sectPr margins: origins of margin-relative offsets */
  marginTop: number
  marginBottom: number
  /** where the header strip's top edge sits on the page (w:headerDist unless the strip is pinned higher) */
  headerStripTop: number
  /** w:footerDist: the footer strip's bottom edge sits this far above the page bottom */
  footerDist: number
  /** page x of the strip's left edge; absent = the left margin (a centered strip on unequal side margins sits elsewhere) */
  stripLeft?: number
}

export function hfStripGeom(set: SectionSettings): HfStripGeom {
  const px = (twips: number) => (twips / 1440) * 96
  return {
    pageW: px(set.pageWidth),
    pageH: px(set.pageHeight),
    marginLeft: px(set.marginLeft),
    marginRight: px(set.marginRight),
    marginTop: px(set.marginTop),
    marginBottom: px(set.marginBottom),
    headerStripTop: px(set.headerDist ?? 720),
    footerDist: px(set.footerDist ?? 720),
  }
}

/** Word's textbox text insets (0.1in / 0.05in) when bodyPr declares none */
const TEXTBOX_INSETS_PX: [number, number, number, number] = [9.6, 4.8, 9.6, 4.8]

/**
 * Strip-relative placement of a floating textbox (the strip starts at the left
 * margin; a header strip's top edge is headerStripTop, a footer strip's bottom
 * edge is footerDist above the page bottom). null = no usable anchor position,
 * the box's paragraphs stack in the strip flow instead.
 */
export function hfTextBoxStyle(
  box: HfTextBox,
  kind: 'header' | 'footer',
  geom: HfStripGeom,
): Record<string, string> | null {
  if (box.posXPx == null && box.posYPx == null && !box.posH && !box.posV) return null
  const pos = hfFloatPagePos(box, {
    pageW: geom.pageW,
    pageH: geom.pageH,
    marginLeft: geom.marginLeft,
    marginRight: geom.marginRight,
    marginTop: geom.marginTop,
    marginBottom: geom.marginBottom,
    headerDist: geom.headerStripTop,
    sectMarginTop: geom.marginTop,
    sectMarginBottom: geom.marginBottom,
  })
  const w = box.widthPx
  const h = box.heightPx
  let x = pos.x + (w != null ? (w * pos.translateX) / 100 : 0)
  // Word keeps anchored objects on the paper: a box past the right edge is pulled back in
  if (w != null) x = Math.max(0, Math.min(x, geom.pageW - w))
  const y = pos.y + (h != null ? (h * pos.translateY) / 100 : 0)
  const [l, t, r, b] = box.insets ?? TEXTBOX_INSETS_PX
  const style: Record<string, string> = {
    left: `${x - (geom.stripLeft ?? geom.marginLeft)}px`,
    padding: `${t}px ${r}px ${b}px ${l}px`,
  }
  const tx: number = w == null ? pos.translateX : 0
  let ty: number = h == null ? pos.translateY : 0
  const paraRel = box.posVRel === 'paragraph'
  if (paraRel && box.posYPx == null && (box.posV === 'center' || box.posV === 'bottom')) {
    // aligned to the anchor paragraph's box (the host: that paragraph, else the strip)
    style.top = box.posV === 'center' ? '50%' : '100%'
    ty = box.posV === 'center' ? -50 : -100
  } else if (paraRel && box.posYPx != null && (kind === 'footer' || box.anchorPara != null)) {
    // paragraph-relative offsets measure from the host's top: the anchor
    // paragraph when the box shares one, else the strip itself
    style.top = `${box.posYPx}px`
  } else if (kind === 'footer') {
    // pinned by its bottom edge: an auto-height box grows upward, so the
    // anchor point (top / center / bottom of the box) is restored by
    // shifting it down by the rest of its height
    style.bottom = `${geom.pageH - geom.footerDist - (y + (h ?? 0))}px`
    if (h == null) ty = 100 + pos.translateY
  } else {
    style.top = `${y - geom.headerStripTop}px`
  }
  if (w != null) style.width = `${w}px`
  if (h != null) {
    style.height = `${h}px`
    // Word clips a fixed-size box's overflow (a wrapped tail past the declared height is not drawn)
    if (!box.autofit) style.overflow = 'hidden'
  }
  const turns = [
    ...(tx || ty ? [`translate(${tx}%, ${ty}%)`] : []),
    ...(box.rotDeg ? [`rotate(${box.rotDeg}deg)`] : []),
  ]
  if (turns.length) style.transform = turns.join(' ')
  if (box.fill) style.backgroundColor = hexAlphaCss(box.fill, box.fillAlpha)
  if (box.borderColor) {
    const line = box.borderWidthPx ?? 1
    style.border = `${line}px solid #${box.borderColor}`
    // the insets count from the shape's edge, not from its outline
    style.padding = [t, r, b, l].map((inset) => `${Math.max(0, inset - line)}px`).join(' ')
  }
  if (box.prst === 'ellipse') style.borderRadius = '50%'
  // Word rounds a sixth of the shorter side
  else if (box.prst) style.borderRadius = `${Math.min(w ?? 0, h ?? w ?? 0) / 6}px`
  if (box.vAlign === 'center') style.justifyContent = 'center'
  else if (box.vAlign === 'bottom') style.justifyContent = 'flex-end'
  // behindDoc: under the body text (a strip hosting boxes forms no stacking context)
  if (box.behind) style.zIndex = '-1'
  return style
}

/** floating image whose paragraph-relative offset hangs off a strip row (cell-anchored logos) */
export function hfImageHangsOnPara(img: HfImage): boolean {
  return (
    !!img.floating && img.anchorPara != null && img.posVRel === 'paragraph' && img.posYPx != null
  )
}

/** the floating pictures of a strip's picture lines (`HfParagraph.anchors`), off their paragraph */
export const hfParaAnchorImages = (paras: readonly HfParagraph[]): HfImage[] =>
  paras.flatMap((p, i) =>
    (p.anchors ?? []).flatMap(({ image }) =>
      image?.dataUrl ? [{ ...hfDrawingImage(image.xml!, image.dataUrl), anchorPara: i }] : [],
    ),
  )

/** placement of such an image inside its (position: relative) anchor row */
export function hfAnchoredImgStyle(img: HfImage, geom?: HfStripGeom): Record<string, string> {
  const style: Record<string, string> = { position: 'absolute', top: `${img.posYPx ?? 0}px` }
  if (geom) {
    const pos = hfFloatPagePos(img, {
      pageW: geom.pageW,
      pageH: geom.pageH,
      marginLeft: geom.marginLeft,
      marginRight: geom.marginRight,
      marginTop: geom.marginTop,
      marginBottom: geom.marginBottom,
      headerDist: geom.headerStripTop,
      sectMarginTop: geom.marginTop,
      sectMarginBottom: geom.marginBottom,
    })
    style.left = `${pos.x - (geom.stripLeft ?? geom.marginLeft)}px`
    if (pos.translateX) style.transform = `translateX(${pos.translateX}%)`
  } else style.left = `${img.posXPx ?? 0}px`
  if (img.widthPx) style.width = `${img.widthPx}px`
  if (img.heightPx) style.height = `${img.heightPx}px`
  if (img.behind) style.zIndex = '-1'
  return style
}

/** paragraph element a box hangs off (paragraph-relative offsets), else null = the strip hosts it */
export function hfBoxAnchorEl<T>(box: HfTextBox, paraEls: T[]): T | null {
  return box.posVRel === 'paragraph' && box.anchorPara != null
    ? (paraEls[box.anchorPara] ?? null)
    : null
}

/** host classes: wrap="none" boxes keep their paragraphs on one line (the
 *  paragraphs' own pre-wrap would otherwise override a host-level nowrap) */
export function hfTextBoxClass(box: HfTextBox): string {
  return box.nowrap ? 'page-hf-textbox page-hf-nowrap' : 'page-hf-textbox'
}
