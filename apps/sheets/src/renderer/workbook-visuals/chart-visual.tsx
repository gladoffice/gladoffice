// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { useState, useRef, useEffect, useSyncExternalStore, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { useDismissablePopover, Dropdown } from '@gladoffice/ui'
import { menuAt } from '@gladoffice/ui/menu-position'
import { blanksOf } from '@gladoffice/xlsx-gateway/glad/chart-values'
import {
  applyChartStateEdit,
  chartCategoryFormat,
  chartSupportsDataLabels,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { ColorDropdown } from '../ColorDropdown'
import { t } from '../i18n/locale'
import type { WorkbookVisualObject } from '../../shared/desktop-api'
import type { ChartEditData, ChartElementRef, ChartVectorRead } from '../panel-models'
import { chartAreaInk, type ChartAxisText, type ChartTextBox, CHAR_EM } from '../chart-text-scale'
import {
  subscribeChartElementSelection,
  getChartElementSelection,
  setChartElementSelection,
  convertibleType,
  requestChartDialog,
  trackChartEditorOpen,
} from '../visual-state'
import { type ChartEditing, type SeriesLike, chartColors, seriesColor } from './install'
import type { ShapeFrame } from './editable-frame'
import { BarChart } from './bar-chart'
import {
  comboLineIndices,
  comboBarIndices,
  comboCategorySeries,
  legendUsesLineSwatches,
  legendSwatchColor,
} from './chart-parts'
import { formatAxisValue } from './chart-numbers'
import { errorBarsFromCells } from './error-bars'
import { RadarChart, AreaChart, LineChart } from './line-charts'
import { PieChart, ScatterChart, truncateLabel } from './scatter-pie'

export type ChartMetadata = NonNullable<WorkbookVisualObject['chart']>
export type ChartSeries = ChartMetadata['series'][number]
export type PointLabel = NonNullable<ChartSeries['pointLabels']>[number]

interface SeriesFromCells {
  values: readonly number[] | null
  blanks?: number[]
  categories: readonly string[] | null
  name: string | null
  errorBars: ChartSeries['errorBars']
  bubbles: ChartSeries['bubbles']
}

const CHART_TYPE_OPTIONS = [
  { value: 'column', labelKey: 'appChartColumn' },
  { value: 'bar', labelKey: 'appChartBar' },
  { value: 'line', labelKey: 'appChartLine' },
  { value: 'area', labelKey: 'appChartTypeArea' },
  { value: 'pie', labelKey: 'appChartPie' },
  { value: 'doughnut', labelKey: 'appChartDoughnut' },
] as const

/// Applies journaled edits over the parsed chart cache so the on-screen
/// chart previews the pending save (shared with the baked-edit path).
function withChartEdit(chart: ChartMetadata, edit: ChartEditData | undefined): ChartMetadata {
  return applyChartStateEdit(chart, edit) as ChartMetadata
}

/// Excel narrowing: first click on a series member selects the series, a
/// second click on the same series narrows to the single point.
export function narrowSelection(
  current: ChartElementRef | null,
  seriesIndex: number,
  pointIndex: number,
): ChartElementRef {
  const sameSeries =
    current &&
    (current.kind === 'series' || current.kind === 'point') &&
    current.seriesIndex === seriesIndex
  return sameSeries ? { kind: 'point', seriesIndex, pointIndex } : { kind: 'series', seriesIndex }
}

export interface ChartElementProps {
  readonly onElement?: ((element: ChartElementRef) => void) | undefined
  readonly selectedEl?: ChartElementRef | null | undefined
}

export function isSelectedPoint(
  element: ChartElementRef | null | undefined,
  seriesIndex: number,
  pointIndex: number,
): boolean {
  if (!element) return false
  if (element.kind === 'series') return element.seriesIndex === seriesIndex
  if (element.kind === 'point') {
    return element.seriesIndex === seriesIndex && element.pointIndex === pointIndex
  }
  return false
}

export function ChartVisual({
  chart: sourceChart,
  visualId,
  chartPath,
  chartEditing,
  frame,
  onRemove,
  openEditorSignal = 0,
}: {
  readonly chart: ChartMetadata
  readonly visualId: string
  readonly chartPath?: string | undefined
  readonly chartEditing?: ChartEditing | undefined
  /// Unzoomed frame size; the rendered figure over it is the sheet zoom.
  readonly frame?: ShapeFrame | undefined
  readonly onRemove?: (() => void) | undefined
  /// Bumped by the wrapper on double-click to open the inline editor.
  readonly openEditorSignal?: number
}): React.JSX.Element {
  const [isEditing, setIsEditing] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (openEditorSignal > 0) setIsEditing(true)
  }, [openEditorSignal])
  const selectedEl = useSyncExternalStore(subscribeChartElementSelection, () => {
    const selected = getChartElementSelection()
    return selected?.visualId === visualId ? selected.element : null
  })
  // In-memory charts (session adds, demo) bake edits into the visual itself,
  // so only file charts carry a pending overlay.
  const editKey = chartPath ?? visualId
  const pendingEdit = chartPath ? chartEditing?.edits.get(chartPath) : undefined
  // Files written without numCache (openpyxl, pandas) have series refs but no
  // cached points; hydrate those series from the referenced cells. Categories
  // hydrate on their own too (scatter xVal numRef without numCache).
  const readVector = chartEditing?.readVector
  const needsHydration = sourceChart.series.some(
    (series) =>
      (series.values.length === 0 && series.valuesRef) ||
      (series.categories.length === 0 && series.categoriesRef) ||
      series.errorBars?.some((bars) => bars.plusRef || bars.minusRef) ||
      series.bubbles?.sizesRef ||
      series.nameRef,
  )
  const [hydration, setHydration] = useState<ReadonlyMap<number, SeriesFromCells> | null>(null)
  useEffect(() => {
    if (!needsHydration || !readVector) return
    let cancelled = false
    void (async () => {
      // the reader waits until the sheet has loaded; what fails is a reference nothing answers
      const read = (ref: string | undefined) =>
        ref === undefined ? null : readVector(editKey, ref).catch(() => null)
      const entries = new Map<number, SeriesFromCells>()
      for (const [index, series] of sourceChart.series.entries()) {
        const values = await read(series.values.length === 0 ? series.valuesRef : undefined)
        const categories = await read(
          series.categories.length === 0 ? series.categoriesRef : undefined,
        )
        const name = await read(series.nameRef)
        const errorBars = series.errorBars && (await errorBarsFromCells(series.errorBars, read))
        const sizes = (await read(series.bubbles?.sizesRef))?.vector.map((v) => Number(v) || 0)
        if (values === null && categories === null && name === null && !errorBars && !sizes)
          continue
        const nameText = String(name?.vector[0] ?? '').slice(0, 255)
        entries.set(index, {
          errorBars,
          bubbles: series.bubbles && { ...series.bubbles, sizes: sizes ?? series.bubbles.sizes },
          ...blanksOf(values?.vector ?? []),
          values:
            values?.vector.map((value) => {
              const numeric = typeof value === 'number' ? value : Number(String(value ?? '').trim())
              return Number.isFinite(numeric) ? numeric : 0
            }) ?? null,
          categories: categories?.vector.map((value) => String(value ?? '').slice(0, 255)) ?? null,
          name: nameText === '' ? null : nameText,
        })
      }
      if (!cancelled) setHydration(entries)
    })()
    return () => {
      cancelled = true
    }
  }, [needsHydration, readVector, editKey, sourceChart])
  const hydratedSource = hydration
    ? {
        ...sourceChart,
        series: sourceChart.series.map((series, index) => {
          const entry = hydration.get(index)
          if (!entry) return series
          return {
            ...series,
            ...(entry.values && series.values.length === 0
              ? { values: [...entry.values], blanks: entry.blanks }
              : {}),
            ...(series.categories.length === 0 && entry.categories
              ? { categories: [...entry.categories] }
              : {}),
            ...(entry.name !== null ? { name: entry.name } : {}),
            ...(entry.errorBars ? { errorBars: entry.errorBars } : {}),
            ...(entry.bubbles ? { bubbles: entry.bubbles } : {}),
          }
        }),
      }
    : sourceChart
  const chart = withChartEdit(hydratedSource, pendingEdit)
  const populated = chart.series.filter((series) => series.values.length > 0)
  const primarySeries = populated[0]
  // The SVG is re-created on a chart-type edit and when hydration delivers
  // the first points, so the measurement re-attaches on both.
  const textBox = useChartTextBox(
    bodyRef,
    frame?.width,
    `${chart.chartTypes.join()}|${pendingEdit?.chartType ?? ''}|${primarySeries !== undefined}`,
  )
  // The chart area fill sits under the HTML legend too; the file's axis or
  // title text color (else light ink on a dark fill) stays readable on it
  // and reaches every SVG label through --chart-ink.
  const areaInk = chart.chartAreaFill
    ? chartAreaInk(
        chart.chartAreaFill,
        chart.yAxis?.labelColor ?? chart.xAxis?.labelColor ?? chart.titleStyle?.color,
      )
    : undefined
  const areaStyle = {
    ...(chart.chartAreaFill ? { background: chart.chartAreaFill } : {}),
    ...(areaInk ? { color: areaInk, '--chart-ink': areaInk } : {}),
    ...(chart.dataLabelStyle?.color ? { '--chart-dlbl-color': chart.dataLabelStyle.color } : {}),
    ...(chart.dataLabelStyle?.size ? { '--chart-dlbl-pt': chart.dataLabelStyle.size } : {}),
  } as React.CSSProperties
  const busy = needsHydration && !!readVector && !hydration
  if (!primarySeries) {
    // No cached points and nothing hydrated: Excel shows a silent empty
    // frame, never a diagnostic.
    return <figure className="xlsx-chart" aria-busy={busy} style={areaStyle} />
  }
  const types = chart.chartTypes
  const isDoughnut = types.includes('doughnutChart')
  const isPie = types.includes('pieChart') || isDoughnut
  const isScatter = types.includes('scatterChart') || types.includes('bubbleChart')
  const isCombo = types.includes('barChart') && types.includes('lineChart')
  const comboLineIdx = isCombo ? comboLineIndices(populated) : new Set<number>()
  const comboBarIdx = comboBarIndices(populated, comboLineIdx)
  const comboBars = comboBarIdx.map((index) => populated[index] as ChartSeries)
  const comboLines = populated.filter((_, index) => comboLineIdx.has(index))
  // Element selection is resolved against chart.series, so the drawn bars
  // carry their source indices instead of their filtered positions.
  const populatedIdx = chart.series.flatMap((series, index) =>
    series.values.length > 0 ? [index] : [],
  )
  const barSeriesIdx = isCombo
    ? comboBarIdx.map((index) => populatedIdx[index] as number)
    : populatedIdx
  const isArea = types.includes('areaChart') && !types.includes('barChart')
  const isLine =
    ((types.includes('lineChart') || types.includes('stockChart')) &&
      !types.includes('barChart')) ||
    (isCombo && comboBars.length === 0)
  const isRadar = types.includes('radarChart') && !types.includes('barChart')
  // General says that the file's categories are numbers, which take the Region's marks; a range
  // chosen since may hold text
  const sameCategories = chart.series[0]?.categories === hydratedSource.series[0]?.categories
  const categoryFormat =
    chartCategoryFormat(chart) ?? (sameCategories ? chart.series[0]?.categoryFormat : undefined)
  const canEdit = chartEditing !== undefined
  const selectElement = canEdit
    ? (element: ChartElementRef): void => setChartElementSelection(visualId, element)
    : undefined
  const labelsOn = chart.dataLabels !== undefined && chart.dataLabels !== 'none'
  // Per-side axes (xAxis/yAxis, paired by c:axPos) win over the legacy
  // element-kind fields — scatter charts have two value axes and the legacy
  // pairing flips their titles. The slots here are SEMANTIC
  // (category/value); on a horizontal bar chart the category axis sits on
  // the left (yAxis position) and the value axis on the bottom, so the
  // positional fields map crosswise — BarChart swaps them back for layout.
  const isHorizontalBar = chart.barDirection === 'bar'
  const effectiveAxisTitles = {
    category: (isHorizontalBar ? chart.yAxis : chart.xAxis)?.title ?? chart.axisTitles?.category,
    value: (isHorizontalBar ? chart.xAxis : chart.yAxis)?.title ?? chart.axisTitles?.value,
  }
  // The value axis sits on the bottom (xAxis slot) for horizontal bars.
  const valueAxisSide = isHorizontalBar ? chart.xAxis : chart.yAxis
  const valueScaleInput = {
    min: valueAxisSide?.min ?? chart.valueAxis?.min,
    max: valueAxisSide?.max ?? chart.valueAxis?.max,
    majorUnit: valueAxisSide?.majorUnit,
    numFmt: valueAxisSide?.numFmt,
    hidden: valueAxisSide?.hidden === true,
    position: valueAxisSide?.position,
    labelSize: valueAxisSide?.labelSize,
    labelColor: valueAxisSide?.labelColor,
    titleSize: valueAxisSide?.titleSize,
    titleColor: valueAxisSide?.titleColor,
    displayUnit: valueAxisSide?.displayUnit,
    displayUnitLabel: valueAxisSide?.displayUnitLabel,
  }
  const categoryAxisSide = isHorizontalBar ? chart.yAxis : chart.xAxis
  const categoryAxisHidden = categoryAxisSide?.hidden === true
  const categoryAxisText: ChartAxisText = {
    labelSize: categoryAxisSide?.labelSize,
    labelColor: categoryAxisSide?.labelColor,
    titleSize: categoryAxisSide?.titleSize,
    titleColor: categoryAxisSide?.titleColor,
  }
  const plotAreaFill = chart.plotAreaFill
  return (
    <figure
      className="xlsx-chart"
      aria-busy={busy}
      style={areaStyle}
      onClick={() => {
        if (selectedEl) setChartElementSelection(visualId, null)
      }}
      onContextMenu={
        canEdit
          ? (event) => {
              event.preventDefault()
              event.stopPropagation()
              // Right-click also selects the chart (menu actions and the
              // format pane both key off the selection).
              ;(event.currentTarget.closest('.shape-editable') as HTMLElement | null)?.focus()
              setMenu({ x: event.clientX, y: event.clientY })
            }
          : undefined
      }
    >
      {canEdit && !isEditing && (
        <button
          className="chart-edit-button"
          data-tip={t('appEditChartTitle')}
          aria-label={t('appEditChartTitle')}
          onClick={() => setIsEditing(true)}
        >
          ✎
        </button>
      )}
      {canEdit && isEditing && chartEditing && (
        <ChartEditor
          chart={chart}
          isPie={isPie}
          convertible={convertibleType(withChartEdit(sourceChart, undefined))}
          pendingType={pendingEdit?.chartType}
          readVector={rangeReader(chartEditing, editKey)}
          onApply={(edit) => {
            chartEditing.onEdit(editKey, edit)
            setIsEditing(false)
          }}
          onCancel={() => setIsEditing(false)}
        />
      )}
      {chart.title !== '' && (
        <figcaption
          className={selectedEl?.kind === 'title' ? 'chart-el-selected' : undefined}
          style={{
            ...(chart.titleStyle?.size ? { fontSize: `${chart.titleStyle.size}pt` } : {}),
            ...(chart.titleStyle?.bold === false ? { fontWeight: 400 } : {}),
            ...(chart.titleStyle?.color ? { color: chart.titleStyle.color } : {}),
          }}
          onClick={
            selectElement
              ? (event) => {
                  event.stopPropagation()
                  selectElement({ kind: 'title' })
                }
              : undefined
          }
        >
          {chart.title}
        </figcaption>
      )}
      <div className={`chart-body chart-legend-${chart.legend ?? 'default'}`} ref={bodyRef}>
        {isPie ? (
          <PieChart
            series={primarySeries}
            isDoughnut={isDoughnut}
            legend={chart.legend}
            dataLabels={chart.dataLabels}
            dataLabelPosition={chart.dataLabelPosition}
            dataLabelFormat={chart.dataLabelFormat}
            dataLabelStyle={chart.dataLabelStyle}
            holeSizePct={chart.holeSizePct}
            categoryFormat={categoryFormat}
            onElement={selectElement}
            selectedEl={selectedEl}
          />
        ) : isRadar ? (
          <RadarChart
            seriesList={populated}
            dataLabels={chart.dataLabels}
            categoryFormat={categoryFormat}
            textBox={textBox}
            categoryAxis={categoryAxisText}
            valueAxis={valueScaleInput}
            onElement={selectElement}
            selectedEl={selectedEl}
          />
        ) : isScatter ? (
          <ScatterChart
            seriesList={populated}
            axisTitles={effectiveAxisTitles}
            dataLabels={chart.dataLabels}
            gridlines={chart.gridlines}
            valueAxis={valueScaleInput}
            xAxis={chart.xAxis}
            scatterStyle={chart.scatterStyle}
            categoryFormat={categoryFormat}
            textBox={textBox}
            categoryAxis={categoryAxisText}
            plotAreaFill={plotAreaFill}
            onElement={selectElement}
            selectedEl={selectedEl}
          />
        ) : isArea ? (
          <AreaChart
            seriesList={populated}
            axisTitles={effectiveAxisTitles}
            dataLabels={chart.dataLabels}
            grouping={chart.grouping}
            gridlines={chart.gridlines}
            valueAxis={valueScaleInput}
            categoryFormat={categoryFormat}
            categoryHidden={categoryAxisHidden}
            textBox={textBox}
            categoryAxis={categoryAxisText}
            plotAreaFill={plotAreaFill}
            onElement={selectElement}
            selectedEl={selectedEl}
          />
        ) : isLine ? (
          <LineChart
            seriesList={populated}
            axisTitles={effectiveAxisTitles}
            dataLabels={chart.dataLabels}
            grouping={chart.grouping}
            gridlines={chart.gridlines}
            valueAxis={valueScaleInput}
            categoryFormat={categoryFormat}
            categoryHidden={categoryAxisHidden}
            lineMarkers={chart.lineMarkers}
            dispBlanksAs={chart.dispBlanksAs}
            // a change of type writes one plot without them
            rangeMarks={!pendingEdit?.chartType}
            secondaryAxis={pendingEdit?.chartType ? undefined : chart.secondaryYAxis}
            textBox={textBox}
            categoryAxis={categoryAxisText}
            plotAreaFill={plotAreaFill}
            onElement={selectElement}
            selectedEl={selectedEl}
          />
        ) : (
          <BarChart
            seriesList={isCombo ? comboBars : populated}
            seriesIndices={barSeriesIdx}
            categorySeries={isCombo ? comboCategorySeries(populated) : undefined}
            isHorizontal={chart.barDirection === 'bar'}
            lineSeriesList={isCombo ? comboLines : undefined}
            axisTitles={effectiveAxisTitles}
            dataLabels={chart.dataLabels}
            dataLabelPosition={chart.dataLabelPosition}
            dataLabelFormat={chart.dataLabelFormat}
            dataLabelStyle={chart.dataLabelStyle}
            grouping={chart.grouping}
            gridlines={chart.gridlines}
            valueAxis={valueScaleInput}
            secondaryAxis={chart.secondaryYAxis}
            gapWidthPct={chart.gapWidthPct}
            categoryFormat={categoryFormat}
            categoryReversed={(isHorizontalBar ? chart.yAxis : chart.xAxis)?.reversed === true}
            categoryHidden={categoryAxisHidden}
            lineMarkers={chart.lineMarkers}
            dispBlanksAs={chart.dispBlanksAs}
            textBox={textBox}
            categoryAxis={categoryAxisText}
            plotAreaFill={plotAreaFill}
            dataTable={chart.dataTable}
            onElement={selectElement}
            selectedEl={selectedEl}
          />
        )}
        {!isPie &&
          chart.legend !== 'none' &&
          (chart.legend !== undefined || populated.length > 1) && (
            <SeriesLegend
              seriesList={populated}
              lineSwatches={legendUsesLineSwatches(types)}
              lineSwatchIndices={isCombo ? comboLineIdx : undefined}
              selected={selectedEl?.kind === 'legend'}
              onSelect={
                selectElement
                  ? (event) => {
                      event.stopPropagation()
                      selectElement({ kind: 'legend' })
                    }
                  : undefined
              }
            />
          )}
      </div>
      {menu && chartEditing && (
        <ChartContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            {
              label: t('appFormatSelection'),
              action: () => requestChartDialog(editKey, 'format'),
            },
            {
              label: t('appSelectData'),
              action: () => requestChartDialog(editKey, 'select-data'),
            },
            ...(chartSupportsDataLabels(chart.chartTypes)
              ? [
                  {
                    label: labelsOn ? t('appDeleteDataLabels') : t('appAddDataLabels'),
                    action: () =>
                      chartEditing.onEdit(editKey, {
                        dataLabels: labelsOn ? 'none' : isPie ? 'category-percent' : 'value',
                      }),
                  },
                ]
              : []),
            ...(onRemove ? [{ label: t('appDeleteChart'), action: onRemove }] : []),
          ]}
        />
      )}
    </figure>
  )
}

export function ChartContextMenu({
  x,
  y,
  items,
  onClose,
}: {
  readonly x: number
  readonly y: number
  readonly items: readonly { label: string; action: () => void }[]
  readonly onClose: () => void
}): React.JSX.Element {
  const menuRef = useRef<HTMLDivElement>(null)
  // Outside press / window blur / shell chrome press — the shared dismissal
  // (the click-through backdrop below stays as belt and braces). The menu is
  // portaled to the body, so the inside guard must be its own element.
  useDismissablePopover(true, onClose, { inside: () => [menuRef.current] })
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  // inside the window, scrolling when it is short (docs/spec/shell.md, Menus stay in the window)
  useLayoutEffect(() => (menuRef.current ? menuAt({ x, y })(menuRef.current) : undefined), [x, y])
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // Portal to the body: the float-DOM container clips overflowing children.
  return createPortal(
    <div
      className="chart-menu-backdrop"
      onClick={onClose}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div ref={menuRef} className="chart-menu">
        {items.map((item) => (
          <button
            key={item.label}
            onClick={(event) => {
              event.stopPropagation()
              item.action()
              onClose()
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  )
}

export type ChartAxisTitles = ChartMetadata['axisTitles']
export type ChartDataLabels = ChartMetadata['dataLabels']
export type ChartGrouping = ChartMetadata['grouping']

/// Category title along the bottom, value title rotated up the left edge
/// (already swapped by the caller for horizontal bars).
export function AxisTitleTexts({
  bottom,
  left,
  bottomY = 317,
  leftEdge = 0,
  leftUnits,
  bottomUnits,
  titleFont = 10,
  labelFont = 9,
}: {
  readonly bottom?: string | null | undefined
  readonly left?: string | null | undefined
  /// Charts with an outer category tier extend the viewBox and push the
  /// bottom title below the group-label band; a top value axis moves the
  /// value title (and its unit label) above the plot.
  readonly bottomY?: number
  /// Left edge of the viewBox; charts that widen it for long value labels
  /// pass the (negative) extension so the title column moves with it.
  readonly leftEdge?: number
  /// c:dispUnitsLbl of the left / bottom value axis, drawn beside its title.
  readonly leftUnits?: string | undefined
  readonly bottomUnits?: string | undefined
  readonly titleFont?: number
  readonly labelFont?: number
}): React.JSX.Element {
  // Rotated text hangs left of its baseline by the ascent; the unit label
  // column follows the title column.
  const leftX = leftEdge + 2 + 0.9 * titleFont
  const unitsX = left
    ? leftX + 0.25 * titleFont + 0.85 * labelFont
    : leftEdge + 2 + 0.85 * labelFont
  return (
    <g>
      {bottom ? (
        <text x="320" y={bottomY} textAnchor="middle" className="axis-title">
          {truncateLabel(bottom, 60)}
        </text>
      ) : null}
      {bottomUnits ? (
        <text x="580" y={bottomY} textAnchor="end" className="axis-label">
          {bottomUnits}
        </text>
      ) : null}
      {left ? (
        <text
          x={leftX}
          y="155"
          transform={`rotate(-90 ${leftX} 155)`}
          textAnchor="middle"
          className="axis-title"
        >
          {truncateLabel(left, 40)}
        </text>
      ) : null}
      {leftUnits ? (
        <text
          x={unitsX}
          y="155"
          transform={`rotate(-90 ${unitsX} 155)`}
          textAnchor="middle"
          className="axis-label"
        >
          {leftUnits}
        </text>
      ) : null}
    </g>
  )
}

/// Rendered size of the chart SVG plus the sheet zoom (figure width over the
/// unzoomed frame), so chart text can be sized in points on any frame.
function useChartTextBox(
  bodyRef: React.RefObject<HTMLDivElement | null>,
  frameWidth: number | undefined,
  chartKey: string,
): ChartTextBox | undefined {
  const [box, setBox] = useState<ChartTextBox | undefined>(undefined)
  useLayoutEffect(() => {
    const body = bodyRef.current
    const svg = body?.querySelector('svg.chart-svg')
    const figure = body?.parentElement
    if (!body || !svg || typeof ResizeObserver === 'undefined') return undefined
    const measure = (): void => {
      const rect = svg.getBoundingClientRect()
      const zoom = frameWidth && figure ? figure.getBoundingClientRect().width / frameWidth || 1 : 1
      const next = {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        zoom: Number(zoom.toFixed(3)),
      }
      setBox((previous) =>
        previous &&
        previous.width === next.width &&
        previous.height === next.height &&
        previous.zoom === next.zoom
          ? previous
          : next,
      )
    }
    const observer = new ResizeObserver(measure)
    observer.observe(svg)
    if (figure) observer.observe(figure)
    measure()
    return () => observer.disconnect()
  }, [bodyRef, frameWidth, chartKey])
  return box
}

/// Widest value tick label in em, for the gutter the labels need; a
/// deleted axis draws none and needs no gutter.
export function valueLabelEm(
  ticks: readonly number[],
  displayUnit: number | undefined,
  numberFormat: string | undefined,
  hidden = false,
  date1904 = false,
): number {
  if (hidden) return 0
  let widest = 0
  for (const tick of ticks) {
    widest = Math.max(
      widest,
      formatAxisValue(displayUnit ? tick / displayUnit : tick, numberFormat, date1904).length,
    )
  }
  return widest * CHAR_EM
}

function rangeReader(
  chartEditing: ChartEditing,
  editKey: string,
): ((range: string) => Promise<ChartVectorRead>) | undefined {
  const readVector = chartEditing.readVector
  if (!readVector) return undefined
  return (range) => readVector(editKey, range)
}

/// Excel's automatic slice cycle past the six accents: the same accents
/// lightened (HSL L' = 0.6·L + 0.4), verified against Excel-rendered pies.
const pieSliceColorsLight = ['#8faadc', '#f4b183', '#c9c9c9', '#ffd966', '#9dc3e6', '#a9d18e']

/// Pie/doughnut slices color per point: explicit `c:dPt` fills win, the
/// Office palette cycles underneath (Excel's varyColors default) — six
/// accents, then their lighter variants, then around again.
export function pieSliceColor(series: SeriesLike, index: number): string {
  const explicit = series.pointColors?.find((point) => point.index === index)?.color
  if (explicit) return explicit
  const cycle = index % 12
  return (cycle < 6 ? chartColors[cycle] : pieSliceColorsLight[cycle - 6]) ?? '#4472c4'
}

/// Inline editor: title, chart type (axis-based family only), series colors.
interface SeriesRangeInput {
  readonly values: string
  readonly categories: string
}

function ChartEditor({
  chart,
  isPie,
  convertible,
  pendingType,
  readVector,
  onApply,
  onCancel,
}: {
  readonly chart: ChartMetadata
  readonly isPie: boolean
  readonly convertible: string | null
  readonly pendingType: ChartEditData['chartType'] | undefined
  readonly readVector?: ((range: string) => Promise<ChartVectorRead>) | undefined
  readonly onApply: (edit: ChartEditData) => void
  readonly onCancel: () => void
}): React.JSX.Element {
  const [title, setTitle] = useState(chart.title)
  const [chartType, setChartType] = useState(pendingType ?? convertible ?? '')
  const [colors, setColors] = useState<Record<string, string>>({})
  const [sliceColors, setSliceColors] = useState<Record<string, string>>({})
  const [ranges, setRanges] = useState<Record<string, SeriesRangeInput>>({})
  const [rangeError, setRangeError] = useState<string | null>(null)
  const [isReading, setIsReading] = useState(false)
  useEffect(() => trackChartEditorOpen(), [])

  async function seriesRangeEdits(): Promise<NonNullable<ChartEditData['series']>> {
    if (!readVector) return []
    const entries: NonNullable<ChartEditData['series']>[number][] = []
    for (const [key, input] of Object.entries(ranges)) {
      const valuesRange = input.values.trim()
      const categoriesRange = input.categories.trim()
      if (!valuesRange && !categoriesRange) continue
      entries.push({
        index: Number(key),
        ...(valuesRange
          ? await readVector(valuesRange).then((read) => ({
              values: read.vector.map((value) => {
                const numeric =
                  typeof value === 'number' ? value : Number(String(value ?? '').trim())
                return Number.isFinite(numeric) ? numeric : 0
              }),
              valuesRef: read.ref,
            }))
          : {}),
        ...(categoriesRange
          ? await readVector(categoriesRange).then((read) => ({
              categories: read.vector.map((value) => String(value ?? '').slice(0, 255)),
              categoriesRef: read.ref,
            }))
          : {}),
      })
    }
    return entries
  }

  async function handleApply(): Promise<void> {
    let series: NonNullable<ChartEditData['series']>
    try {
      setIsReading(true)
      setRangeError(null)
      series = await seriesRangeEdits()
    } catch (error: unknown) {
      setRangeError(error instanceof Error ? error.message : t('appReadRangeFailed'))
      return
    } finally {
      setIsReading(false)
    }
    const edit: ChartEditData = {
      ...(title !== chart.title ? { title } : {}),
      // Compare against the effective type (pending conversion included) so
      // selecting the original type back is a real edit, not a no-op.
      ...(convertible && chartType && chartType !== (pendingType ?? convertible)
        ? { chartType: chartType as NonNullable<ChartEditData['chartType']> }
        : {}),
      ...(Object.keys(colors).length > 0 ? { seriesColors: colors } : {}),
      ...(Object.keys(sliceColors).length > 0 ? { pointColors: { '0': sliceColors } } : {}),
      ...(series.length > 0 ? { series } : {}),
    }
    if (Object.keys(edit).length === 0) {
      onCancel()
      return
    }
    onApply(edit)
  }

  return (
    // stopPropagation: the Univer float container forwards wheel events to
    // the sheet canvas — without this the grid scrolls (dragging the chart
    // and this panel along with it) instead of the panel's own list.
    <div className="chart-editor" onWheel={(event) => event.stopPropagation()}>
      <label>
        {t('appTitle')}
        <input
          className="chart-editor-title"
          value={title}
          maxLength={255}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      {convertible && (
        <label>
          {t('appTypeLabel')}
          <Dropdown
            className="chart-editor-type"
            ariaLabel={t('appTypeLabel')}
            value={chartType}
            options={CHART_TYPE_OPTIONS.map((option) => ({
              value: option.value,
              label: t(option.labelKey),
            }))}
            onPick={setChartType}
          />
        </label>
      )}
      {!isPie &&
        chart.series.slice(0, 6).map((series, index) => (
          <label key={index}>
            {truncateLabel(series.name || t('appSeriesN', { n: index + 1 }), 14)}
            <ColorDropdown
              label={series.name || t('appSeriesN', { n: index + 1 })}
              value={colors[String(index)] ?? seriesColor(series, index)}
              portal
              onPick={(hex) => {
                if (hex) setColors((previous) => ({ ...previous, [String(index)]: hex }))
              }}
            />
          </label>
        ))}
      {isPie &&
        chart.series[0]?.categories.slice(0, 12).map((category, index) => (
          <label key={`slice-${index}`}>
            {truncateLabel(category || t('appSliceN', { n: index + 1 }), 14)}
            <ColorDropdown
              label={category || t('appSliceN', { n: index + 1 })}
              value={sliceColors[String(index)] ?? pieSliceColor(chart.series[0] ?? {}, index)}
              portal
              onPick={(hex) => {
                if (hex) setSliceColors((previous) => ({ ...previous, [String(index)]: hex }))
              }}
            />
          </label>
        ))}
      {readVector &&
        chart.series.slice(0, 6).map((series, index) => (
          <div className="chart-editor-series" key={`ranges-${index}`}>
            <span className="chart-editor-series-name">
              {t('appSeriesData', {
                name: truncateLabel(series.name || t('appSeriesN', { n: index + 1 }), 20),
              })}
            </span>
            <input
              className="chart-editor-range"
              placeholder={series.valuesRef ?? t('appValuesPlaceholder')}
              data-tip={t('appValuesRangeTitle', {
                name: series.name || t('appSeriesN', { n: index + 1 }),
              })}
              value={ranges[String(index)]?.values ?? ''}
              onChange={(event) =>
                setRanges((previous) => ({
                  ...previous,
                  [String(index)]: {
                    categories: '',
                    ...previous[String(index)],
                    values: event.target.value,
                  },
                }))
              }
            />
            <input
              className="chart-editor-range"
              placeholder={series.categoriesRef ?? t('appLabelsPlaceholder')}
              data-tip={t('appCategoriesRangeTitle', {
                name: series.name || t('appSeriesN', { n: index + 1 }),
              })}
              value={ranges[String(index)]?.categories ?? ''}
              onChange={(event) =>
                setRanges((previous) => ({
                  ...previous,
                  [String(index)]: {
                    values: '',
                    ...previous[String(index)],
                    categories: event.target.value,
                  },
                }))
              }
            />
          </div>
        ))}
      {rangeError && <div className="chart-editor-error">{rangeError}</div>}
      <div className="chart-editor-actions">
        <button className="chart-editor-cancel" onClick={onCancel}>
          {t('appCancel')}
        </button>
        <button
          className="chart-editor-apply"
          disabled={isReading}
          onClick={() => void handleApply()}
        >
          {isReading ? t('appReading') : t('appApply')}
        </button>
      </div>
    </div>
  )
}

function SeriesLegend({
  seriesList,
  selected,
  onSelect,
  lineSwatches = false,
  lineSwatchIndices,
}: {
  readonly seriesList: readonly ChartSeries[]
  readonly selected?: boolean | undefined
  readonly onSelect?: ((event: React.MouseEvent) => void) | undefined
  /// Line-family charts: swatches mirror the drawn stroke color.
  readonly lineSwatches?: boolean | undefined
  /// Combo charts: the series drawn as lines.
  readonly lineSwatchIndices?: ReadonlySet<number> | undefined
}): React.JSX.Element {
  return (
    <div className={`chart-legend${selected ? ' chart-el-selected' : ''}`} onClick={onSelect}>
      {seriesList.slice(0, 8).map((series, index) => (
        <span key={`${series.name}-${index}`}>
          <i
            style={{
              background: legendSwatchColor(
                series,
                index,
                lineSwatches || lineSwatchIndices?.has(index) === true,
              ),
            }}
          />
          {truncateLabel(series.name, 18)}
        </span>
      ))}
      {seriesList.length > 8 && <span>{t('appMoreSeries', { count: seriesList.length - 8 })}</span>}
    </div>
  )
}
