// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { textColorValue } from '@gladoffice/docs-core/editor/text-color'
import { textOutlineCssValue } from '@gladoffice/docs-core/editor/text-outline'
import { noteMarkText, type NoteKind } from '@gladoffice/docs-core/note-format'
import { type PageNoteItem } from '@gladoffice/docs-core/pagination'
import { cssFontFamily } from '@gladoffice/docs-core/line-metrics'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { setDkColor } from '@gladoffice/docs-core/editor/dark-page'

/** Note entry content: superscript number + styled runs (shared by the canvas gap area and the hidden height measurer) */
export function appendNoteRuns(
  row: HTMLElement,
  it: Omit<PageNoteItem, 'height' | 'id'>,
  kind: NoteKind,
): void {
  // paragraph indents (FootnoteText's hanging indent): text-indent reaches every paragraph
  if (it.indentLeftPx) row.style.paddingLeft = `${it.indentLeftPx}px`
  if (it.indentFirstLinePx) row.style.textIndent = `${it.indentFirstLinePx}px`
  if (!it.noRefMark) {
    const sup = document.createElement('sup')
    sup.textContent = noteMarkText(kind, it.no)
    // a raised run never lifts its line in Word (body text: doc-style-css)
    sup.style.lineHeight = '0'
    row.append(sup)
  }
  // a note's paragraph runs the way of its first letter, as it is saved (docx-engine, notes.ts)
  row.dir = 'auto'
  if (it.richParas || it.text.includes('\n')) {
    const paras: NonNullable<PageNoteItem['richParas']> =
      it.richParas ?? it.text.split('\n').map((text) => [{ text }])
    paras.forEach((para, pi) => {
      const paragraph = document.createElement('span')
      paragraph.dir = 'auto'
      paragraph.style.cssText = `display:block;min-height:1lh;padding-top:${it.spaceBeforePx ?? 0}px;padding-bottom:${it.spaceAfterPx ?? 0}px`
      if (pi === 0 && !it.noRefMark) paragraph.append(row.firstChild!)
      row.append(paragraph)
      for (const run of para) {
        if (run.hidden) continue
        const span = document.createElement('span')
        span.textContent = run.label ?? run.text
        if (run.bold) span.style.fontWeight = '600'
        if (run.italic) span.style.fontStyle = 'italic'
        const deco = [
          run.underline && 'underline',
          (run.strike || run.del) && 'line-through',
        ].filter(Boolean)
        if (deco.length > 0) span.style.textDecoration = deco.join(' ')
        if (run.color) {
          span.style.color = textColorValue(run.color)
          // dark-page twin; the authored color stays the declaration
          if (run.color !== 'auto') setDkColor(span, run.color)
        }
        if (run.sizeHalfPoints) span.style.fontSize = `${run.sizeHalfPoints / 2}pt`
        if (run.vertAlign) {
          span.style.verticalAlign = run.vertAlign === 'superscript' ? 'super' : 'sub'
          span.style.fontSize = '0.65em'
          span.style.lineHeight = '0'
        }
        if (run.fontAscii) span.style.fontFamily = cssFontFamily(run.fontAscii)
        if (run.textOutline) span.style.webkitTextStroke = textOutlineCssValue(run.textOutline)
        if (run.caps === 'all') span.style.textTransform = 'uppercase'
        else if (run.caps === 'small') span.style.fontVariantCaps = 'small-caps'
        paragraph.append(span)
      }
    })
  } else {
    row.style.paddingTop = `${it.spaceBeforePx ?? 0}px`
    row.style.paddingBottom = `${it.spaceAfterPx ?? 0}px`
    row.style.boxSizing = 'border-box'
    const span = document.createElement('span')
    span.textContent = it.text
    // an empty note paragraph still has its line in Word (an empty inline span
    // makes no line box: the entry would reserve its spacing only)
    if (it.noRefMark && !it.text.trim()) span.style.cssText = 'display:block;min-height:1lh'
    row.append(span)
  }
}

/**
 * Hidden DOM measurement of one note entry at the renderers' exact styles: the
 * char-width estimate undercounts complex scripts (prod100r4/022 Arabic notes
 * overprinted each other), so reservation and drawing share the DOM wrap truth.
 */
let noteMeasureHost: HTMLDivElement | null = null

export function measureNoteHeightDom(
  entry: Pick<
    PageNoteItem,
    | 'no'
    | 'text'
    | 'richParas'
    | 'noRefMark'
    | 'spaceBeforePx'
    | 'spaceAfterPx'
    | 'indentLeftPx'
    | 'indentFirstLinePx'
  >,
  kind: NoteKind,
  widthPx: number,
  lineHeightPx: number,
  fontSizePt: number,
  fontFamily?: string,
): number | null {
  if (typeof document === 'undefined' || !document.body || widthPx <= 0) return null
  if (!noteMeasureHost || !noteMeasureHost.isConnected) {
    noteMeasureHost = document.createElement('div')
    noteMeasureHost.style.cssText =
      'position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none;text-align:left;text-indent:0;'
    document.body.appendChild(noteMeasureHost)
  }
  noteMeasureHost.style.fontFamily =
    fontFamily ?? "Calibri, 'DengXian', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif"
  noteMeasureHost.style.width = `${widthPx}px`
  noteMeasureHost.style.fontSize = `${fontSizePt}pt`
  noteMeasureHost.style.lineHeight = `${lineHeightPx}px`
  const row = document.createElement('div')
  appendNoteRuns(row, entry, kind)
  // the renderers' sup style (CSS classes don't reach the detached host)
  const sup = row.querySelector('sup')
  if (sup) {
    sup.style.fontSize = '0.65em'
    sup.style.marginRight = '4px'
  }
  noteMeasureHost.replaceChildren(row)
  const h = row.getBoundingClientRect().height
  noteMeasureHost.replaceChildren()
  return h > 0 ? h : null
}

/** Footnote area at the top of a page gap (previous page's bottom): absolutely positioned in the content area, double-click an entry to edit */
export function makeGapNotesEl(
  items: PageNoteItem[],
  leftPx: number,
  widthPx: number,
  heightPx: number,
  lineHeightPx: number,
  onEdit: (id: string) => void,
): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'page-gap-notes'
  wrap.style.left = `${leftPx}px`
  // paper x: block gaps start at the paper edge, mid-paragraph gaps at their page's
  // edge — alignGapHfStrips re-anchors from the actual gap origin
  wrap.dataset.paperX = leftPx.toFixed(1)
  wrap.style.width = `${widthPx}px`
  wrap.style.height = `${heightPx}px`
  // same line height as the reservation model; min-height keeps rows at the
  // reserved size while letting long entries overflow instead of clipping
  wrap.style.lineHeight = `${lineHeightPx}px`
  for (const it of items) {
    const row = document.createElement('div')
    row.className = 'page-gap-note'
    row.title = t('appDblclickEditFootnote')
    row.style.minHeight = `${it.height}px`
    // per-note resolved style: the entry's line boxes must match its reservation
    if (it.lineHeightPx) row.style.lineHeight = `${it.lineHeightPx}px`
    if (it.fontSizePt) row.style.fontSize = `${it.fontSizePt}pt`
    if (it.fontFamily) row.style.fontFamily = it.fontFamily
    appendNoteRuns(row, it, 'footnote')
    row.addEventListener('dblclick', () => onEdit(it.id))
    wrap.appendChild(row)
  }
  return wrap
}
