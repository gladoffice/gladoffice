// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  PAGE_MARK,
  SECTION_PAGES_MARK,
  TOTAL_PAGES_MARK,
  type HeaderFooter,
  type HfImage,
  type HfParagraph,
  type Run,
} from '@gladoffice/docx-engine'
import { setDkBackground, setDkBorder } from '../dark-page'
import { INLINE_RULE_CLASS, inlineRuleDecls } from '../inline-rule'
import { hfParasOf, hfPictureLine } from '../hf-text'
import { mapHfRuns, withHfFieldResults, withHfStyleRuns } from '../../layout-fields'
import { runAsOriginal } from '../revision-view'
import {
  paraBorderCss,
  paraBorderPadding,
  hfCellGeometry,
  hfRowStyle,
  hfParaIndentStyle,
  hfCellParaStyle,
  assignStyle,
  applyRunStyle,
} from './cell-style'
import {
  hfTabLines,
  hfTabOverflowPx,
  hfTabLeadNeedsStrut,
  hfTabSegImageHeightPx,
  hfCellTabLines,
  hfCellSegStyle,
  hfSegLeftCss,
  hfLeadIndentCss,
  hfParaLineHeightCss,
  hfDeclaredStrutPt,
} from './tabs'
import { hfUsesLegacyHash } from './reserved-height'
import {
  hfImgNode,
  type HfStripGeom,
  hfTextBoxStyle,
  hfImageHangsOnPara,
  hfParaAnchorImages,
  hfAnchoredImgStyle,
  hfBoxAnchorEl,
  hfTextBoxClass,
} from './floats'

/** a line's text, pictures and rules, in their order */
function appendRuns(
  runs: Run[],
  host: HTMLElement,
  display: (text: string) => string,
  imgClass?: string,
): void {
  for (const run of runs) {
    if (run.image?.rule) {
      const rule = document.createElement('span')
      rule.className = INLINE_RULE_CLASS
      rule.style.cssText = inlineRuleDecls({
        ...run.image.rule,
        sizeHalfPoints: run.sizeHalfPoints,
      }).join(';')
      host.append(rule)
      if (!run.text) continue
    } else if (run.image) {
      // an image run without a picture is a drawing the model carries unseen
      if (run.image.dataUrl) {
        const im = hfImgNode(run.image)
        if (imgClass) im.classList.add(imgClass)
        host.append(im)
      }
      if (!run.text) continue
    }
    const span = document.createElement('span')
    span.textContent = display(run.text)
    applyRunStyle(span, run)
    host.append(span)
  }
}

export function makeGapHfEl(opts: {
  kind: 'header' | 'footer'
  value: HeaderFooter
  images?: HfImage[]
  /** page number shown for the PAGE marker (may be a section-formatted string) */
  pageNo: number | string
  /** total page count shown for the NUMPAGES marker */
  pageTotal: number
  /** page geometry: floating textboxes render at their anchor position (absent: stacked) */
  geom?: HfStripGeom
  /** this page's result of a field run (STYLEREF), null = the cached text (docs-layout-fields.md) */
  fieldText?: (instr: string) => string | null
  /** the Original markup view: tracked format changes drawn as rejected */
  original?: boolean
}): HTMLElement {
  const { kind, images, pageNo, pageTotal, geom } = opts
  const fielded = opts.fieldText ? withHfFieldResults(opts.value, opts.fieldText) : opts.value
  const count = opts.fieldText?.('SECTIONPAGES') ?? opts.value.fieldResults?.sectionPages
  const shown =
    count == null
      ? mapHfRuns(fielded, (r) =>
          r.sectionPagesResult === undefined ? r : { ...r, text: r.sectionPagesResult },
        )
      : fielded
  const value = withHfStyleRuns(opts.original ? mapHfRuns(shown, runAsOriginal) : shown)
  const legacyHash = hfUsesLegacyHash(value)
  const display = (text: string) => {
    const substituted = text
      .replaceAll(SECTION_PAGES_MARK, () => String(count ?? ''))
      .replaceAll(TOTAL_PAGES_MARK, String(pageTotal))
      .replaceAll(PAGE_MARK, String(pageNo))
    return legacyHash ? substituted.replace('#', String(pageNo)) : substituted
  }
  const wrap = document.createElement('div')
  wrap.className = `page-hf page-hf-${kind} page-gap-hf`
  wrap.contentEditable = 'false'
  // Word sizes strip lines by their runs — the strip base is only the fallback
  // for runs without w:sz. When every text run declares a size, the strip font
  // (the em behind every strut/empty-line line-height) takes it, shrink-only
  // (growth would over-reserve push-down, prod_008/091). SAS prod_043: an
  // all-8pt header measured at the 10.5pt strut pushed the body top ~1px and
  // cost every two-column page its 42nd grid row (+1 page).
  const strutPt = hfDeclaredStrutPt(hfParasOf(value, images))
  if (strutPt != null) wrap.style.fontSize = `min(${strutPt}pt, var(--hf-default-fs, 10.5pt))`
  const stacked = (images ?? []).filter((img) => !img.floating)
  if (stacked.length > 0) {
    const imgWrap = document.createElement('div')
    imgWrap.className = 'page-hf-images'
    if (stacked[0].align === 'right') imgWrap.style.justifyContent = 'flex-end'
    else if (stacked[0].align === 'center') imgWrap.style.justifyContent = 'center'
    for (const img of stacked) {
      imgWrap.append(hfImgNode(img))
    }
    wrap.append(imgWrap)
  }
  // consecutive paragraphs of one floating textbox share a positioned host
  let boxHost: HTMLElement | null = null
  let boxId: number | undefined
  const paraEls: HTMLElement[] = []
  const paras = hfParasOf(value, images)
  const spacing = hfStackedSpacingPx(paras)
  let tabOver = 0
  for (const [index, para] of paras.entries()) {
    if (para.box?.id !== boxId) {
      boxId = para.box?.id
      boxHost = null
      const css = para.box && geom ? hfTextBoxStyle(para.box, kind, geom) : null
      if (css) {
        const box = para.box!
        boxHost = document.createElement('div')
        boxHost.className = hfTextBoxClass(box)
        Object.assign(boxHost.style, css)
        if (box.fill) setDkBackground(boxHost, `#${box.fill}`)
        if (css.border) for (const side of 'tblr') setDkBorder(boxHost, side as 't', css.border)
        wrap.classList.add('page-hf-has-boxes')
        if (box.behind) wrap.classList.add('page-hf-has-behind-boxes')
        // a box sharing its paragraph with text hangs off that paragraph
        const anchor = hfBoxAnchorEl(box, paraEls)
        if (anchor) anchor.classList.add('page-hf-anchor')
        ;(anchor ?? wrap).append(boxHost)
      }
    }
    const host = boxHost ?? wrap
    const p = document.createElement('div')
    paraEls[index] = p
    p.className = 'page-hf-para'
    const lh = hfParaLineHeightCss(para)
    if (lh) p.style.lineHeight = lh
    // each paragraph's own runs size its lines, under a larger one elsewhere in
    // the strip too (FDO78292's 10 pt footer lines below a 20 pt line); shrink-only
    const paraStrutPt = para.cells ? null : hfDeclaredStrutPt([para])
    if (paraStrutPt != null && paraStrutPt !== strutPt)
      p.style.fontSize = `min(${paraStrutPt}pt, var(--hf-default-fs, 10.5pt))`
    // floating-box content: displayed in the strip, but the push-down probe
    // excludes it (Word draws it at the anchor, off the strip flow)
    if (para.boxAnchored) p.classList.add('page-hf-box-anchored')
    const sp = spacing[index]
    if (sp.top) p.style.marginTop = `${sp.top}px`
    if (sp.bottom) p.style.marginBottom = `${sp.bottom}px`
    if (para.cells) {
      // layout-table row: flex columns sized by the cell widths
      p.classList.add('page-hf-row')
      Object.assign(p.style, hfRowStyle(para.row))
      for (const cell of para.cells) {
        const cellEl = document.createElement('div')
        cellEl.className = 'page-hf-cell'
        const geom = hfCellGeometry(cell)
        Object.assign(cellEl.style, geom.style)
        /* document content colors (w:shd / borders); the dark page reads the --dk-* twins */
        if (cell.fill) {
          cellEl.style.backgroundColor = `#${cell.fill}`
          setDkBackground(cellEl, `#${cell.fill}`)
        }
        for (const [side, css] of Object.entries(geom.borders)) {
          setDkBorder(cellEl, side as 't' | 'b' | 'l' | 'r', css)
        }
        // one block line per cell paragraph (Word stacks them; a lone empty
        // paragraph still reserves its line inside a shaded cell)
        const paras = cell.paras.length > 0 ? cell.paras : [[]]
        paras.forEach((runs, k) => {
          const props = cell.paraProps?.[k]
          const tabLines = hfCellTabLines(runs, props, geom, para.row, display)
          if (!tabLines) {
            const paraEl = document.createElement('div')
            paraEl.className = 'page-hf-cell-para'
            assignStyle(paraEl, hfCellParaStyle(props, undefined, runs))
            if (runs.length === 0) paraEl.textContent = ' '
            appendRuns(runs, paraEl, display, 'page-hf-cell-img')
            cellEl.append(paraEl)
            return
          }
          tabLines.forEach((line, m) => {
            const paraEl = document.createElement('div')
            paraEl.className = 'page-hf-cell-para page-hf-tabbed'
            const pos = { first: m === 0, last: m === tabLines.length - 1 }
            assignStyle(paraEl, hfCellParaStyle(props, pos, runs))
            paraEl.style.textAlign = 'left'
            if (line.minHeightPt) paraEl.style.minHeight = `${line.minHeightPt}pt`
            appendRuns(line.lead, paraEl, display, 'page-hf-cell-img')
            for (const seg of line.segments) {
              const segEl = document.createElement('span')
              segEl.className = `page-hf-tabseg page-hf-tabseg-${seg.anchor}`
              Object.assign(segEl.style, hfCellSegStyle(seg))
              appendRuns(seg.runs, segEl, display, 'page-hf-cell-img')
              paraEl.append(segEl)
            }
            cellEl.append(paraEl)
          })
        })
        p.append(cellEl)
      }
      host.append(p)
      continue
    }
    if (para.bidi) p.style.direction = 'rtl'
    Object.assign(p.style, hfParaIndentStyle(para))
    if (para.align) {
      p.style.textAlign =
        para.align === 'left' || para.align === 'center' || para.align === 'right'
          ? para.align
          : 'justify'
    }
    // frame placement wins over the paragraph's own jc (the frame is narrower
    // than the column; its x position is what the reader sees)
    if (para.frameXAlign) {
      p.classList.add('page-hf-frame')
      p.style.textAlign = para.frameXAlign
    }
    /* document content colors (w:shd / w:pBdr); mirrors the body paragraph path,
       including the --dk-* twins the dark page reads */
    if (para.shadingFill) {
      p.style.backgroundColor = `#${para.shadingFill}`
      setDkBackground(p, `#${para.shadingFill}`)
    }
    if (para.borders) {
      const line = (side: 't' | 'b' | 'l' | 'r') => paraBorderCss(para.borderLines?.[side])
      if (para.borders.includes('t')) {
        p.style.borderTop = line('t')
        setDkBorder(p, 't', line('t'))
      }
      if (para.borders.includes('b')) {
        p.style.borderBottom = line('b')
        setDkBorder(p, 'b', line('b'))
      }
      if (para.borders.includes('l')) {
        p.style.borderLeft = line('l')
        setDkBorder(p, 'l', line('l'))
      }
      if (para.borders.includes('r')) {
        p.style.borderRight = line('r')
        setDkBorder(p, 'r', line('r'))
      }
      Object.assign(p.style, paraBorderPadding(para.borders, para.borderLines))
    }
    const tabLines = hfTabLines(para, display)
    if (tabLines) {
      tabOver = Math.max(tabOver, hfTabOverflowPx(tabLines, geom))
      // a w:br paragraph stacks one positioned line per break inside the
      // paragraph block (which keeps the spacing and borders)
      const single = tabLines.length === 1
      for (const tabbed of tabLines) {
        const line = single ? p : document.createElement('div')
        line.classList.add('page-hf-tabbed')
        if (tabbed.minHeightPt) line.style.minHeight = `${tabbed.minHeightPt}pt`
        // tab layout happens in left-aligned space; w:jc becomes an explicit shift
        line.style.textAlign = 'left'
        const leadIndent = hfLeadIndentCss(tabbed)
        if (leadIndent) line.style.textIndent = leadIndent
        if (hfTabLeadNeedsStrut(tabbed)) line.append('\u200b')
        const pictureHeight = hfTabSegImageHeightPx(tabbed)
        if (pictureHeight > 0) {
          // on the line's baseline, as the picture beside it
          const strut = document.createElement('span')
          strut.className = 'page-hf-tab-strut'
          strut.style.cssText = `display: inline-block; width: 0; height: ${pictureHeight}px`
          line.append(strut)
        }
        appendRuns(tabbed.lead, line, display)
        for (const seg of tabbed.segments) {
          if (seg.leader) {
            const { kind, from, to } = seg.leader
            const leader = document.createElement('span')
            leader.className = `doc-tab-leader-${kind}`
            leader.style.cssText = `position:absolute;left:${from};width:calc(${to} - ${from});height:1lh;text-indent:0`
            if (leadIndent) leader.style.marginLeft = leadIndent
            line.append(leader)
          }
          const segEl = document.createElement('span')
          segEl.className = `page-hf-tabseg page-hf-tabseg-${seg.anchor}`
          segEl.style.left = hfSegLeftCss(seg, tabbed)
          if (seg.runs.some((r) => r.image && !r.image.rule)) segEl.style.top = '0'
          appendRuns(seg.runs, segEl, display)
          line.append(segEl)
        }
        if (!single) p.append(line)
      }
      host.append(p)
      continue
    }
    if (para.runs.length === 0) {
      p.textContent = ' '
      if (para.emptyRunSizeHalfPoints) p.style.fontSize = `${para.emptyRunSizeHalfPoints / 2}pt`
    }
    // Word lays a run's picture out in its line; the part's list (images) holds only the others
    const pictureLine = hfPictureLine(para)
    if (pictureLine && geom) {
      // Word draws a picture wider than the column into the right margin, cut at the paper edge
      const end =
        (para.indentLeft ?? 0) / 15 + para.runs.reduce((w, r) => w + (r.image?.widthPx ?? 0), 0)
      const column = geom.pageW - geom.marginLeft - geom.marginRight
      tabOver = Math.max(
        tabOver,
        Math.min(Math.max(0, end - column), Math.max(0, geom.marginRight)),
      )
    }
    appendRuns(para.runs, p, display, pictureLine ? 'page-hf-line-img' : undefined)
    host.append(p)
  }
  if (tabOver > 0) wrap.style.setProperty('--hf-tab-over', `${tabOver.toFixed(1)}px`)
  const lineAnchors = hfParaAnchorImages(paras)
  for (const img of [...(images ?? []).filter(hfImageHangsOnPara), ...lineAnchors]) {
    const anchor = paraEls[img.anchorPara!]
    if (!anchor) continue
    anchor.classList.add('page-hf-anchor')
    const el = hfImgNode(img)
    assignStyle(el, hfAnchoredImgStyle(img, geom))
    if (lineAnchors.includes(img)) {
      // its X counts from the column, not the paragraph's indent; the strip opens its overflow
      // as for a text box, and a wrapped one pushes the body (hfReservedHeightPx)
      el.style.left = `calc(${el.style.left} - ${anchor.style.marginInlineStart || '0px'})`
      wrap.classList.add('page-hf-has-boxes')
      if (img.behind) wrap.classList.add('page-hf-has-behind-boxes')
      else if (img.wrap && img.wrap !== 'none') el.classList.add('page-hf-pushes')
    }
    anchor.append(el)
  }
  return wrap
}

/**
 * Word stacks w:spacing before/after of consecutive strip paragraphs (no
 * CSS-style collapsing): each paragraph's top margin carries the previous
 * paragraph's after, a layout-table row consumes the carry ahead of itself,
 * the last flow paragraph keeps its own after; anchored-box paragraphs are
 * drawn at the anchor and stay out of the flow. Shared by the canvas gap strip
 * and the preview/export strip so both reserve the same height.
 */
export function hfStackedSpacingPx(
  paras: readonly HfParagraph[],
): Array<{ top?: number; bottom?: number }> {
  const out: Array<{ top?: number; bottom?: number }> = paras.map(() => ({}))
  let carry = 0
  let lastFlow = -1
  paras.forEach((para, i) => {
    if (para.boxAnchored) return
    if (para.cells) {
      if (carry > 0) out[i].top = carry / 15
      carry = 0
      return
    }
    const before = carry + (para.spaceBefore ?? 0)
    if (before > 0) out[i].top = before / 15
    carry = para.spaceAfter ?? 0
    lastFlow = i
  })
  if (lastFlow >= 0 && carry > 0) out[lastFlow].bottom = carry / 15
  return out
}
