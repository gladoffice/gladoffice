// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { ChartDisplay, DiagramDisplay, TextboxDisplay } from '@gladoffice/docx-engine'
import { renderChartSpec, renderTextboxSpec } from '../protected-render'
import { quarterTurnInsetPx } from '../image-rotation'
import type { DomSpec } from './block-attrs'
import { EMU_PER_PX } from './pictures'
import { curveAsBand, shapeOutline, type DrawnShape } from '@gladoffice/diagram-core'

const clipOf = (s: Partial<DrawnShape>): string | undefined => {
  const outline = shapeOutline(s)
  return outline
    ? `polygon(${outline.map(([x, y]) => `${+((s.flipH ? 1 - x : x) * 100).toFixed(1)}% ${+(y * 100).toFixed(1)}%`).join(',')})`
    : undefined
}

const fillOf = (hex: string, alpha?: number): string =>
  alpha === undefined
    ? `#${hex}`
    : `rgba(${parseInt(hex.slice(0, 2), 16)},${parseInt(hex.slice(2, 4), 16)},${parseInt(hex.slice(4, 6), 16)},${alpha})`

/**
 * SmartArt / drawing-canvas display: absolutely positioned shapes (picture
 * fills, solid fills, centered texts) at the parse-resolved geometry. All
 * colors are document data (theme-resolved at parse), hence inline. Canvas
 * displays (lockedCanvas) keep raw-size text overflowing the scaled child
 * boxes instead of clipping, like LO renders them.
 */
export function diagramSpecOf(diagram: DiagramDisplay): DomSpec {
  const shapeSpecs: DomSpec[] = diagram.shapes.map(
    (shape: DiagramDisplay['shapes'][number] & Partial<DrawnShape>) => {
      const s = curveAsBand(shape)
      // connectors (prst=line, zero cx or cy) render as solid rules along the axis
      if (s.lnHex && (s.wPx <= 0 || s.hPx <= 0)) {
        const w = Math.max(1, s.lnWPx ?? 1)
        const style = (
          s.hPx <= 0
            ? [
                `left:${s.xPx}px`,
                `top:${(s.yPx - w / 2).toFixed(1)}px`,
                `width:${s.wPx}px`,
                `height:${w}px`,
              ]
            : [
                `left:${(s.xPx - w / 2).toFixed(1)}px`,
                `top:${s.yPx}px`,
                `width:${w}px`,
                `height:${s.hPx}px`,
              ]
        )
          .concat(`background:#${s.lnHex}`)
          .join(';')
        return ['span', { class: 'doc-diagram-shape', style }] as DomSpec
      }
      if (s.prst === 'line' && s.lnHex) {
        const w = Math.max(1, s.lnWPx ?? 1)
        const dx = s.flipH ? -s.wPx : s.wPx
        const style =
          `left:${s.flipH ? s.xPx + s.wPx : s.xPx}px;top:${(s.yPx - w / 2).toFixed(1)}px;` +
          `width:${Math.hypot(s.wPx, s.hPx).toFixed(1)}px;height:${w}px;background:#${s.lnHex};` +
          `transform-origin:0 50%;transform:rotate(${((Math.atan2(s.hPx, dx) * 180) / Math.PI).toFixed(2)}deg)`
        return ['span', { class: 'doc-diagram-shape', style }] as DomSpec
      }
      const radius =
        s.prst === 'ellipse' || s.prst === 'circle'
          ? '50%'
          : s.prst === 'roundRect'
            ? `${Math.round(Math.min(s.wPx, s.hPx) * 0.12)}px`
            : s.prst === 'flowChartTerminator'
              ? `${Math.min(s.wPx, s.hPx) / 2}px`
              : '0'
      const align = s.align ?? s.paras?.[0]?.align
      const style = [
        `left:${s.xPx}px`,
        `top:${s.yPx}px`,
        `width:${s.wPx}px`,
        `height:${s.hPx}px`,
        `border-radius:${radius}`,
        s.fillHex ? `background:${fillOf(s.fillHex, s.fillAlpha)}` : '',
        clipOf(s) ? `clip-path:${clipOf(s)}` : '',
        align === 'left' || align === 'right' ? `text-align:${align};justify-content:${align}` : '',
        s.lnHex && !clipOf(s)
          ? `border:${Math.max(1, s.lnWPx ?? 1)}px solid #${s.lnHex};box-sizing:border-box`
          : '',
        s.rotDeg ? `transform:rotate(${s.rotDeg}deg)` : '',
        s.fontSizePt ? `font-size:${s.fontSizePt}pt` : '',
        s.textColorHex ? `color:#${s.textColorHex}` : '',
      ]
        .filter(Boolean)
        .join(';')
      const kids: DomSpec[] = []
      if (s.imageDataUrl) {
        let imgStyle = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover'
        if (s.fillRect) {
          const sw = s.wPx * (1 - s.fillRect.l - s.fillRect.r)
          const sh = s.hPx * (1 - s.fillRect.t - s.fillRect.b)
          imgStyle =
            `position:absolute;left:${(s.fillRect.l * s.wPx).toFixed(1)}px;` +
            `top:${(s.fillRect.t * s.hPx).toFixed(1)}px;` +
            `width:${sw.toFixed(1)}px;height:${sh.toFixed(1)}px;max-width:none`
        }
        kids.push(['img', { src: s.imageDataUrl, class: 'doc-diagram-img', style: imgStyle }])
      }
      if (s.texts?.length) {
        // Word turns a right-to-left diagram's arrows half round and their text back
        const turn = s.textBox ? (s.textBox.rotDeg ?? 0) - (s.rotDeg ?? 0) : 0
        const text: Record<string, string> = { class: 'doc-diagram-text' }
        if (turn) text.style = `transform:rotate(${turn}deg)`
        const lines: DomSpec[] | undefined = s.paras?.some((p) => p.rtl)
          ? s.paras.map((p) => [
              'span',
              { style: `display:block${p.rtl ? ';direction:rtl' : ''}` },
              // an empty block would have no height
              p.text || '\u00a0',
            ])
          : undefined
        kids.push(['span', text, ...(lines ?? [s.texts.join('\n')])])
      }
      // our own diagrams name their nodes: a click picks one for the node panel
      const node: Record<string, string> = s.nodeId ? { 'data-node-id': s.nodeId } : {}
      return ['span', { class: 'doc-diagram-shape', style, ...node }, ...kids]
    },
  )
  const spanStyle = [
    `width:${diagram.widthPx}px`,
    `height:${diagram.heightPx}px`,
    diagram.floating
      ? `position:absolute;left:${((diagram.offsetXEmu ?? 0) / EMU_PER_PX).toFixed(1)}px;` +
        `top:${((diagram.offsetYEmu ?? 0) / EMU_PER_PX).toFixed(1)}px`
      : '',
  ]
    .filter(Boolean)
    .join(';')
  return [
    'span',
    {
      class: `doc-diagram${diagram.canvas ? ' doc-diagram-canvas' : ''}`,
      style: spanStyle,
    },
    ...shapeSpecs,
  ]
}

/** in-column wrapSquare box in a floated carrier (the box's own style is
 *  rewritten by autogrow): the column-edge margin keeps Word's horizontal
 *  position (negative when the box protrudes), the text-side margin is the
 *  anchor's clearance; a paragraph-relative offset below the anchor top starts
 *  the float (and its exclusion) there — above it Word would clamp the box
 *  onto the page, which the flow cannot express */
export function sideWrappedBoxSpec(box: TextboxDisplay, inText?: boolean): DomSpec {
  return sideWrappedDrawingSpec(box, renderTextboxSpec(box), inText)
}

/** an anchored chart over its paragraph's text (wrapNone) at its anchor offsets */
export function anchoredChartSpec(chart: ChartDisplay): DomSpec {
  const spec = renderChartSpec(chart)
  if (!chart.floating) return spec
  const px = (emu: number | undefined) => `${((emu ?? 0) / EMU_PER_PX).toFixed(1)}px`
  return [
    'div',
    {
      class: 'doc-chart-anchored',
      style: `position:absolute;left:${px(chart.offsetXEmu)};top:${px(chart.offsetYEmu)}`,
    },
    spec,
  ]
}

/** a square-wrapped box, SmartArt or chart floated to its column side beside the text */
export function sideWrappedDrawingSpec(
  box: Pick<TextboxDisplay, 'offsetYEmu' | 'wrapSide' | 'wrapEdgePx' | 'wrapGapPx'>,
  content: DomSpec,
  inText = false,
): DomSpec {
  const px = (v: number) => `${v.toFixed(1)}px`
  const top = px(Math.max(0, (box.offsetYEmu ?? 0) / EMU_PER_PX))
  // among the words it floats inside the paragraph's indents, measured by run-picture-move.ts
  const indent = `var(--pic-ind${box.wrapSide === 'right' ? '-r' : ''},0px)`
  const edge = inText ? `calc(${px(box.wrapEdgePx ?? 0)} - ${indent})` : px(box.wrapEdgePx ?? 0)
  const gap = px(box.wrapGapPx ?? 12)
  const margin = box.wrapSide === 'right' ? `${top} ${edge} 0 ${gap}` : `${top} ${gap} 0 ${edge}`
  // a float excludes its whole margin box: the lines above the offset box stay full width
  const shape = top === '0.0px' ? '' : `;shape-outside:inset(${top} 0 0 0)`
  return [
    'div',
    { class: 'doc-textbox-side', style: `float:${box.wrapSide};margin:${margin}${shape}` },
    content,
  ]
}

/**
 * Page-relative wrapTopAndBottom box over the body: a column-wide float that
 * pagination pushes down to the box's page Y (--tblp-dy, like a page-anchored
 * w:tblpPr table). Body text keeps the full width above it (the shape starts at
 * the box) and resumes below it, wherever on the page the anchor sits (Word).
 * A negative shift hangs the box above its anchor line: the margin box then
 * covers only the part below that line, which is what the text must clear.
 */
// Padding carries the downward shift because WebKit omits the float's top margin
// when placing shape-outside. The shape excludes text only from the band itself.
export const BAND_SHIFT_CSS =
  'padding-top:max(0px,var(--tblp-dy,0px));' +
  'margin-top:min(0px,var(--tblp-dy,0px));' +
  'shape-outside:inset(max(0px,var(--tblp-dy,0px)) 0 0 0)'
export const PAGE_BAND_FLOAT_CSS = `float:left;width:100%;${BAND_SHIFT_CSS}`

export function pageBandBoxSpec(box: TextboxDisplay): DomSpec {
  // the box's X rides a variable: the textbox node view rewrites the box's own
  // style attribute (geometry) after mounting
  const x = (box.offsetXEmu ?? 0) / EMU_PER_PX
  return [
    'div',
    {
      class: 'doc-textbox-band',
      style: PAGE_BAND_FLOAT_CSS + (Math.abs(x) >= 0.05 ? `;--band-x:${x.toFixed(1)}px` : ''),
    },
    renderTextboxSpec(box),
  ]
}

/** wrapTopAndBottom band bottom (px) for a box at the given (live) height */
export function textboxBandBottom(box: TextboxDisplay, height = box.heightPx): number {
  if (box.bandTopPx !== undefined && height !== undefined) {
    // a quarter-turned box turns about its centre: its visual band is the
    // swapped extent, sticking out (w-h)/2 above and below the layout box
    return box.bandTopPx + height + quarterTurnInsetPx(box.widthPx ?? 0, height, box.rotDeg)
  }
  return box.bandBottomPx ?? 0
}

/** wrapTopAndBottom band top (px), lifted by the quarter-turn overhang */
export function textboxBandTop(box: TextboxDisplay, height = box.heightPx): number {
  return (box.bandTopPx ?? 0) - quarterTurnInsetPx(box.widthPx ?? 0, height ?? 0, box.rotDeg)
}

/**
 * A floating picture's X, block or run, as CSS from its column (docs-picture-tab-ui.md): `at`
 * for a left edge, `shift` what a right edge's inset adds. The page's edge is measured for a
 * run picture (run-picture-move.ts), and `indent` is what its paragraph's box starts in by.
 */
export function pictureX(relH: unknown, indent = '') {
  const back =
    (relH === 'page' ? ' - var(--pic-page,var(--doc-margin-left,0px))' : '') +
    (indent && ` - ${indent}`)
  return {
    at: (x: number) => (back ? `calc(${x.toFixed(1)}px${back})` : `${x.toFixed(1)}px`),
    shift: back.replaceAll(' - ', ' + '),
  }
}

/** narrowest column gap beside a float that Word still fills with text (px) */
const MIN_WRAP_SLIVER_PX = 36

/**
 * Word never wraps text into a sliver narrower than a word; CSS break-word
 * shatters it one character per line instead. When a freely positioned float
 * (posOffset X) leaves such a sliver, hand it to the float's margin so text
 * flows above/below (Word behavior). The right-side sliver is only known at
 * layout time ((100% - x - w)), hence the clamp step function: it consumes
 * the whole sliver when below the threshold, else keeps the wrap distance.
 */
export function wrapSliverGuardCss(
  wrap: string,
  txPx: number,
  wPx: number,
  distRightPx: number | null,
  /** run images carry the guard on the unrotated img box; the block wrapper already shrink-wraps the turned picture */
  quarterTurnInsetPx = 0,
  /** ' + <length>…' when `txPx` counts from left of the box's start, such as the page edge
   *  (a left float's guard) */
  pageX = '',
): string | null {
  if (!(wPx > 0)) return null
  if (wrap.endsWith('-right')) {
    // the margin pins the box, which starts the inset before the visual edge
    return txPx > 0 && txPx < MIN_WRAP_SLIVER_PX
      ? `margin-left:${(txPx - quarterTurnInsetPx).toFixed(1)}px`
      : null
  }
  if (!wrap.endsWith('-left')) return null
  const keep = ((distRightPx && distRightPx > 0 ? distRightPx : 12) - quarterTurnInsetPx).toFixed(1)
  const avail = `100% - ${(txPx + wPx).toFixed(1)}px${pageX}`
  return (
    `margin-right:clamp(${keep}px, (${MIN_WRAP_SLIVER_PX}px - (${avail})) * 999, ` +
    `max(${keep}px, ${avail}))`
  )
}
