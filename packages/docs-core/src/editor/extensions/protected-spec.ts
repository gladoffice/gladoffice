// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Node as PmNode } from '@tiptap/pm/model'
import { cssFontFamily, cssGridSpacingPt, isCjkFontName } from '../../line-metrics'
import { t } from '../../i18n/locale'
import type {
  AnchorPlacement,
  ChartDisplay,
  DiagramDisplay,
  DrawingAlt,
  FieldDisplay,
  FormulaDisplay,
  ImageEffects,
  Run,
  StrayIndent,
  TableModel,
  TextboxDisplay,
} from '@gladoffice/docx-engine'
import {
  renderChartSpec,
  renderFieldSpec,
  renderFormulaSpec,
  renderTableSpec,
  renderTextboxSpec,
  runSpanSpecs,
  textSpecs,
} from '../protected-render'
import { NOT_EXPORTED } from '../not-exported'
import { svgPictureSrc } from '../svg-picture'
import {
  foldQuarterTurnMargins,
  pictureTransformFns,
  quarterTurnInsetPx,
  quarterTurnMarginCss,
} from '../image-rotation'
import { lineDecls, spaceDecls, type DomSpec } from './block-attrs'
import { strayLineCss, strayTabCss, anchorLineSpec } from './list-numbering'
import {
  pictureFilterCss,
  pictureLookCss,
  imageMetaJson,
  EMU_PER_PX,
  floatZIndex,
  IMAGE_RESIZE_HANDLES,
} from './pictures'
import {
  anchoredChartSpec,
  diagramSpecOf,
  sideWrappedDrawingSpec,
  sideWrappedBoxSpec,
  pageBandBoxSpec,
  pictureX,
  textboxBandBottom,
  textboxBandTop,
  wrapSliverGuardCss,
} from './protected-box-spec'

/** shared DOM spec for protected blocks (renderHTML + node view) */
export function protectedDomSpec(node: PmNode): DomSpec {
  const {
    blockType,
    label,
    previewText,
    leftOut,
    imageDataUrl,
    docxIndex,
    table,
    fieldDisplay,
    decorative,
    textboxes,
    formulaDisplay,
    chartDisplay,
  } = node.attrs
  const alt = (node.attrs.alt ??
    (node.attrs.genImage && { text: node.attrs.genImage.altText })) as DrawingAlt | null
  const attrs: Record<string, string> = {
    'data-doc-protected': String(blockType),
    ...(node.attrs.imageHref ? { 'data-image-href': node.attrs.imageHref } : {}),
    ...(alt?.text ? { 'data-alt': alt.text } : {}),
    ...(alt?.decorative ? { 'data-decorative': '1' } : {}),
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
  // a SmartArt or chart beside its anchor paragraph's own text takes the box path
  // too, so the text keeps its lines next to the drawing (docs-word-fidelity.md, 1)
  const withStray = !!(node.attrs.strayRuns as Run[] | null)?.length
  const strayDiagram =
    withStray && !!(node.attrs.diagramDisplay as DiagramDisplay | null)?.shapes?.length
  const strayChart =
    withStray && (chartDisplay as ChartDisplay | null)?.series?.length
      ? (chartDisplay as ChartDisplay)
      : null
  if ((Array.isArray(textboxes) && textboxes.length > 0) || strayDiagram || strayChart) {
    attrs.class += ' doc-protected-textboxes'
    // paragraph justification centers inline shapes (WordArt) like Word
    const boxAlign = node.attrs.imageAlign
    if (boxAlign === 'center' || boxAlign === 'right') {
      attrs.class += ` doc-protected-boxes-${boxAlign}`
    }
    const boxes = (textboxes ?? []) as TextboxDisplay[]
    const diagram = node.attrs.diagramDisplay as DiagramDisplay | null
    // the anchored drawing sharing the paragraph besides the boxes
    const drawing: AnchorPlacement | null = diagram?.shapes?.length ? diagram : strayChart
    const drawingSpec = (): DomSpec =>
      diagram?.shapes?.length ? diagramSpecOf(diagram) : anchoredChartSpec(strayChart!)
    // every box floats at its own anchor offset (wrapNone / multi-drawing
    // paragraphs): the wrapper leaves the flow like Word instead of stacking.
    // An inline drawing sharing the paragraph keeps its flow line while the
    // floats still leave it — stacking a page-sized floating shape into the
    // flow buried the whole page under it (prod cover sheets).
    const floatingBoxes = boxes.filter((b) => b.floating)
    const anyFloating =
      (floatingBoxes.length > 0 || (boxes.length === 0 && !!drawing?.floating)) &&
      (!drawing || drawing.floating)
    // a square-wrapped drawing alone with the text floats to its column side
    const sideDrawing = boxes.length === 0 && drawing?.wrapSide ? drawing : null
    const allFloating = anyFloating && floatingBoxes.length === boxes.length
    const strayRuns = node.attrs.strayRuns as Run[] | null
    let strayStyle = ''
    const sideBox = boxes.length === 1 && !drawing && boxes[0].wrapSide ? boxes[0] : null
    const bandBox =
      !anyFloating &&
      boxes.length === 1 &&
      !drawing &&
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
    } else if (sideBox || sideDrawing) {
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
    const children: DomSpec[] = sideDrawing
      ? [sideWrappedDrawingSpec(sideDrawing, drawingSpec())]
      : sideBox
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
      if (sideBox || sideDrawing) children.push(stray)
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
      let strut: DomSpec = ['div', { class: 'doc-anchor-strut', ...NOT_EXPORTED }, ['br']]
      if (line) {
        strut = anchorLineSpec(line)
        const lineAttrs = strut[1] as Record<string, string>
        lineAttrs.class += ' doc-anchor-strut'
        Object.assign(lineAttrs, NOT_EXPORTED)
      }
      // the band float opens at the paragraph top, so the line follows it in
      // source (it then sits above the box, or below it when the box is higher)
      if (bandBox) children.push(strut)
      else children.unshift(strut)
    }
    if (drawing && !sideDrawing) children.push(drawingSpec())
    // corner resize handle; multi-box nodes keep per-box autogrow semantics only
    if (boxes.length === 1 && !drawing) {
      children.push([
        'span',
        { class: 'box-resize-handle', contenteditable: 'false', ...NOT_EXPORTED },
      ])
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
    Object.assign(attrs, NOT_EXPORTED)
    // a page break the section-break paragraph holds still turns the page
    const kids: DomSpec[] = [['span', { class: 'doc-sectbreak-label' }, t('editorSectionBreak')]]
    if ((fieldDisplay as FieldDisplay | null)?.kind === 'pageBreak')
      kids.push(renderFieldSpec(fieldDisplay as FieldDisplay) as DomSpec)
    return ['div', attrs, ...kids]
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
    Object.assign(attrs, NOT_EXPORTED)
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
    const { at: fromBase, shift } = pictureX(node.attrs.imageRelH)
    const tx = Number(node.attrs.imageOffsetXEmu ?? 0) / EMU_PER_PX
    const ty = Number(node.attrs.imageOffsetYEmu ?? 0) / EMU_PER_PX
    if (imageWrap === 'front' || imageWrap === 'behind') {
      attrs.class += ' doc-img-float'
      const z = node.attrs.imageZOrder != null ? Number(node.attrs.imageZOrder) : 0
      const imgZIndexCss = `;z-index:${floatZIndex(imageWrap, z)}`
      const posH = node.attrs.imagePosH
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
        imgFloatPos = `left:${fromBase(tx)};top:${topCss}${imgZIndexCss}`
      }
    } else if (banded) {
      const bottom =
        ty + Number(imageHeightPx) + Number(node.attrs.imageWrapDistBottomEmu ?? 0) / EMU_PER_PX
      imgFloatPos = `left:${fromBase(tx)};top:${ty.toFixed(1)}px`
      attrs.style = `${attrs.style ? `${attrs.style};` : ''}min-height:${Math.max(0, bottom).toFixed(1)}px`
    } else if (imageWrap) {
      // In-flow wraps (square/tight/through/topBottom) honor a numeric
      // posOffset so a dragged picture stays where it was dropped (Word
      // WYSIWYG): X measures from the column start, Y from the anchor
      // paragraph top — matching the saved relativeFrom column/paragraph.
      const wrapperCss: string[] = []
      if (pageRelV && node.attrs.imageOffsetYEmu != null) {
        // page position on the landing page: the engine resolves the shift like w:tblpY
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
        const drop = ty - qt
        // a negative offset lifts via the inner wrap so the flow band keeps
        // its height (Word: logo above its anchor line must not push)
        if (drop < 0) imgWrapTransform = `margin-top:${drop.toFixed(1)}px`
        else if (drop > 0) {
          wrapperCss.push(`margin-top:${drop.toFixed(1)}px`)
          if (imageWrap !== 'topBottom') {
            wrapperCss.push(`shape-outside:inset(${drop.toFixed(1)}px 0 0 0)`)
          }
          hasOffsetTopMargin = true
        }
      }
      if (node.attrs.imageOffsetXEmu != null) {
        const w = Number(imageWidthPx ?? 0)
        if (imageWrap === 'topBottom') {
          // an explicit X replaces the centered slot
          wrapperCss.push('text-align:left')
          imgWrapTransform =
            (imgWrapTransform ? `${imgWrapTransform};` : '') + `margin-left:${fromBase(tx + qt)}`
        } else if (String(imageWrap).endsWith('-right') && w > 0) {
          // right floats position from the right edge: colW − x − width; the
          // 60% float clamp would shift the math, and Word never shrinks a
          // freely positioned picture
          wrapperCss.push(
            `margin-right:calc(100% - ${(tx + w - qt).toFixed(1)}px${shift})`,
            'max-width:none',
          )
        } else {
          wrapperCss.push(`margin-left:${fromBase(tx + qt)}`, 'max-width:none')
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
          tx + qt,
          qt ? Number(imageHeightPx ?? 0) : Number(imageWidthPx ?? 0),
          right,
          0,
          shift,
        )
        if (guard) attrs.style = `${attrs.style ? `${attrs.style};` : ''}${guard}`
      }
    }
    const imgAttrs: Record<string, string> = {
      src: node.attrs.imageSvg ? svgPictureSrc(String(node.attrs.imageSvg)) : String(imageDataUrl),
      class: 'doc-protected-img',
      alt: alt?.text ?? '',
    }
    const fx = node.attrs.imageEffects as ImageEffects | null
    const look = (effects: ImageEffects | null) =>
      pictureLookCss(
        effects,
        Number(imageRotDeg ?? 0),
        Number(imageWidthPx ?? 0),
        Number(imageHeightPx ?? 0),
      )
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
      const filterCss = pictureFilterCss(fx && { ...fx, shadow: undefined })
      const windowLook = look(fx && { shadow: fx.shadow, corners: fx.corners })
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
              style: `position:absolute;inset:0;overflow:hidden${windowLook ? `;${windowLook}` : ''}`,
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
    const lookCss = look(fx)
    if (lookCss) {
      imgAttrs['style'] = `${imgAttrs['style'] ? `${imgAttrs['style']};` : ''}${lookCss}`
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
    const chartAlign = node.attrs.imageAlign
    if (chartAlign === 'center' || chartAlign === 'right')
      attrs.class += ` doc-chart-align-${chartAlign}`
    // caption text sharing the chart's paragraph (SEQ figure numbers) sits under the plot
    const caption = fieldDisplay ? renderFieldSpec(fieldDisplay as FieldDisplay, leftOut) : null
    const chartH = (chartDisplay as ChartDisplay).heightPx
    if (chartH) attrs.style = `${attrs.style ? `${attrs.style};` : ''}--doc-obj-h:${chartH}px`
    // text written before an inline chart shares its line, ahead of the plot
    // (docs-word-fidelity.md, 8); text after it is a caption under the plot
    const before = !!caption && (fieldDisplay as FieldDisplay).beforeDrawing === true
    if (before) attrs.class += ' doc-chart-text-before'
    const captionSpec = caption ? [['div', { class: 'doc-chart-caption' }, caption] as DomSpec] : []
    return [
      'div',
      attrs,
      moveHandleSpec(t('editorMoveChart')),
      ...(before ? captionSpec : []),
      renderChartSpec(chartDisplay as ChartDisplay),
      ...(before ? [] : captionSpec),
      ['span', { class: 'box-resize-handle', contenteditable: 'false', ...NOT_EXPORTED }],
    ]
  }
  if (fieldDisplay) {
    const spec = renderFieldSpec(fieldDisplay as FieldDisplay, leftOut)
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
    const formula = formulaDisplay as FormulaDisplay
    const { align } = formula
    attrs.class += ' doc-protected-formula'
    if (formula.mathml) attrs.class += ' doc-protected-formula-display'
    const own = (node.attrs.anchorLine ?? {}) as Record<string, unknown>
    const [line, space] = [lineDecls(own), spaceDecls(own)]
    const styles = [...line.styles, ...space.styles]
    for (const name of [...line.classes, ...space.classes]) attrs.class += ` ${name}`
    // m:oMathParaPr/m:jc: Word draws a left- or right-justified display equation there,
    // and any other in the centre, whatever the paragraph's style says
    if (align === 'left' || align === 'right') styles.push(`text-align:${align}`)
    else if (formula.mathml) styles.push('text-align:center')
    if (styles.length) attrs.style = styles.join(';')
    return ['div', attrs, moveHandleSpec(t('editorMoveEquation')), renderFormulaSpec(formula)]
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
      [
        'span',
        { class: 'doc-broken-img-frame', style, ...NOT_EXPORTED },
        String(previewText || label || ''),
      ],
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
      { class: 'doc-protected-label', ...NOT_EXPORTED },
      oleCaption ?? String(label || t('editorProtectedContent')),
    ],
  ]
  const preview = textSpecs(leftOut)(String(previewText))
  if (previewText) children.push(['span', { class: 'doc-protected-preview' }, ...preview])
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
      ...NOT_EXPORTED,
      title: label,
      'aria-label': label,
      contenteditable: 'false',
    },
    '↕',
  ]
}

function imageSelectionControlsSpec(): DomSpec[] {
  return IMAGE_RESIZE_HANDLES.map((direction): DomSpec => [
    'span',
    {
      class: `img-resize-handle img-resize-handle-${direction}`,
      'data-resize-handle': direction,
      ...NOT_EXPORTED,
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
      ...NOT_EXPORTED,
      contenteditable: 'false',
      'aria-hidden': 'true',
    },
    '⚓',
  ]
}
