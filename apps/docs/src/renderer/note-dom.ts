// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { textColorValue } from '@gladoffice/docs-core/editor/text-color'
import { textOutlineCssValue } from '@gladoffice/docs-core/editor/text-outline'
import { noteMarkText, type NoteKind } from '@gladoffice/docs-core/note-format'
import { type NoteFlow, type PageNoteItem } from '@gladoffice/docs-core/pagination'
import { cssFontFamily } from '@gladoffice/docs-core/line-metrics'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { setDkColor } from '@gladoffice/docs-core/editor/dark-page'

/** The direction of an area of notes; nothing for horizontal text. */
export const noteFlowStyle = (flow: NoteFlow | undefined) =>
  flow
    ? {
        writingMode: flow.mode === 'btLr' ? 'sideways-lr' : 'vertical-rl',
        textOrientation: flow.mode === 'tbRlV' ? 'sideways' : 'mixed',
      }
    : {}

/** Draws a note, or of one that runs on over pages the lines that stand on this one. */
export function appendPageNote(row: HTMLElement, it: PageNoteItem, kind: NoteKind): void {
  if (it.fromPx === undefined) return appendNoteRuns(row, it, kind)
  row.style.display = 'block'
  row.style.blockSize = `${it.height}px`
  row.style.overflow = 'hidden'
  const whole = row.appendChild(document.createElement('div'))
  whole.style.marginBlockStart = `${-it.fromPx}px`
  appendNoteRuns(whole, it, kind)
}

/** Note entry content: superscript number + styled runs (shared by the canvas gap area and the hidden height measurer) */
export function appendNoteRuns(
  row: HTMLElement,
  it: Omit<PageNoteItem, 'height' | 'id'>,
  kind: NoteKind,
): void {
  // paragraph indents (FootnoteText's hanging indent): text-indent reaches every paragraph
  if (it.indentLeftPx)
    row.style[it.flow ? 'paddingInlineStart' : 'paddingLeft'] = `${it.indentLeftPx}px`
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
      const [size, before, after] = it.flow
        ? ['min-block-size', 'padding-block-start', 'padding-block-end']
        : ['min-height', 'padding-top', 'padding-bottom']
      paragraph.style.cssText = `display:block;${size}:1lh;${before}:${it.spaceBeforePx ?? 0}px;${after}:${it.spaceAfterPx ?? 0}px`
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
    row.style[it.flow ? 'paddingBlockStart' : 'paddingTop'] = `${it.spaceBeforePx ?? 0}px`
    row.style[it.flow ? 'paddingBlockEnd' : 'paddingBottom'] = `${it.spaceAfterPx ?? 0}px`
    row.style.boxSizing = 'border-box'
    const span = document.createElement('span')
    span.textContent = it.text
    // an empty note paragraph still has its line in Word (an empty inline span
    // makes no line box: the entry would reserve its spacing only)
    if (it.noRefMark && !it.text.trim())
      span.style.cssText = `display:block;${it.flow ? 'min-block-size' : 'min-height'}:1lh`
    row.append(span)
  }
}

/**
 * Hidden DOM measurement of one note entry at the renderers' exact styles: the
 * char-width estimate undercounts complex scripts (prod100r4/022 Arabic notes
 * overprinted each other), so reservation and drawing share the DOM wrap truth.
 */
let noteMeasureHost: HTMLDivElement | null = null

type MeasuredNote = Pick<
  PageNoteItem,
  | 'flow'
  | 'no'
  | 'text'
  | 'richParas'
  | 'noRefMark'
  | 'spaceBeforePx'
  | 'spaceAfterPx'
  | 'indentLeftPx'
  | 'indentFirstLinePx'
>

export function measureNoteHeightDom(
  entry: MeasuredNote,
  kind: NoteKind,
  widthPx: number,
  lineHeightPx: number,
  fontSizePt: number,
  fontFamily?: string,
  /** takes where the note's lines end, without its last */
  lineEndsPx?: number[],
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
  const { flow } = entry
  const { writingMode = '', textOrientation = '' } = noteFlowStyle(flow)
  Object.assign(noteMeasureHost.style, { writingMode, textOrientation })
  noteMeasureHost.style.textAutospace = flow ? 'no-autospace' : ''
  noteMeasureHost.style.width = flow ? '' : `${widthPx}px`
  noteMeasureHost.style.height = flow ? `${flow.linePx}px` : ''
  noteMeasureHost.style.fontSize = `${fontSizePt}pt`
  noteMeasureHost.style.lineHeight = `${lineHeightPx}px`
  const row = document.createElement('div')
  appendNoteRuns(row, entry, kind)
  // the renderers' sup style (CSS classes don't reach the detached host)
  const sup = row.querySelector('sup')
  if (sup) {
    sup.style.fontSize = '0.65em'
    sup.style[flow ? 'marginInlineEnd' : 'marginRight'] = '4px'
  }
  noteMeasureHost.replaceChildren(row)
  const box = row.getBoundingClientRect()
  const h = flow ? box.width : box.height
  if (lineEndsPx) lineEndsPx.push(...noteLineEnds(row, flow))
  noteMeasureHost.replaceChildren()
  return h > 0 ? h : null
}

/** Halfway between the middles of two lines, where neither has ink. */
function noteLineEnds(row: HTMLElement, flow: NoteFlow | undefined): number[] {
  const box = row.getBoundingClientRect()
  const middles: number[] = []
  const texts = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  while (texts.nextNode()) {
    // a raised mark stands beside its line's middle
    if (texts.currentNode.parentElement!.closest('sup, [style*="vertical-align"]')) continue
    range.selectNodeContents(texts.currentNode)
    for (const r of range.getClientRects?.() ?? []) {
      if (!flow) middles.push((r.top + r.bottom) / 2 - box.top)
      else {
        const middle = (r.left + r.right) / 2
        middles.push(flow.mode === 'btLr' ? middle - box.left : box.right - middle)
      }
    }
  }
  middles.sort((a, b) => a - b)
  return middles.flatMap((m, i) =>
    i > 0 && m - middles[i - 1] > 4 ? [(m + middles[i - 1]) / 2] : [],
  )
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
  const flow = items[0]?.flow
  Object.assign(wrap.style, noteFlowStyle(flow))
  if (flow) wrap.classList.add('doc-vert-notes')
  if (items[0]?.fromPx) wrap.classList.add('doc-notes-go-on')
  for (const it of items) {
    const row = document.createElement('div')
    row.className = 'page-gap-note'
    row.title = t('appDblclickEditFootnote')
    row.style[flow ? 'minBlockSize' : 'minHeight'] = `${it.height}px`
    // per-note resolved style: the entry's line boxes must match its reservation
    if (it.lineHeightPx) row.style.lineHeight = `${it.lineHeightPx}px`
    if (it.fontSizePt) row.style.fontSize = `${it.fontSizePt}pt`
    if (it.fontFamily) row.style.fontFamily = it.fontFamily
    appendPageNote(row, it, 'footnote')
    row.addEventListener('dblclick', () => onEdit(it.id))
    wrap.appendChild(row)
  }
  return wrap
}
