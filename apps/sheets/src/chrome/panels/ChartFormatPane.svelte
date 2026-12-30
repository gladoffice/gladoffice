<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- The chart Format task pane, scoped by the element selected inside the chart. Text
     and number fields commit on blur or Enter, sliders on release (a drag lands as one
     undo step), the rest at once. -->
<script lang="ts">
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import Dropdown from '@gladoffice/ui/svelte/Dropdown.svelte'
  import type { ChartVisualState } from '@gladoffice/xlsx-gateway/domain/chart-visual'
  import type { ChartEditData, ChartElementRef, ChartPanelState } from '../../renderer/panel-models'
  import { getChrome } from '../context'
  import type { SheetsKey, Translate } from '../i18n'

  let { panel }: { panel: ChartPanelState } = $props()

  const LEGEND_OPTIONS: readonly (readonly [string, SheetsKey])[] = [
    ['right', 'appLegendRight'],
    ['bottom', 'appLegendBottom'],
    ['top', 'appLegendTop'],
    ['left', 'appLegendLeft'],
    ['none', 'appNone'],
  ]
  const LABEL_OPTIONS: readonly (readonly [string, SheetsKey])[] = [
    ['none', 'appNone'],
    ['value', 'appLabelValue'],
    ['percent', 'appLabelPercent'],
    ['category-percent', 'appLabelCategoryPercent'],
  ]
  const ELEMENT_LABELS = {
    chart: 'appChartArea',
    title: 'appChartTitleEl',
    legend: 'appLegendEl',
    'value-axis': 'appValueAxis',
    'category-axis': 'appCategoryAxis',
  } as const

  const chrome = getChrome()
  const t = $derived(chrome.t)
  const chart = $derived(panel.chart)
  const element = $derived(panel.element)
  const isDoughnut = $derived(chart.chartTypes.includes('doughnutChart'))
  const isPie = $derived(isDoughnut || chart.chartTypes.includes('pieChart'))
  const isBar = $derived(chart.chartTypes.includes('barChart'))
  const hasAxes = $derived(!isPie && chart.chartTypes.length > 0)
  const primary = $derived(chart.series[0])
  const hasLabels = $derived(chart.dataLabels !== undefined && chart.dataLabels !== 'none')
  const palette = $derived({
    themeColors: t('appThemeColors'),
    standardColors: t('appStandardColors'),
    moreColors: t('appMoreColors'),
    popClass: 'sheets-color-pop',
  })
  const edit = (data: ChartEditData): void => chrome.actions.editChart(data)

  function elementLabel(
    tr: Translate,
    target: ChartElementRef | null,
    state: ChartVisualState,
  ): string {
    if (!target) return tr('appChartArea')
    if (target.kind === 'series' || target.kind === 'point') {
      const series = state.series[target.seriesIndex]
      const name = series?.name || tr('appSeriesN', { n: target.seriesIndex + 1 })
      if (target.kind === 'series') return tr('appSeriesQuoted', { name })
      const category = series?.categories[target.pointIndex] ?? `#${target.pointIndex + 1}`
      return tr('appDataPointQuoted', { category })
    }
    return tr(ELEMENT_LABELS[target.kind])
  }

  function fillOf(target: { seriesIndex: number; pointIndex?: number }): string {
    const series = chart.series[target.seriesIndex]
    const point =
      target.pointIndex === undefined
        ? undefined
        : series?.pointColors?.find((entry) => entry.index === target.pointIndex)?.color
    return point ?? series?.color ?? '#4472c4'
  }

  /** commits a text field on blur when it changed */
  function commitText(event: FocusEvent, apply: (next: string) => void): void {
    apply((event.currentTarget as HTMLInputElement).value)
  }

  function blurOnEnter(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !isComposing(event))
      (event.currentTarget as HTMLInputElement).blur()
  }

  /** a number field; empty commits null (automatic) */
  function commitNumber(
    raw: string,
    value: number | undefined,
    onCommit: (next: number | null) => void,
  ): void {
    const text = raw.trim()
    const parsed = Number(text)
    if (text === '') {
      if (value !== undefined) onCommit(null)
    } else if (Number.isFinite(parsed) && parsed !== value) onCommit(parsed)
  }

  function commitRange(raw: string, value: number, onCommit: (next: number) => void): void {
    const next = Number(raw)
    if (Number.isFinite(next) && next !== value) onCommit(next)
  }
</script>

{#snippet numberField(
  label: string,
  value: number | undefined,
  onCommit: (next: number | null) => void,
)}
  <label>
    {label}
    <input
      type="number"
      value={value ?? ''}
      placeholder={t('appAuto')}
      onblur={(event) => commitNumber(event.currentTarget.value, value, onCommit)}
      onkeydown={blurOnEnter}
    />
  </label>
{/snippet}

<!-- A slider commits on release, not per tick: a drag lands as one undo step. -->
{#snippet rangeField(
  label: string,
  [min, max, step]: readonly [number, number, number],
  value: number,
  onCommit: (next: number) => void,
)}
  <label>
    {label}
    <input
      type="range"
      {min}
      {max}
      {step}
      {value}
      onpointerup={(event) => commitRange(event.currentTarget.value, value, onCommit)}
      onblur={(event) => commitRange(event.currentTarget.value, value, onCommit)}
    />
  </label>
{/snippet}

<div class="chart-format-pane">
  <header>
    <span>{t('appFormatHeader', { target: elementLabel(t, element, chart) })}</span>
    <button
      data-command="panel.closeChartPanel"
      data-tip={t('appClose')}
      aria-label={t('appClose')}
      onclick={() => chrome.actions.closeChartPanel()}>✕</button
    >
  </header>
  {#if element?.kind === 'series' || element?.kind === 'point'}
    {@const target = element}
    <div class="pane-section">
      <strong>{target.kind === 'series' ? t('appSeries') : t('appDataPoint')}</strong>
      <label>
        {t('appFillColor')}
        <ColorDropdown
          label={t('appFillColor')}
          {...palette}
          value={fillOf(target)}
          onPick={(color) => {
            if (!color) return
            if (target.kind === 'series') {
              edit({ seriesColors: { [String(target.seriesIndex)]: color } })
            } else {
              edit({
                pointColors: {
                  [String(target.seriesIndex)]: { [String(target.pointIndex)]: color },
                },
              })
            }
          }}
        />
      </label>
      {#if isPie && target.kind === 'point' && target.seriesIndex === 0}
        {@render rangeField(
          t('appPointExplosion'),
          [0, 100, 5],
          primary?.pointExplosions?.find((entry) => entry.index === target.pointIndex)?.pct ??
            primary?.explosionPct ??
            0,
          (next) => edit({ pointExplosions: { [String(target.pointIndex)]: next } }),
        )}
      {/if}
    </div>
  {/if}
  <div class="pane-section">
    <strong>{t('appTitle')}</strong>
    <input
      type="text"
      aria-label={t('appTitle')}
      value={chart.title}
      maxlength={255}
      onblur={(event) =>
        commitText(event, (next) => {
          if (next !== chart.title) edit({ title: next })
        })}
      onkeydown={blurOnEnter}
    />
  </div>
  <div class="pane-section">
    <strong>{t('appLegendAndLabels')}</strong>
    <label>
      {t('appLegendPosition')}
      <Dropdown
        ariaLabel={t('appLegendPosition')}
        value={chart.legend ?? 'right'}
        options={LEGEND_OPTIONS.map(([value, key]) => ({ value, label: t(key) }))}
        onPick={(value) => edit({ legend: value as NonNullable<ChartEditData['legend']> })}
      />
    </label>
    <label>
      {t('appDataLabels')}
      <Dropdown
        ariaLabel={t('appDataLabels')}
        value={chart.dataLabels ?? 'none'}
        options={LABEL_OPTIONS.filter(
          ([value]) => isPie || (value !== 'percent' && value !== 'category-percent'),
        ).map(([value, key]) => ({ value, label: t(key) }))}
        onPick={(value) => edit({ dataLabels: value as NonNullable<ChartEditData['dataLabels']> })}
      />
    </label>
    {#if (isBar || isPie) && hasLabels}
      <label>
        {t('appLabelPosition')}
        <!-- '' is the automatic placeholder: it labels the unset state and is not pickable -->
        <Dropdown
          ariaLabel={t('appLabelPosition')}
          value={chart.dataLabelPosition ?? ''}
          options={[
            { value: '', label: t('appAuto'), disabled: true },
            { value: 'outside-end', label: t('appOutsideEnd') },
            { value: 'inside-end', label: t('appInsideEnd') },
            { value: 'center', label: t('appCenter') },
          ]}
          onPick={(value) => {
            if (value) {
              edit({
                dataLabelPosition: value as NonNullable<ChartEditData['dataLabelPosition']>,
              })
            }
          }}
        />
      </label>
    {/if}
    {#if hasLabels}
      <label>
        {t('appLabelNumberFormat')}
        <input
          type="text"
          value={chart.dataLabelFormat ?? ''}
          placeholder={t('appLabelFormatPlaceholder')}
          maxlength={64}
          onblur={(event) =>
            commitText(event, (raw) => {
              const next = raw.trim()
              if (next && next !== chart.dataLabelFormat) edit({ dataLabelFormat: next })
            })}
          onkeydown={blurOnEnter}
        />
      </label>
    {/if}
  </div>
  {#if hasAxes}
    <div class="pane-section">
      <strong>{t('appValueAxis')}</strong>
      <label>
        {t('appGridlines')}
        <input
          type="checkbox"
          checked={chart.gridlines !== false}
          onchange={(event) => edit({ gridlines: event.currentTarget.checked })}
        />
      </label>
      {@render numberField(t('appAxisMin'), chart.valueAxis?.min, (min) =>
        edit({ valueAxis: { min } }),
      )}
      {@render numberField(t('appAxisMax'), chart.valueAxis?.max, (max) =>
        edit({ valueAxis: { max } }),
      )}
    </div>
  {/if}
  {#if isBar}
    <div class="pane-section">
      <strong>{t('appBarSection')}</strong>
      {@render rangeField(t('appGapWidth'), [0, 500, 10], chart.gapWidthPct ?? 150, (next) =>
        edit({ gapWidthPct: next }),
      )}
    </div>
  {/if}
  {#if isPie}
    <div class="pane-section">
      <strong>{isDoughnut ? t('appDoughnutSection') : t('appChartPie')}</strong>
      {@render rangeField(t('appPieExplosion'), [0, 100, 5], primary?.explosionPct ?? 0, (next) =>
        edit({ explosionPct: next }),
      )}
      {#if isDoughnut}
        {@render rangeField(t('appHoleSize'), [10, 90, 5], chart.holeSizePct ?? 50, (next) =>
          edit({ holeSizePct: next }),
        )}
      {/if}
    </div>
  {/if}
</div>
