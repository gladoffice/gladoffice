// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { cleanModel3d, type DocModel3d } from '../../model3d/picture'
import { Node } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { cssFontFamily, cssGridSpacingPt, isCjkFontName } from '../../line-metrics'
import { htmlInert } from '../html-inert'
import { t } from '../../i18n/locale'
import type {
  ChartDisplay,
  DiagramDisplay,
  FieldDisplay,
  FormulaDisplay,
  ImageEffects,
  NewChart,
  Run,
  StrayIndent,
  TableModel,
  TextboxDisplay,
} from '@gladoffice/docx-engine'
import type { ListItemRef } from '../numbering'
import {
  drawChartSvg,
  renderChartSpec,
  renderFieldSpec,
  renderFormulaSpec,
  renderTableSpec,
  renderTextboxSpec,
  runSpanSpecs,
  wireChartEditing,
} from '../protected-render'
import { svgPictureSrc } from '../svg-picture'
import {
  foldQuarterTurnMargins,
  pictureTransformFns,
  quarterTurnInsetPx,
  quarterTurnMarginCss,
} from '../image-rotation'
import type { DomSpec } from './block-attrs'
import { strayLineCss, strayTabCss, anchorLineSpec } from './list-numbering'
import {
  svgPictureOfMeta,
  persistableImage,
  pictureFilterCss,
  imageMetaJson,
  imageResizePlugin,
  EMU_PER_PX,
  floatingObjectDragPlugin,
} from './pictures'
import {
  buildProtectedDom,
  pasteIntoField,
  EDITABLE_PROTECTED_SELECTOR,
  wireProtectedInteractionMode,
  wireTableEditing,
  wireFieldEditing,
  wireFormulaLatexEdit,
  wireFormulaEditing,
  attrsEqualExcept,
  mountTextboxEditors,
} from './protected-editing'

export const DocProtected = Node.create({
  name: 'docProtected',
  group: 'block',
  atom: true,
  // Editable descendants switch this off on pointer-down; the explicit handle
  // switches it back on for whole-object movement.
  draggable: true,
  selectable: true,
  addAttributes() {
    // Pasted HTML never fills these: parseHTML below rebuilds a copied picture from its
    // image and size, and every other payload (XML, revisions, indexes) stays default.
    return htmlInert({
      docxIndex: { default: null as number | null },
      blockRevision: { default: null as Record<string, string> | null },
      blockType: { default: 'passthrough' },
      /** w:pStyle of field/TOC paragraphs: doc style CSS (spacing/line-height) targets data-style */
      styleId: { default: null as string | null },
      label: { default: '' },
      previewText: { default: '' },
      imageDataUrl: { default: null as string | null },
      /** an SVG picture's SVG (base64 data URL); imageDataUrl is its PNG fallback (docs-insert-ui.md, SVG pictures) */
      imageSvg: { default: null as string | null },
      oleProgId: { default: null as string | null },
      /** display size in CSS px (blockType === 'image'), editable via drag handles */
      imageWidthPx: { default: null as number | null },
      imageHeightPx: { default: null as number | null },
      /** source crop (a:srcRect) fractions, display-only */
      imageCrop: { default: null as { l: number; t: number; r: number; b: number } | null },
      /** a:lum / a:grayscl / a:biLevel recolor, display-only */
      imageEffects: { default: null as ImageEffects | null },
      /** fill placement (a:fillRect) fractions (negative = bleed), display-only */
      imageFillRect: { default: null as { l: number; t: number; r: number; b: number } | null },
      imageLeadingText: { default: null as string | null },
      imageLeadingFont: { default: null as string | null },
      imageLeadingExplicitSpaceWidthPx: { default: null as number | null },
      imageLeadingImplicitSpaceCount: { default: null as number | null },
      imageParagraphIndentLeft: { default: null as number | null },
      imageParagraphIndentRight: { default: null as number | null },
      imageParagraphIndentFirstLine: { default: null as number | null },
      imageParagraphSpaceBefore: { default: null as number | null },
      imageParagraphSpaceAfter: { default: null as number | null },
      imageEffectExtentTopPx: { default: null as number | null },
      imageEffectExtentBottomPx: { default: null as number | null },
      /** paragraph alignment of the image (w:jc) */
      imageAlign: { default: null as string | null },
      imageWrap: { default: null as string | null },
      /** side wrap with no room for text beside (floating table): band at the offset */
      imageBand: { default: false },
      imageWrapDistTopEmu: { default: null as number | null },
      imageWrapDistBottomEmu: { default: null as number | null },
      imageWrapDistLeftEmu: { default: null as number | null },
      imageWrapDistRightEmu: { default: null as number | null },
      /**
       * Stacking rank of a floating image among overlapping anchors
       * (bring-to-front / send-to-back). Written to the anchor's
       * relativeHeight; higher paints in front. Null = base level.
       */
      imageZOrder: { default: null as number | null },
      /**
       * Free-position offset (EMU) of a floating image with wp:posOffset.
       * Used for drag-to-reposition. Null when the image uses named alignment
       * or is inline.
       */
      imageOffsetXEmu: { default: null as number | null },
      /** wp:anchor locked="1": keep the anchor paragraph fixed while dragging */
      imageAnchorLocked: { default: false },
      /** margin-relative wp:align preset (Word position gallery) */
      imagePosH: { default: null as string | null },
      imagePosV: { default: null as string | null },
      imageOffsetYEmu: { default: null as number | null },
      imageRelV: { default: null as string | null },
      imageRelH: { default: null as string | null },
      /** display-only table structure (blockType === 'table') */
      table: { default: null as TableModel | null },
      /** display-only rendering for field passthrough paragraphs */
      fieldDisplay: { default: null as FieldDisplay | null },
      /** decorative rule drawing: render as a horizontal line, not a chip */
      decorative: { default: false },
      /** stroke display of a decorative rule; null = default 1px full-width line */
      ruleColorHex: { default: null as string | null },
      ruleThicknessPx: { default: null as number | null },
      ruleWidthPx: { default: null as number | null },
      /** broken picture (missing rel/media): empty frame + alt text at the declared extent */
      brokenImage: { default: false },
      /** invisible body-level marker (stray bookmarkEnd…): render nothing, keep position */
      invisibleMarker: { default: false },
      /** paragraph attrs of the anchor paragraph's own empty line (display only) */
      anchorLine: { default: null as Record<string, unknown> | null },
      /** display-only anchored textboxes (code boxes, callout cards) */
      textboxes: { default: null as TextboxDisplay[] | null },
      anchorSnapToGrid: { default: null as false | null },
      /** the anchor paragraph's own runs next to content textboxes (display-only) */
      strayRuns: { default: null as Run[] | null },
      strayStyleId: { default: null as string | null },
      strayIndent: { default: null as StrayIndent | null },
      strayAlign: { default: null as string | null },
      /** numbering reference of the anchor paragraph (ListNumberingExtension counts it and sets --li-marker) */
      strayList: { default: null as ListItemRef | null },
      /** editable OMML leaf tokens; formula structure remains protected */
      formulaDisplay: { default: null as FormulaDisplay | null },
      /** embedded chart data model; cached texts/numbers editable, structure protected */
      chartDisplay: { default: null as ChartDisplay | null },
      /** display-only SmartArt degrade (precomputed diagram drawing shapes) */
      diagramDisplay: { default: null as DiagramDisplay | null },
      /** self-contained OOXML fragment for editor-created content (new tables) */
      genXml: { default: null as string | null },
      /** new image awaiting embedding at save time */
      genImage: {
        default: null as {
          base64: string
          mime: string
          widthPx: number
          heightPx: number
          /** an SVG picture's SVG, base64: saved as an svgBlip over the PNG */
          svg?: string
        } | null,
      },
      /** picture rotation (deg clockwise, 0-359) and mirror flips (a:xfrm rot/flipH/flipV) */
      imageRotDeg: { default: null as number | null },
      imageFlipH: { default: false },
      imageFlipV: { default: false },
      /** picture outline (pic:spPr a:ln solid fill, display-only) */
      imageBorder: { default: null as { color: string; widthPt: number } | null },
      /** replacement bytes for an original image (crop/background removal/replace):
       *  the drawing XML — and with it docxIndex, wrap and position — survives */
      imageReplace: { default: null as { base64: string; mime: string; svg?: string } | null },
      /** a 3D picture's model, camera and poster key (docs/spec/docs-model3d.md) */
      model3d: { default: null as DocModel3d | null },
      /** new chart awaiting embedding at save time (data snapshot; edits live in chartDisplay) */
      genChart: { default: null as NewChart | null },
    })
  },
  parseHTML() {
    /** a copied picture rebuilds from its inner img + meta payload; other
     *  protected kinds keep the default attrs (their payloads cannot travel
     *  through HTML) — r136 */
    const imageAttrsFrom = (el: HTMLElement): Record<string, unknown> | null => {
      const img = el.querySelector?.('img.doc-protected-img') as HTMLImageElement | null
      let meta: Record<string, unknown> = {}
      try {
        meta = JSON.parse(el.getAttribute('data-image-meta') ?? '{}') as Record<string, unknown>
      } catch {
        /* stripped payload: size falls back below */
      }
      const svg = svgPictureOfMeta(meta)
      const src = svg?.imageDataUrl ?? img?.getAttribute('src') ?? ''
      // persistable formats only: a bmp/webp/svg picture would display and
      // then silently vanish on save — the placeholder shell is honest
      if (!persistableImage(src)) return null
      const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
      const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
      return {
        blockType: 'image',
        label: 'Image',
        imageDataUrl: src,
        imageWidthPx: num(meta.imageWidthPx) ?? num(img?.width) ?? null,
        imageHeightPx: num(meta.imageHeightPx) ?? num(img?.height) ?? null,
        imageAlign: str(meta.imageAlign),
        imageWrap: str(meta.imageWrap),
        model3d: cleanModel3d(meta.model3d),
        imageSvg: svg?.imageSvg ?? null,
      }
    }
    return [
      {
        tag: 'div[data-doc-protected]',
        getAttrs: (el) => imageAttrsFrom(el as HTMLElement),
      },
      // bare data-URL <img> (our own image-copy clipboard html, or rich
      // sources that inline the bitmap); http images keep going through the
      // dedicated insert paths, so this rule stays data:-only
      {
        tag: 'img[src]',
        getAttrs: (el) => {
          const img = el as HTMLImageElement
          const src = img.getAttribute('src') ?? ''
          if (!persistableImage(src)) return false
          let meta: Record<string, unknown> = {}
          try {
            meta = JSON.parse(img.getAttribute('data-image-meta') ?? '{}') as Record<
              string,
              unknown
            >
          } catch {
            /* foreign img without our payload: presentation size below */
          }
          const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
          const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
          return {
            blockType: 'image',
            label: 'Image',
            imageDataUrl: src,
            imageWidthPx: num(meta.imageWidthPx) ?? (img.width || null),
            imageHeightPx: num(meta.imageHeightPx) ?? (img.height || null),
            imageAlign: str(meta.imageAlign),
            imageWrap: str(meta.imageWrap),
            model3d: cleanModel3d(meta.model3d),
          }
        },
      },
    ]
  },
  renderHTML({ node }) {
    return protectedDomSpec(node) as never
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let currentNode = node
      const dom = buildProtectedDom(currentNode)
      dom.addEventListener('paste', pasteIntoField)
      const getNode = () => currentNode
      const pos = getPos as () => number | undefined
      const textboxes = mountTextboxEditors(dom, getNode, pos, editor.view)
      const table = wireTableEditing(dom, getNode, pos, editor.view)
      const field = wireFieldEditing(dom, getNode, pos, editor.view)
      const formula = wireFormulaEditing(dom, getNode, pos, editor.view)
      const chart = wireChartEditing(dom, getNode, pos, editor.view)
      drawChartSvg(dom, currentNode.attrs.chartDisplay as ChartDisplay | null)
      const cleanups = [
        wireProtectedInteractionMode(
          dom,
          pos,
          editor.view,
          textboxes ?? table ?? field ?? formula ?? chart,
        ),
        wireFormulaLatexEdit(dom, getNode, pos),
        table?.cleanup,
        field?.cleanup,
        formula?.cleanup,
        chart?.cleanup,
        textboxes?.cleanup,
      ]
      return {
        dom,
        update: (n: PmNode) => {
          if (n.type.name !== 'docProtected') return false
          if (n.eq(currentNode)) {
            currentNode = n
            return true
          }
          // textbox commits only swap the textboxes attr; the sub-editors are
          // the source of truth, so keep the DOM (and editing session) alive
          if (textboxes && attrsEqualExcept(n.attrs, currentNode.attrs, 'textboxes')) {
            currentNode = n
            textboxes.sync(n.attrs.textboxes as TextboxDisplay[] | null)
            return true
          }
          // other attribute change (resize, table commit, ...): recreate DOM
          return false
        },
        // cell edits live in the DOM until committed on focusout; never re-parse
        ignoreMutation: () => true,
        stopEvent: (event: Event) => {
          const target = event.target as HTMLElement | null
          if (target?.closest?.('.doc-formula-edit')) return true
          // Let ProseMirror plugins receive handle presses; floating-object
          // dragging is implemented at the editor-view level.
          if (target?.closest?.('.doc-move-handle')) return false
          // Shape bodies (prst textboxes) drag-to-move on a plain press (Word
          // parity); a double-click still reaches the inner editor for the caret
          if (
            event.type === 'mousedown' &&
            (event as MouseEvent).detail < 2 &&
            target?.closest?.('.doc-textbox') &&
            !dom.classList.contains('doc-content-editing') &&
            (currentNode.attrs.textboxes as TextboxDisplay[] | null)?.[0]?.prst
          ) {
            return false
          }
          const contentTarget = target?.closest?.(EDITABLE_PROTECTED_SELECTOR)
          return (
            !!contentTarget &&
            (event.type === 'mousedown' || dom.classList.contains('doc-content-editing'))
          )
        },
        destroy: () => cleanups.forEach((c) => c?.()),
      }
    }
  },
  addProseMirrorPlugins() {
    return [imageResizePlugin(), floatingObjectDragPlugin()]
  },
})

/**
 * SmartArt / drawing-canvas display: absolutely positioned shapes (picture
 * fills, solid fills, centered texts) at the parse-resolved geometry. All
 * colors are document data (theme-resolved at parse), hence inline. Canvas
 * displays (lockedCanvas) keep raw-size text overflowing the scaled child
 * boxes instead of clipping, like LO renders them.
 */
function diagramSpecOf(diagram: DiagramDisplay): DomSpec {
  const shapeSpecs: DomSpec[] = diagram.shapes.map((s) => {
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
    const radius =
      s.prst === 'ellipse' || s.prst === 'circle'
        ? '50%'
        : s.prst === 'roundRect'
          ? `${Math.round(Math.min(s.wPx, s.hPx) * 0.12)}px`
          : '0'
    const style = [
      `left:${s.xPx}px`,
      `top:${s.yPx}px`,
      `width:${s.wPx}px`,
      `height:${s.hPx}px`,
      `border-radius:${radius}`,
      s.fillHex ? `background:#${s.fillHex}` : '',
      s.lnHex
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
      kids.push(['span', { class: 'doc-diagram-text' }, s.texts.join('\n')])
    }
    return ['span', { class: 'doc-diagram-shape', style }, ...kids]
  })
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
function sideWrappedBoxSpec(box: TextboxDisplay): DomSpec {
  const px = (v: number) => `${v.toFixed(1)}px`
  const top = px(Math.max(0, (box.offsetYEmu ?? 0) / EMU_PER_PX))
  const edge = px(box.wrapEdgePx ?? 0)
  const gap = px(box.wrapGapPx ?? 12)
  const margin = box.wrapSide === 'right' ? `${top} ${edge} 0 ${gap}` : `${top} ${gap} 0 ${edge}`
  // a float excludes its whole margin box: the lines above the offset box stay full width
  const shape = top === '0.0px' ? '' : `;shape-outside:inset(${top} 0 0 0)`
  return [
    'div',
    { class: 'doc-textbox-side', style: `float:${box.wrapSide};margin:${margin}${shape}` },
    renderTextboxSpec(box),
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
function pageBandBoxSpec(box: TextboxDisplay): DomSpec {
  // the box's X rides a variable: the textbox node view rewrites the box's own
  // style attribute (geometry) after mounting
  const x = (box.offsetXEmu ?? 0) / EMU_PER_PX
  return [
    'div',
    {
      class: 'doc-textbox-band',
      style:
        // the downward push is padding: WebKit places shape-outside without the top
        // margin, so a margin push lets the text run under the box in Safari
        'float:left;width:100%;padding-top:max(0px,var(--tblp-dy,0px));' +
        'margin-top:min(0px,var(--tblp-dy,0px));' +
        'shape-outside:inset(max(0px,var(--tblp-dy,0px)) 0 0 0)' +
        (Math.abs(x) >= 0.05 ? `;--band-x:${x.toFixed(1)}px` : ''),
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
  const avail = `100% - ${(txPx + wPx).toFixed(1)}px`
  return (
    `margin-right:clamp(${keep}px, (${MIN_WRAP_SLIVER_PX}px - (${avail})) * 999, ` +
    `max(${keep}px, ${avail}))`
  )
}

/** shared DOM spec for protected blocks (renderHTML + node view) */
export function protectedDomSpec(node: PmNode): DomSpec {
  const {
    blockType,
    label,
    previewText,
    imageDataUrl,
    docxIndex,
    table,
    fieldDisplay,
    decorative,
    textboxes,
    formulaDisplay,
    chartDisplay,
  } = node.attrs
  const attrs: Record<string, string> = {
    'data-doc-protected': String(blockType),
    'data-idx': docxIndex === null ? '' : String(docxIndex),
    class: `doc-protected doc-protected-${blockType}`,
  }
  // field/TOC paragraphs keep their paragraph style so document CSS
  // (TOC1 spacing etc.) reaches the wrapper like any styled paragraph
  if (node.attrs.styleId) attrs['data-style'] = String(node.attrs.styleId)
  if (node.attrs.invisibleMarker) {
    if (node.attrs.anchorLine) {
      attrs.class += ' doc-protected-anchor-line'
      return ['div', attrs, anchorLineSpec(node.attrs.anchorLine as Record<string, unknown>)]
    }
    attrs.class += ' doc-protected-invisible'
    return ['div', attrs]
  }
  if (decorative) {
    attrs.class += ' doc-protected-rule'
    const { ruleColorHex, ruleThicknessPx, ruleWidthPx } = node.attrs
    // document stroke color/size, not chrome: inline hardcoded values
    let style = ''
    if (ruleColorHex) style += `background:#${String(ruleColorHex)};`
    if (ruleThicknessPx) style += `height:${Number(ruleThicknessPx)}px;`
    if (ruleWidthPx) style += `width:${Number(ruleWidthPx)}px;max-width:100%;`
    const lineAttrs: Record<string, string> = { class: 'doc-rule-line' }
    if (style) lineAttrs.style = style
    return ['div', attrs, ['span', lineAttrs]]
  }
  if (Array.isArray(textboxes) && textboxes.length > 0) {
    attrs.class += ' doc-protected-textboxes'
    // paragraph justification centers inline shapes (WordArt) like Word
    const boxAlign = node.attrs.imageAlign
    if (boxAlign === 'center' || boxAlign === 'right') {
      attrs.class += ` doc-protected-boxes-${boxAlign}`
    }
    const boxes = textboxes as TextboxDisplay[]
    const diagram = node.attrs.diagramDisplay as DiagramDisplay | null
    // every box floats at its own anchor offset (wrapNone / multi-drawing
    // paragraphs): the wrapper leaves the flow like Word instead of stacking.
    // An inline drawing sharing the paragraph keeps its flow line while the
    // floats still leave it — stacking a page-sized floating shape into the
    // flow buried the whole page under it (prod cover sheets).
    const floatingBoxes = boxes.filter((b) => b.floating)
    const anyFloating = floatingBoxes.length > 0 && (!diagram || diagram.floating)
    const allFloating = anyFloating && floatingBoxes.length === boxes.length
    const strayRuns = node.attrs.strayRuns as Run[] | null
    let strayStyle = ''
    const sideBox = boxes.length === 1 && !diagram && boxes[0].wrapSide ? boxes[0] : null
    const bandBox =
      !anyFloating &&
      boxes.length === 1 &&
      !diagram &&
      !strayRuns?.length &&
      boxes[0].pageBandYPx !== undefined
        ? boxes[0]
        : null
    if (anyFloating) {
      attrs.class += ' doc-protected-floating'
      // behindDoc anchors paint under the body text (Word z-order); mirrors
      // the behind-image z band
      if (boxes.every((b) => b.behind)) attrs.class += ' doc-protected-behind'
      // page-pinned cover art: the wrapper stays un-positioned so the boxes'
      // absolute page coordinates resolve against the page box
      if (boxes.every((b) => b.pagePinned)) attrs.class += ' doc-protected-pagepinned'
      // wrapTopAndBottom band: the wrapper reserves flow height down to the
      // lowest such box bottom so following text resumes below (min-height,
      // not a sum — stray flow content on the same paragraph must not add)
      const band = Math.max(0, ...boxes.map((b) => textboxBandBottom(b)))
      if (band > 0) {
        attrs.style = `min-height:${band}px`
        // consecutive anchor paragraphs share the page in Word: expose the raw
        // band geometry so syncAnchorBands can lay a run out band-exclusively
        attrs['data-band'] = String(Math.round(band))
        // column-spanning wrapSquare band: pagination keeps the box on its
        // anchor's page and lets the band overflow the bottom margin (Word)
        if (boxes.some((b) => b.bandOverflow)) attrs['data-band-keep'] = '1'
        if (boxes.some((b) => b.bandBeside)) attrs['data-band-beside'] = '1'
        attrs['data-bands'] = boxes
          .filter((b) => textboxBandBottom(b) > 0)
          .map(
            (b) =>
              `${Math.max(0, Math.round(textboxBandTop(b)))}:${Math.round(textboxBandBottom(b))}`,
          )
          .join(' ')
      } else {
        const inlineH = Math.max(0, ...boxes.map((b) => b.inlineExtentPx ?? 0))
        if (inlineH > 0) attrs.style = `min-height:${inlineH}px`
      }
      // the wrapper inherits the page's grid-snapped line-height; snapToGrid=0
      // keeps the anchor line natural (textbox paragraphs keep their own struts)
      if (node.attrs.anchorSnapToGrid === false) {
        attrs.style =
          `${attrs.style ? `${attrs.style};` : ''}` +
          'line-height:calc(var(--doc-line-factor,1.2) * 1em * var(--doc-line-mult,1))'
      }
      // stray text keeps the anchor paragraph's flow line in Word, so the
      // wrapper must not collapse to height 0 (next block would overlap it)
      if (strayRuns?.length) attrs.class += ' doc-protected-floating-stray'
      // Word reserves the anchor paragraph's own (empty) line even when its
      // runs carry only anchored drawings — page-pinned ones too (JP flowchart
      // docs anchor paragraph-relative labels below runs of pinned shapes;
      // collapsed pinned lines pulled every later anchor up)
      else attrs.class += ' doc-protected-floating-stray'
    } else if (sideBox) {
      // body text (the anchor paragraph's own runs and the blocks after it)
      // flows beside the floated box like Word's square wrap
      attrs.class += ' doc-protected-wrapside'
    } else if (bandBox) {
      // pagination resolves the box's page Y into the float's --tblp-dy
      attrs.class += ' doc-protected-wrapside doc-protected-pageband'
      attrs['data-tblp-vy'] = String(bandBox.pageBandYPx)
      attrs['data-tblp-vanchor'] = bandBox.pageRelVFrom === 'margin' ? 'margin' : 'page'
    } else {
      const offsetX = node.attrs.imageOffsetXEmu
      const offsetY = node.attrs.imageOffsetYEmu
      if (offsetX != null || offsetY != null) {
        const dx = Number(offsetX ?? 0) / EMU_PER_PX
        const dy = Number(offsetY ?? 0) / EMU_PER_PX
        attrs.style = `transform:translate(${dx}px,${dy}px)`
        // the translate paints the block off its flow slot; pagination measures the slot
        attrs['data-anchor-dy'] = String(dy)
        // the drawing offset moves the boxes only; stray text stays put
        strayStyle = `transform:translate(${-dx}px,${-dy}px)`
      }
    }
    const children: DomSpec[] = sideBox
      ? [sideWrappedBoxSpec(sideBox)]
      : bandBox
        ? [pageBandBoxSpec(bandBox)]
        : boxes.map((b) => renderTextboxSpec(b))
    // the anchor paragraph's own text (e.g. a heading sharing its paragraph
    // with a sidebar box) renders as a display-only line before the boxes
    if (strayRuns?.length) {
      const strayAttrs: Record<string, string> = { class: 'doc-textbox-stray' }
      // a numbered anchor paragraph lays its line out like a .doc-li: the w:ind
      // feeds the marker-box geometry instead of plain margins
      const listed = node.attrs.strayList != null
      if (listed) strayAttrs.class += ' doc-li-stray'
      // the anchor paragraph's own w:ind: a large right indent carves the wrap
      // column beside the box; without it the stray line runs under the box
      const ind = node.attrs.strayIndent as StrayIndent | null
      const indCss = ind
        ? [
            ind.leftTwips ? `${listed ? '--li-left' : 'margin-left'}:${ind.leftTwips / 20}pt` : '',
            ind.rightTwips ? `margin-right:${ind.rightTwips / 20}pt` : '',
            ind.firstLineTwips && listed && ind.firstLineTwips < 0
              ? `--li-hang:${-ind.firstLineTwips / 20}pt`
              : ind.firstLineTwips
                ? `text-indent:${ind.firstLineTwips / 20}pt`
                : '',
          ]
            .filter(Boolean)
            .join(';')
        : ''
      const align = node.attrs.strayAlign as string | null
      const alignCss = align === 'center' || align === 'right' ? `text-align:${align}` : ''
      const line = node.attrs.anchorLine as Record<string, unknown> | null
      const lineCss = line ? strayLineCss(anchorLineSpec(line), strayAttrs) : ''
      const tabCss =
        line && strayRuns.some((r) => r.text.includes('\t')) ? strayTabCss(line, ind) : ''
      const strayCss = [lineCss, tabCss, strayStyle, indCss, alignCss].filter(Boolean).join(';')
      if (strayCss) strayAttrs.style = strayCss
      if (node.attrs.strayStyleId) strayAttrs['data-style'] = String(node.attrs.strayStyleId)
      const stray: DomSpec = ['div', strayAttrs, ...strayRuns.flatMap((run) => runSpanSpecs(run))]
      // a float shortens only the lines laid out after it
      if (sideBox) children.push(stray)
      else children.unshift(stray)
    } else if (
      ((attrs.class.includes('doc-protected-floating-stray') && allFloating) || bandBox) &&
      (fieldDisplay as FieldDisplay | null)?.kind !== 'pageBreak'
    ) {
      // the anchor paragraph's empty line (the break-chip branch below renders
      // its own stray line instead; a static inline drawing is its own line).
      // With the paragraph's own format at hand the line carries its style,
      // spacing and line rule like Word's empty anchor paragraph
      const line = node.attrs.anchorLine as Record<string, unknown> | null
      let strut: DomSpec = ['div', { class: 'doc-anchor-strut' }, ['br']]
      if (line) {
        strut = anchorLineSpec(line)
        const lineAttrs = strut[1] as Record<string, string>
        lineAttrs.class += ' doc-anchor-strut'
      }
      // the band float opens at the paragraph top, so the line follows it in
      // source (it then sits above the box, or below it when the box is higher)
      if (bandBox) children.push(strut)
      else children.unshift(strut)
    }
    if (diagram?.shapes?.length) children.push(diagramSpecOf(diagram))
    // corner resize handle; multi-box nodes keep per-box autogrow semantics only
    if (boxes.length === 1 && !diagram) {
      children.push(['span', { class: 'box-resize-handle', contenteditable: 'false' }])
    }
    // page-type w:br the anchor paragraph carries next to the boxes: Word keeps
    // the anchor's flow line, so render the break chip as a stray line (nonzero
    // height — a zero-height carrier cannot advance the pagination Y coordinate)
    if ((fieldDisplay as FieldDisplay | null)?.kind === 'pageBreak') {
      attrs.class += ' doc-protected-floating-stray'
      const spec = renderFieldSpec(fieldDisplay as FieldDisplay)
      if (spec) children.push(spec)
    }
    return ['div', attrs, moveHandleSpec(t('editorMoveTextbox')), ...children]
  }
  // empty section-break paragraphs (page-per-section converter output): Word
  // shows nothing here, so render a near-invisible strip (hover reveals it)
  if (label === 'Section break paragraph' && !previewText) {
    attrs.class += ' doc-protected-sectbreak'
    return ['div', attrs, ['span', { class: 'doc-sectbreak-label' }, t('editorSectionBreak')]]
  }
  // TOC field boundary paragraphs (fldChar begin + instruction / lone fldChar
  // end) have no visible result; Word shows nothing there either, so they get
  // the same near-invisible strip (hover/selection reveals the label)
  if (
    !previewText &&
    !fieldDisplay &&
    (label === 'Auto TOC (updates when opened in Word)' || label === 'Field end marker')
  ) {
    attrs.class += ' doc-protected-sectbreak'
    return ['div', attrs, ['span', { class: 'doc-sectbreak-label' }, String(label)]]
  }
  if (blockType === 'image' && imageDataUrl) {
    const {
      imageWidthPx,
      imageHeightPx,
      imageAlign,
      imageWrap,
      imageCrop,
      imageFillRect,
      imageRotDeg,
    } = node.attrs
    // clipboard round-trip payload (r136): parseHTML rebuilds the image from
    // the inner img src plus these display attrs; without it a copied picture
    // pasted back as an attribute-less "protected content" shell
    attrs['data-image-meta'] = imageMetaJson(node.attrs)
    if (imageAlign === 'center' || imageAlign === 'right') {
      attrs['style'] = `text-align:${imageAlign}`
    }
    // a side-wrapped picture no text fits beside floats at its offset with the
    // wrapper reserving its band (a CSS float would drop below the neighbour)
    const banded =
      node.attrs.imageBand === true &&
      /-(?:left|right)$/.test(String(imageWrap ?? '')) &&
      node.attrs.imageOffsetXEmu != null &&
      Number(imageHeightPx) > 0
    if (banded) attrs.class += ' doc-img-float img-wrap-band'
    else if (imageWrap) attrs.class += ` img-wrap-${String(imageWrap)}`
    // an in-line picture's paragraph spaces like a text paragraph: direct
    // w:spacing inline, style/docDefaults spacing through the document CSS
    else attrs.class += ' doc-img-para'
    const imageLeadingText = String(node.attrs.imageLeadingText ?? '')
    const cjkFixedLeadingSpaces =
      !imageWrap &&
      /^[ ]+$/.test(imageLeadingText) &&
      !!node.attrs.imageLeadingFont &&
      isCjkFontName(String(node.attrs.imageLeadingFont))
    // paragraph indents place the picture like its (possibly empty) first line;
    // anchored pictures position from the column instead and ignore them
    if (!imageWrap) {
      const paragraphLayout = [
        node.attrs.imageParagraphSpaceBefore != null
          ? `margin-top:${cssGridSpacingPt(Number(node.attrs.imageParagraphSpaceBefore) / 20)}`
          : '',
        node.attrs.imageParagraphSpaceAfter != null
          ? `margin-bottom:${cssGridSpacingPt(Number(node.attrs.imageParagraphSpaceAfter) / 20)}`
          : '',
        // effectExtent (shadow/glow room) is part of the picture line in Word
        node.attrs.imageEffectExtentTopPx
          ? `padding-top:${Number(node.attrs.imageEffectExtentTopPx)}px`
          : '',
        node.attrs.imageEffectExtentBottomPx
          ? `padding-bottom:${Number(node.attrs.imageEffectExtentBottomPx)}px`
          : '',
        node.attrs.imageParagraphIndentLeft
          ? `margin-inline-start:${Number(node.attrs.imageParagraphIndentLeft) / 20}pt`
          : '',
        node.attrs.imageParagraphIndentRight
          ? `margin-inline-end:${Number(node.attrs.imageParagraphIndentRight) / 20}pt`
          : '',
        !cjkFixedLeadingSpaces && node.attrs.imageParagraphIndentFirstLine
          ? `text-indent:${Number(node.attrs.imageParagraphIndentFirstLine) / 20}pt`
          : '',
      ].filter(Boolean)
      if (paragraphLayout.length) {
        attrs.style = `${attrs.style ? `${attrs.style};` : ''}${paragraphLayout.join(';')}`
      }
    }
    const imageLeadingStyle = [
      node.attrs.imageLeadingFont
        ? `font-family:${cssFontFamily(String(node.attrs.imageLeadingFont))}`
        : '',
    ]
      .filter(Boolean)
      .join(';')
    const imageLeadingSpecs: DomSpec[] =
      imageLeadingText && !cjkFixedLeadingSpaces
        ? [
            [
              'span',
              {
                class: 'doc-image-leading-space',
                ...(imageLeadingStyle ? { style: imageLeadingStyle } : {}),
              },
              imageLeadingText,
            ],
          ]
        : []
    // no-wrap / behind-text anchors leave the flow like floating textboxes:
    // zero-height wrapper (doc-img-float), absolutely positioned inner wrap
    // (Word overlays them on the text instead of reserving a line)
    const explicitSpaceWidthPx = Number(node.attrs.imageLeadingExplicitSpaceWidthPx ?? 0)
    const implicitSpaceCount = Number(
      node.attrs.imageLeadingImplicitSpaceCount ??
        (explicitSpaceWidthPx > 0 ? 0 : imageLeadingText.length),
    )
    let imgWrapTransform = cjkFixedLeadingSpaces
      ? `margin-left:calc(${Number(node.attrs.imageParagraphIndentFirstLine ?? 0) / 15 + explicitSpaceWidthPx}px + ${implicitSpaceCount * 0.5}em)`
      : ''
    let imgFloatPos = ''
    const imgWrapData: Record<string, string> = {}
    const relV = node.attrs.imageRelV as string | null
    const pageRelV = relV === 'page' || relV === 'margin'
    // a quarter-turned picture keeps its extent box (turned about its centre)
    // while the flow reserves the swapped bounding box, so in-flow offsets
    // shift by half the side difference
    const qt = quarterTurnInsetPx(Number(imageWidthPx), Number(imageHeightPx), imageRotDeg)
    // in-line pictures snap to whole cells under a typed grid (doc-style-css)
    if (!imageWrap && Number(imageHeightPx) > 0) {
      attrs.style = `${attrs.style ? `${attrs.style};` : ''}--doc-obj-h:${(Number(imageHeightPx) + 2 * qt).toFixed(1)}px`
    }
    // the vertical posOffset margin must not be clobbered by a wrap-distance
    // margin-top below (distT is clearance, the offset is position — position wins)
    let hasOffsetTopMargin = false
    if (imageWrap === 'front' || imageWrap === 'behind') {
      attrs.class += ' doc-img-float'
      // z-index bands keep behind-text pictures under the body text and
      // front pictures over it, while imageZOrder ranks overlapping anchors
      // within each band (Word bring-forward / send-back).
      const z = node.attrs.imageZOrder != null ? Number(node.attrs.imageZOrder) : 0
      // behind band: negative (below text). front band: >=1 (above text; the
      // text layer sits at auto/0). Parse compresses wild relativeHeight
      // values to compact ranks, but the floor still guards the band: the
      // wrap semantics always win over the rank. No ceiling — the editor
      // content root is isolated (styles.css), so ranks can never climb
      // above editor chrome outside it (table handles, menus).
      const zi = imageWrap === 'behind' ? Math.min(-1, -1000 + z) : Math.max(1, 2 + z)
      const imgZIndexCss = `;z-index:${Math.round(zi)}`
      const posH = node.attrs.imagePosH
      const tx =
        node.attrs.imageOffsetXEmu != null ? Number(node.attrs.imageOffsetXEmu) / EMU_PER_PX : 0
      const ty =
        node.attrs.imageOffsetYEmu != null ? Number(node.attrs.imageOffsetYEmu) / EMU_PER_PX : 0
      const topCss =
        relV === 'page'
          ? `calc(${ty.toFixed(1)}px - var(--doc-margin-top,0px))`
          : `${ty.toFixed(1)}px`
      if (pageRelV) {
        imgWrapData['data-page-rel-v'] = '1'
        if (relV === 'page') imgWrapData['data-page-rel-from'] = 'page'
      }
      if (posH === 'center') {
        imgFloatPos = `left:50%;top:${topCss}${imgZIndexCss}`
        imgWrapTransform = 'transform:translateX(-50%)'
      } else if (posH === 'right') {
        imgFloatPos = `right:0;top:${topCss}${imgZIndexCss}`
      } else {
        // a paper-edge X counts back over the left margin (the column starts there)
        const leftCss =
          node.attrs.imageRelH === 'page'
            ? `calc(${tx.toFixed(1)}px - var(--doc-margin-left,0px))`
            : `${tx.toFixed(1)}px`
        imgFloatPos = `left:${leftCss};top:${topCss}${imgZIndexCss}`
      }
    } else if (banded) {
      const tx = Number(node.attrs.imageOffsetXEmu) / EMU_PER_PX
      const ty = Number(node.attrs.imageOffsetYEmu ?? 0) / EMU_PER_PX
      const bottom =
        ty + Number(imageHeightPx) + Number(node.attrs.imageWrapDistBottomEmu ?? 0) / EMU_PER_PX
      imgFloatPos = `left:${tx.toFixed(1)}px;top:${ty.toFixed(1)}px`
      attrs.style = `${attrs.style ? `${attrs.style};` : ''}min-height:${Math.max(0, bottom).toFixed(1)}px`
    } else if (imageWrap) {
      // In-flow wraps (square/tight/through/topBottom) honor a numeric
      // posOffset so a dragged picture stays where it was dropped (Word
      // WYSIWYG): X measures from the column start, Y from the anchor
      // paragraph top — matching the saved relativeFrom column/paragraph.
      const wrapperCss: string[] = []
      if (pageRelV && node.attrs.imageOffsetYEmu != null) {
        // page position on the landing page: the engine resolves the shift like w:tblpY
        const ty = Number(node.attrs.imageOffsetYEmu) / EMU_PER_PX
        attrs['data-tblp-vy'] = ty.toFixed(1)
        attrs['data-tblp-vanchor'] = String(relV)
        wrapperCss.push('margin-top:var(--tblp-dy,0px)')
        if (imageWrap !== 'topBottom')
          wrapperCss.push('shape-outside:inset(var(--tblp-dy,0px) 0 0 0)')
        if (qt) imgWrapTransform = `margin-top:${(-qt).toFixed(1)}px`
        hasOffsetTopMargin = true
      } else if (node.attrs.imageOffsetYEmu != null || qt) {
        // the offset places the extent box; the quarter turn about its centre
        // lifts the visual (and the text exclusion) by the inset
        const ty = Number(node.attrs.imageOffsetYEmu ?? 0) / EMU_PER_PX - qt
        // a negative offset lifts via the inner wrap so the flow band keeps
        // its height (Word: logo above its anchor line must not push)
        if (ty < 0) imgWrapTransform = `margin-top:${ty.toFixed(1)}px`
        else if (ty > 0) {
          wrapperCss.push(`margin-top:${ty.toFixed(1)}px`)
          if (imageWrap !== 'topBottom') {
            wrapperCss.push(`shape-outside:inset(${ty.toFixed(1)}px 0 0 0)`)
          }
          hasOffsetTopMargin = true
        }
      }
      if (node.attrs.imageOffsetXEmu != null) {
        const tx = Number(node.attrs.imageOffsetXEmu) / EMU_PER_PX
        const w = Number(imageWidthPx ?? 0)
        if (imageWrap === 'topBottom') {
          // an explicit X replaces the centered slot
          wrapperCss.push('text-align:left')
          imgWrapTransform =
            (imgWrapTransform ? `${imgWrapTransform};` : '') +
            `margin-left:${(tx + qt).toFixed(1)}px`
        } else if (String(imageWrap).endsWith('-right') && w > 0) {
          // right floats position from the right edge: colW − x − width; the
          // 60% float clamp would shift the math, and Word never shrinks a
          // freely positioned picture
          wrapperCss.push(
            `margin-right:calc(100% - ${(tx + w - qt).toFixed(1)}px)`,
            'max-width:none',
          )
        } else {
          wrapperCss.push(`margin-left:${(tx + qt).toFixed(1)}px`, 'max-width:none')
        }
      }
      if (wrapperCss.length) {
        attrs['style'] = `${attrs['style'] ? `${attrs['style']};` : ''}${wrapperCss.join(';')}`
      }
    }
    // wrap distances apply to in-flow wraps only: wrapNone (front/behind)
    // anchors ignore them in Word, and margins on the zero-height wrapper
    // would displace the following flow content
    if (imageWrap && imageWrap !== 'front' && imageWrap !== 'behind' && !banded) {
      const distancePx = (attr: string): number | null =>
        node.attrs[attr] != null ? Number(node.attrs[attr]) / EMU_PER_PX : null
      const top = distancePx('imageWrapDistTopEmu')
      const bottom = distancePx('imageWrapDistBottomEmu')
      const left = distancePx('imageWrapDistLeftEmu')
      const right = distancePx('imageWrapDistRightEmu')
      const distances = [
        !hasOffsetTopMargin && top != null ? `margin-top:${top.toFixed(1)}px` : '',
        bottom != null ? `margin-bottom:${bottom.toFixed(1)}px` : '',
        String(imageWrap).endsWith('-right') && left != null
          ? `margin-left:${left.toFixed(1)}px`
          : '',
        String(imageWrap).endsWith('-left') && right != null
          ? `margin-right:${right.toFixed(1)}px`
          : '',
      ].filter(Boolean)
      if (distances.length) {
        attrs.style = `${attrs.style ? `${attrs.style};` : ''}${distances.join(';')}`
      }
      if (node.attrs.imageOffsetXEmu != null && imageWrap !== 'topBottom') {
        const guard = wrapSliverGuardCss(
          String(imageWrap),
          Number(node.attrs.imageOffsetXEmu) / EMU_PER_PX + qt,
          qt ? Number(imageHeightPx ?? 0) : Number(imageWidthPx ?? 0),
          node.attrs.imageWrapDistRightEmu != null
            ? Number(node.attrs.imageWrapDistRightEmu) / EMU_PER_PX
            : null,
        )
        if (guard) attrs.style = `${attrs.style ? `${attrs.style};` : ''}${guard}`
      }
    }
    const imgAttrs: Record<string, string> = {
      src: node.attrs.imageSvg ? svgPictureSrc(String(node.attrs.imageSvg)) : String(imageDataUrl),
      class: 'doc-protected-img',
    }
    const filterCss = pictureFilterCss(node.attrs.imageEffects as ImageEffects | null)
    if (imageWidthPx) {
      imgAttrs['style'] =
        `width:${Number(imageWidthPx)}px;` +
        (imageHeightPx ? `height:${Number(imageHeightPx)}px` : 'height:auto') +
        (qt ? ';max-width:none' : '')
    }
    // picture outline (document data, not chrome): border adds outside the
    // extent, approximating Word's centered stroke
    const ib = node.attrs.imageBorder as { color: string; widthPt: number } | null
    const borderCss = ib
      ? `border:${((ib.widthPt * 96) / 72).toFixed(1)}px solid #${String(ib.color).replace(/[^0-9A-Fa-f]/g, '')}`
      : ''
    const xf = pictureTransformFns(imageRotDeg, node.attrs.imageFlipH, node.attrs.imageFlipV)
    // in-flow pictures reserve the quarter-turned bounding box (Word turns the
    // extent box about its centre); overlays keep their zero footprint
    const qtMargin = imgFloatPos ? '' : quarterTurnMarginCss(qt)
    // a:srcRect source crop / a:fillRect fill placement: an overflow-hidden
    // window at the declared extent over a scaled and offset image
    const rect = (imageCrop ?? imageFillRect) as {
      l: number
      t: number
      r: number
      b: number
    } | null
    if (rect && imageWidthPx && imageHeightPx) {
      const W = Number(imageWidthPx)
      const H = Number(imageHeightPx)
      const span = (a: number, b: number) => Math.max(0.01, 1 - a - b)
      let sw: number, sh: number, dx: number, dy: number
      if (imageCrop) {
        // crop: the window shows the (1-l-r)×(1-t-b) slice of the source
        sw = W / span(rect.l, rect.r)
        sh = H / span(rect.t, rect.b)
        dx = -rect.l * sw
        dy = -rect.t * sh
      } else {
        // fillRect: the image occupies the inset (negative = bleeding) sub-rect
        sw = W * (1 - rect.l - rect.r)
        sh = H * (1 - rect.t - rect.b)
        dx = rect.l * W
        dy = rect.t * H
      }
      imgAttrs['style'] =
        `position:absolute;left:${dx.toFixed(1)}px;top:${dy.toFixed(1)}px;` +
        `width:${sw.toFixed(1)}px;height:${sh.toFixed(1)}px;max-width:none${filterCss ? `;${filterCss}` : ''}`
      // the crop wrap carries the positioning margins itself, so the footprint
      // inset folds into them instead of replacing them
      const cropWrapMargins = foldQuarterTurnMargins(
        imgFloatPos ? 0 : qt,
        imgWrapTransform.startsWith('transform:') ? '' : imgWrapTransform,
      )
      // rot/flip turn the whole crop window, not the source inside it
      const wrapXf = [
        ...(imgWrapTransform.startsWith('transform:')
          ? [imgWrapTransform.slice('transform:'.length)]
          : []),
        ...xf,
      ]
      return [
        'div',
        attrs,
        moveHandleSpec(t('editorMoveImage')),
        ...(imageWrap ? [imageAnchorMarkerSpec()] : []),
        ...imageLeadingSpecs,
        [
          'span',
          {
            class: 'doc-img-wrap doc-img-crop',
            style: `position:${imgFloatPos ? `absolute;${imgFloatPos}` : 'relative'};display:inline-block;width:${W}px;height:${H}px${wrapXf.length ? `;transform:${wrapXf.join(' ')}` : ''}${cropWrapMargins ? `;${cropWrapMargins}` : ''}${borderCss ? `;${borderCss}` : ''}`,
          },
          [
            'span',
            {
              class: 'doc-img-crop-viewport',
              style: 'position:absolute;inset:0;overflow:hidden',
            },
            ['img', imgAttrs],
          ],
          ...imageSelectionControlsSpec(),
        ],
      ]
    }
    if (xf.length) {
      imgAttrs['style'] =
        `${imgAttrs['style'] ? `${imgAttrs['style']};` : ''}transform:${xf.join(' ')}`
    }
    if (filterCss) {
      imgAttrs['style'] = `${imgAttrs['style'] ? `${imgAttrs['style']};` : ''}${filterCss}`
    }
    if (borderCss) {
      imgAttrs['style'] = `${imgAttrs['style'] ? `${imgAttrs['style']};` : ''}${borderCss}`
    }
    if (qtMargin) {
      imgAttrs['style'] = `${imgAttrs['style'] ? `${imgAttrs['style']};` : ''}${qtMargin}`
    }
    return [
      'div',
      attrs,
      moveHandleSpec(t('editorMoveImage')),
      ...(imageWrap ? [imageAnchorMarkerSpec()] : []),
      ...imageLeadingSpecs,
      [
        'span',
        {
          class: 'doc-img-wrap',
          ...imgWrapData,
          ...(imgFloatPos || imgWrapTransform
            ? {
                style: `${imgFloatPos ? `position:absolute;${imgFloatPos};` : ''}display:inline-block${imgWrapTransform ? `;${imgWrapTransform}` : ''}`,
              }
            : {}),
        },
        ['img', imgAttrs],
        ...imageSelectionControlsSpec(),
      ],
    ]
  }
  if (blockType === 'table' && table && (table as TableModel).rows?.length) {
    return [
      'div',
      attrs,
      moveHandleSpec(t('editorMoveTable')),
      renderTableSpec(table as TableModel),
    ]
  }
  if ((chartDisplay as ChartDisplay | null)?.series?.length) {
    attrs.class += ' doc-protected-chart'
    // caption text sharing the chart's paragraph (SEQ figure numbers) sits under the plot
    const caption = fieldDisplay ? renderFieldSpec(fieldDisplay as FieldDisplay) : null
    const chartH = (chartDisplay as ChartDisplay).heightPx
    if (chartH) attrs.style = `${attrs.style ? `${attrs.style};` : ''}--doc-obj-h:${chartH}px`
    return [
      'div',
      attrs,
      moveHandleSpec(t('editorMoveChart')),
      renderChartSpec(chartDisplay as ChartDisplay),
      ...(caption ? [['div', { class: 'doc-chart-caption' }, caption] as DomSpec] : []),
      ['span', { class: 'box-resize-handle', contenteditable: 'false' }],
    ]
  }
  if (fieldDisplay) {
    const spec = renderFieldSpec(fieldDisplay as FieldDisplay)
    if (spec) {
      attrs.class += ' doc-protected-field'
      const field = fieldDisplay as FieldDisplay
      if (field.deleted && field.markDeleted) attrs.class += ' doc-para-del-collapse'
      if (field.kind === 'text') attrs.class += ' doc-protected-field-text'
      if (field.kind === 'tocLine') attrs.class += ' doc-protected-field-toc'
      // direct paragraph geometry beats the document default the wrapper inherits
      const styles: string[] = []
      if (field.spaceBeforeTwips != null)
        styles.push(`margin-top:${cssGridSpacingPt(field.spaceBeforeTwips / 20)}`)
      if (field.spaceAfterTwips != null)
        styles.push(`margin-bottom:${cssGridSpacingPt(field.spaceAfterTwips / 20)}`)
      // a toc line carries its indent on the title cell: the right tab stays on the column edge
      if (field.indentLeftTwips != null && field.kind !== 'tocLine')
        styles.push(`margin-inline-start:${field.indentLeftTwips / 20}pt`)
      if (styles.length > 0) attrs.style = styles.join(';')
      return ['div', attrs, spec]
    }
  }
  if ((formulaDisplay as FormulaDisplay | null)?.tokens?.length) {
    attrs.class += ' doc-protected-formula'
    if ((formulaDisplay as FormulaDisplay).mathml) attrs.class += ' doc-protected-formula-display'
    return [
      'div',
      attrs,
      moveHandleSpec(t('editorMoveEquation')),
      renderFormulaSpec(formulaDisplay as FormulaDisplay),
    ]
  }
  // SmartArt with a precomputed drawing part: absolutely positioned shapes
  // (picture fills, solid fills, centered texts) at Word's resolved geometry.
  // All colors are document data (theme-resolved at parse), hence inline.
  const diagram = node.attrs.diagramDisplay as DiagramDisplay | null
  if (diagram?.shapes?.length) {
    attrs.class += ' doc-protected-diagram'
    if (diagram.floating) {
      attrs.class += ' doc-protected-floating'
    } else if (diagram.offsetXEmu != null || diagram.offsetYEmu != null) {
      attrs.style =
        `transform:translate(${Number(diagram.offsetXEmu ?? 0) / EMU_PER_PX}px,` +
        `${Number(diagram.offsetYEmu ?? 0) / EMU_PER_PX}px)`
    }
    return ['div', attrs, moveHandleSpec(t('editorMoveImage')), diagramSpecOf(diagram)]
  }
  // Broken picture (missing rel/media): empty frame at the declared extent
  // with centered alt text. Frame/text colors stand in for document content
  // (must look identical in both themes), hence hardcoded inline.
  if (node.attrs.brokenImage) {
    attrs.class += ' doc-protected-broken-img'
    const { imageWidthPx, imageHeightPx, imageAlign } = node.attrs
    if (imageAlign === 'center' || imageAlign === 'right') {
      attrs.style = `text-align:${imageAlign}`
    }
    let style = 'border:1px solid #999;color:#888;'
    if (imageWidthPx) style += `width:${Number(imageWidthPx)}px;`
    if (imageHeightPx) style += `height:${Number(imageHeightPx)}px;`
    return [
      'div',
      attrs,
      ['span', { class: 'doc-broken-img-frame', style }, String(previewText || label || '')],
    ]
  }
  // OLE embed with a packaged preview picture: Word draws just the preview at
  // its declared size (Icon previews carry their own caption inside the
  // metafile) — the friendly type name moves to a hover tooltip
  const oleCaption = label === 'Embedded object' ? oleTypeLabel(node.attrs.oleProgId) : null
  if (imageDataUrl && blockType === 'passthrough') {
    attrs.class += ' doc-protected-ole'
    attrs.title = oleCaption ?? String(label)
    const { imageWidthPx, imageHeightPx, imageAlign } = node.attrs
    if (imageAlign === 'center' || imageAlign === 'right') {
      attrs.style = `text-align:${imageAlign}`
    }
    let imgStyle = ''
    if (imageWidthPx) imgStyle += `width:${Number(imageWidthPx)}px;`
    if (imageHeightPx) imgStyle += `height:${Number(imageHeightPx)}px;`
    return [
      'div',
      attrs,
      [
        'span',
        { class: 'doc-ole-wrap' },
        ['img', { src: String(imageDataUrl), class: 'doc-ole-img', style: imgStyle }],
      ],
    ]
  }
  const children: unknown[] = [
    [
      'span',
      { class: 'doc-protected-label' },
      oleCaption ?? String(label || t('editorProtectedContent')),
    ],
  ]
  if (previewText) children.push(['span', { class: 'doc-protected-preview' }, String(previewText)])
  return ['div', attrs, ...children]
}

/** o:OLEObject ProgID → localized friendly kind */
function oleTypeLabel(progId: unknown): string {
  const id = typeof progId === 'string' ? progId : ''
  if (id.startsWith('Excel.')) return t('editorOleExcel')
  if (id.startsWith('Word.')) return t('editorOleWord')
  if (id.startsWith('PowerPoint.')) return t('editorOlePpt')
  if (id.startsWith('AcroExch')) return t('editorOlePdf')
  return id ? `${t('editorOleGeneric')} (${id.split('.')[0]})` : t('editorOleGeneric')
}

function moveHandleSpec(label: string): DomSpec {
  return [
    'span',
    {
      class: 'doc-move-handle',
      title: label,
      'aria-label': label,
      contenteditable: 'false',
    },
    '↕',
  ]
}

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

function imageSelectionControlsSpec(): DomSpec[] {
  return IMAGE_RESIZE_HANDLES.map((direction): DomSpec => [
    'span',
    {
      class: `img-resize-handle img-resize-handle-${direction}`,
      'data-resize-handle': direction,
      contenteditable: 'false',
      draggable: 'false',
      'aria-hidden': 'true',
    },
  ])
}

function imageAnchorMarkerSpec(): DomSpec {
  return [
    'span',
    {
      class: 'doc-image-anchor-marker',
      contenteditable: 'false',
      'aria-hidden': 'true',
    },
    '⚓',
  ]
}
