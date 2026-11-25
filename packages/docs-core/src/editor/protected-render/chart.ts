// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { isCjk } from '../../line-metrics'
import { t } from '../../i18n/locale'
import { lumHex, type ChartDisplay } from '@gladoffice/docx-engine'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import type { DomSpec } from '../extensions/block-attrs'
import {
  preventProtectedLineBreak,
  protectedText,
  type ProtectedContentEditor,
} from '../extensions/protected-editing'

// ---- embedded charts: SVG preview + editable data grid ----

/** Office theme default accent colors, used for new charts / theme-less docs */
const CHART_PALETTE = ['4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47']

/** series/point cycle color; repeat rounds darken like Word (accentN lumMod 60%) */
function chartColor(chart: ChartDisplay, i: number): string {
  const palette = chart.palette?.length ? chart.palette : CHART_PALETTE
  const base = palette[i % palette.length]
  const round = Math.floor(i / palette.length)
  return `#${round > 0 ? lumHex(base, 0.6 ** round, 0) : base}`
}

/** explicit c:ser fill beats the style cycle */
export function seriesColor(chart: ChartDisplay, s: number): string {
  const explicit = chart.series[s]?.color
  return explicit ? `#${explicit}` : chartColor(chart, s)
}

/** per-point fill (pie slices): c:dPt beats the cycle */
export function pointColor(chart: ChartDisplay, s: number, i: number): string {
  const explicit = chart.series[s]?.pointColors?.[i]
  return explicit ? `#${explicit}` : chartColor(chart, i)
}

/**
 * Iterative max/min, for arrays whose length comes from the document. A chart
 * part may declare up to MAX_CHART_CACHE_POINTS cached points while carrying a
 * handful of <c:pt>, and cachePoints densifies the array to the declared count,
 * so `categories` and the series `values` reach this file a million long.
 * Spreading one of those into a Math.max/Math.min call overflows the argument
 * limit (V8 throws at roughly 200k arguments). `seed` carries the extra value
 * the spread call mixed in, and keeps the empty-array results of a bare
 * Math.max() / Math.min() (-Infinity / Infinity).
 */
export function maxNum(values: ArrayLike<number>, seed: number): number {
  let out = seed
  for (let i = 0; i < values.length; i++) out = Math.max(out, values[i])
  return out
}

export function minNum(values: ArrayLike<number>, seed: number): number {
  let out = seed
  for (let i = 0; i < values.length; i++) out = Math.min(out, values[i])
  return out
}

/**
 * Chart preview + data grid. The grid is a chart data sheet
 * (rows = series, columns = categories); its cells and the title become
 * editable on double-click, everything else stays protected.
 */
export function renderChartSpec(chart: ChartDisplay): DomSpec {
  const frame: DomSpec[] = []
  if (chart.title !== undefined) {
    const titleCss = [
      chart.titleFontPt !== undefined
        ? `font-size:${chart.titleFontPt}pt;height:${chartTitleRowPx(chart)}px;` +
          `line-height:${Math.round(chart.titleFontPt * PT_TO_PX * 1.2)}px`
        : '',
      chart.titleColor ? `color:#${chart.titleColor}` : '',
    ].filter(Boolean)
    const titleStyle: Record<string, string> = titleCss.length ? { style: titleCss.join(';') } : {}
    frame.push([
      'div',
      { class: 'doc-chart-title', contenteditable: 'false', ...titleStyle },
      chart.title || '\u00a0',
    ])
  }
  // SVG preview drawn imperatively after mount (renderSpec has no SVG namespace)
  // its height is reserved: the drawing loads on first use (chart-svg.ts), and the block
  // must not grow under the pagination when it arrives
  frame.push([
    'div',
    {
      class: 'doc-chart-canvas',
      style: `min-height:${Math.max(0, (chart.heightPx ?? 240) - chartTitleRowPx(chart))}px`,
    },
  ])
  // the chart-area border encloses title + plot; an inset shadow keeps the
  // wp:extent box size, which a CSS border would grow
  const children: DomSpec[] = [
    [
      'div',
      {
        class: 'doc-chart-frame',
        style:
          `width:${chartPlotWidth(chart)}px` +
          (chart.frameLine ? `;box-shadow:inset 0 0 0 1px #${chart.frameLine}` : '') +
          (chart.frameFill ? `;background:#${chart.frameFill}` : ''),
      },
      ...frame,
    ],
  ]

  const colCount = maxNum(
    chart.series.map((s) => s.values.length),
    chart.categories.length,
  )
  const headCells: DomSpec[] = [['th', { class: 'doc-chart-corner' }, '\u00a0']]
  for (let c = 0; c < colCount; c++) {
    headCells.push([
      'th',
      { class: 'doc-chart-cell doc-chart-cat', 'data-cat': String(c), contenteditable: 'false' },
      chart.categories[c] || '\u00a0',
    ])
  }
  const rows: DomSpec[] = [['tr', {}, ...headCells]]
  chart.series.forEach((ser, s) => {
    const cells: DomSpec[] = [
      [
        'th',
        {
          class: `doc-chart-name${ser.name !== undefined ? ' doc-chart-cell' : ''}`,
          'data-ser': String(s),
          contenteditable: 'false',
          style: `border-left-color:${seriesColor(chart, s)}`,
        },
        ser.name ?? t('editorChartSeries', { num: s + 1 }),
      ],
    ]
    for (let c = 0; c < colCount; c++) {
      const value = ser.values[c]
      cells.push([
        'td',
        {
          // cache gaps have no pt to patch; they stay read-only
          class: value === null ? 'doc-chart-gap' : 'doc-chart-cell doc-chart-val',
          'data-ser': String(s),
          'data-val': String(c),
          contenteditable: 'false',
        },
        value === null || value === undefined ? '' : String(value),
      ])
    }
    rows.push(['tr', {}, ...cells])
  })
  children.push(['table', { class: 'doc-chart-data' }, ...rows])

  return ['div', { class: 'doc-chart' }, ...children]
}

export const SVG_NS = 'http://www.w3.org/2000/svg'

/** round up to a 1/2/5×10ⁿ "nice" axis step */
export function niceStep(target: number): number {
  const pow = 10 ** Math.floor(Math.log10(Math.max(target, 1e-9)))
  const n = target / pow
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow
}

export interface ChartGeom {
  width: number
  height: number
  left: number
  right: number
  top: number
  bottom: number
  /** side-legend gutters; pies center in the remaining box (axes use left/right) */
  sideLeft?: number
  sideRight?: number
  /** a data table under the plot carries the category texts */
  noCatLabels?: boolean
  /** axis tick-label size in px (explicit c:txPr sz, else 10) */
  labelPx?: number
}

export function chartPlotWidth(chart: ChartDisplay): number {
  return Math.min(chart.widthPx ?? 560, CHART_MAX_WIDTH_PX)
}

/** widest a chart draws at; the resize handle clamps to this too so mouseup never snaps back */
export const CHART_MAX_WIDTH_PX = 660

/** height of the title row above the plot SVG; heightPx = title row + plot,
 * so the resize write-back must add it before storing the measured SVG height */
export const CHART_TITLE_ROW_PX = 22
export const PT_TO_PX = 96 / 72

/** estimated text advance at a font size: CJK glyphs ~1em, Latin ~0.7em (0.55em at title sizes) */
export function chartTextPx(text: string, fontPx: number, latinEm = 0.7): number {
  return [...text].reduce((w, ch) => w + fontPx * (isCjk(ch.codePointAt(0) ?? 0) ? 1 : latinEm), 0)
}

/** greedy word wrap (CJK breaks anywhere) for category labels that overflow their slot */
export function wrapChartText(text: string, maxPx: number, fontPx: number): string[] {
  const lines: string[] = []
  let cur = ''
  for (const ch of text) {
    if (cur && chartTextPx(cur + ch, fontPx) > maxPx && lines.length < 2) {
      const space = cur.lastIndexOf(' ')
      if (space > 0 && !isCjk(ch.codePointAt(0) ?? 0)) {
        lines.push(cur.slice(0, space))
        cur = cur.slice(space + 1) + ch
      } else {
        lines.push(cur)
        cur = ch
      }
    } else cur += ch
  }
  if (cur) lines.push(cur)
  return lines.length ? lines : [text]
}

/** title row height; an explicit c:title size wraps inside the chart width like Word */
export function chartTitleRowPx(chart: ChartDisplay): number {
  if (chart.title === undefined) return 0
  if (chart.titleFontPt === undefined) return CHART_TITLE_ROW_PX
  const fontPx = chart.titleFontPt * PT_TO_PX
  const lines = Math.max(
    1,
    Math.ceil(chartTextPx(chart.title, fontPx, 0.55) / Math.max(1, chartPlotWidth(chart) - 16)),
  )
  return Math.round(lines * fontPx * 1.2 + 6)
}

/** inline size/color of document-authored chart text (beats the class defaults) */
export function chartTextStyle(fontPt?: number, color?: string): Record<string, string> {
  const decls: string[] = []
  if (fontPt !== undefined) decls.push(`font-size:${Math.round(fontPt * PT_TO_PX * 10) / 10}px`)
  if (color) decls.push(`fill:#${color}`)
  return decls.length ? { style: decls.join(';') } : {}
}

/** c:numFmt subset for data labels: decimals from the 0s after '.', ',' switches grouping on */
export function formatDataLabel(value: number, fmt?: string): string {
  if (!fmt || fmt === 'General') return formatAxisValue(value)
  const decimals = /\.(0+)/.exec(fmt)?.[1].length ?? 0
  const [int, frac] = Math.abs(value).toFixed(decimals).split('.')
  const grouped = fmt.includes(',') ? int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : int
  return (value < 0 ? '-' : '') + grouped + (frac ? `.${frac}` : '')
}

export function formatAxisValue(v: number): string {
  const rounded = Math.round(v * 100) / 100
  return Math.abs(rounded) >= 1000 ? String(Math.round(rounded)) : String(rounded)
}

/** Edit chart title / series names / category labels / cached values in place. */
export function wireChartEditing(
  dom: HTMLElement,
  getNode: () => PmNode,
  getPos: () => number | undefined,
  view: EditorView,
): (ProtectedContentEditor & { cleanup(): void }) | null {
  const chart = getNode().attrs.chartDisplay as ChartDisplay | null
  if (!chart) return null
  const targets = Array.from(dom.querySelectorAll<HTMLElement>('.doc-chart-cell, .doc-chart-title'))
  if (targets.length === 0) return null

  const setEditable = (editable: boolean) => {
    for (const target of targets)
      target.setAttribute('contenteditable', editable ? 'true' : 'false')
  }
  const commit = () => {
    const current = getNode()
    const model = current.attrs.chartDisplay as ChartDisplay | null
    if (!model) return
    const next: ChartDisplay = {
      ...model,
      categories: [...model.categories],
      series: model.series.map((s) => ({ ...s, values: [...s.values] })),
    }
    const title = dom.querySelector<HTMLElement>('.doc-chart-title')
    if (title && next.title !== undefined) next.title = protectedText(title).trim()
    for (const cat of Array.from(dom.querySelectorAll<HTMLElement>('.doc-chart-cat'))) {
      const c = parseInt(cat.dataset.cat ?? '', 10)
      if (c >= 0 && c < next.categories.length) next.categories[c] = protectedText(cat).trim()
    }
    for (const name of Array.from(
      dom.querySelectorAll<HTMLElement>('.doc-chart-name.doc-chart-cell'),
    )) {
      const s = parseInt(name.dataset.ser ?? '', 10)
      if (next.series[s]) next.series[s].name = protectedText(name).trim()
    }
    for (const cell of Array.from(dom.querySelectorAll<HTMLElement>('.doc-chart-val'))) {
      const s = parseInt(cell.dataset.ser ?? '', 10)
      const c = parseInt(cell.dataset.val ?? '', 10)
      const ser = next.series[s]
      if (!ser || c < 0 || c >= ser.values.length) continue
      const parsed = Number(protectedText(cell).trim().replace(/,/g, ''))
      // unparseable input keeps the original number instead of corrupting the cache
      if (Number.isFinite(parsed)) ser.values[c] = parsed
    }
    if (JSON.stringify(next) === JSON.stringify(model)) return
    const pos = getPos()
    if (typeof pos !== 'number') return
    view.dispatch(
      view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, chartDisplay: next }),
    )
  }
  for (const target of targets) target.addEventListener('keydown', preventProtectedLineBreak)
  window.addEventListener('ai-docs-commit-tables', commit)
  return {
    setEditable,
    commit,
    cleanup: () => {
      for (const target of targets) target.removeEventListener('keydown', preventProtectedLineBreak)
      window.removeEventListener('ai-docs-commit-tables', commit)
    },
  }
}
