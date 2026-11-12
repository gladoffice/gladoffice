<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { ArrowLeftRight, LayoutList, Paintbrush, Palette, Sheet } from 'lucide'
  import { chartSvgNow } from '../../chart/render'
  import { editor } from '../../store/editorStore.svelte'
  import type { ChartData, ChartElement, ChartPalette } from '../../types'
  import { t } from '../../i18n'
  import {
    CHART_PALETTES,
    CHART_STYLES,
    applyChartStyle,
    CHART_TYPES,
    changeChartType,
    has3D,
    isPie,
    switchRowColumn,
  } from '../../chart/data'
  import { CHART_TYPE_UI } from '../../chart/types-ui'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import Switch from '../ui/Switch.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import ChartDataDialog from './ChartDataDialog.svelte'
  import { ui } from '../uiState.svelte'

  /**
   * The chart toolbar (docs/spec/editors.md, Charts): chart type, Edit data, chart
   * elements and colours. Every change is one undo step.
   */
  let { el }: { el: ChartElement } = $props()

  const chart = $derived(el.chart)
  const pie = $derived(isPie(chart.type))
  /** this chart with style `n` applied, for its preview */
  const styledChart = (n: number) => {
    const copy = structuredClone($state.snapshot(chart))
    applyChartStyle(copy, n)
    return copy
  }

  const change = (fn: (c: ChartData) => void) =>
    editor.updateElements([el.id], (e) => {
      if (e.type === 'chart') fn(e.chart)
    })

  const PALETTE_NAMES: Record<ChartPalette, string> = {
    office: 'Office',
    blue: 'Blue',
    warm: 'Warm',
    cool: 'Cool',
    mono: 'Monochrome',
  }
  const LEGENDS = ['none', 'bottom', 'top', 'right', 'left'] as const
  const LEGEND_NAMES = {
    none: 'None',
    bottom: 'Bottom',
    top: 'Top',
    right: 'Right',
    left: 'Left',
  } as const
</script>

<Popover width={232}>
  {#snippet trigger(open)}
    <IconBtn label={t('Chart type')} active={open}>
      <Icon icon={CHART_TYPE_UI[chart.type].icon} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="grid grid-cols-4 gap-1 p-2">
      {#each CHART_TYPES as type (type)}
        <button
          type="button"
          data-chart-type={type}
          title={t(CHART_TYPE_UI[type].name)}
          aria-label={t(CHART_TYPE_UI[type].name)}
          aria-pressed={chart.type === type}
          onclick={() => {
            change((c) => changeChartType(c, type))
            close()
          }}
          class="flex aspect-square items-center justify-center rounded-lg transition-colors {chart.type ===
          type
            ? 'bg-brand-50 text-brand-600'
            : 'text-ink-500 hover:bg-ink-100'}"
        >
          <Icon icon={CHART_TYPE_UI[type].icon} size={20} />
        </button>
      {/each}
    </div>
    {#if has3D(chart)}
      <div class="flex items-center justify-between border-t border-ink-100 px-3 py-2 text-xs">
        <span class="text-ink-700">{t('3-D')}</span>
        <Switch
          on={!!chart.threeD}
          label={t('3-D')}
          onChange={(on) =>
            change((c) => {
              if (on) c.threeD = true
              else delete c.threeD
            })}
        />
      </div>
    {/if}
  {/snippet}
</Popover>
{#if chart.type === 'column' || chart.type === 'bar'}
  <Segmented
    options={[
      { value: 'clustered', label: t('Clustered') },
      { value: 'stacked', label: t('Stacked') },
      { value: 'percent', label: t('100% stacked') },
    ]}
    value={chart.grouping ?? 'clustered'}
    onChange={(g) =>
      change((c) => {
        c.grouping = g
        if (!has3D(c)) delete c.threeD
      })}
  />
{/if}
<ToolbarDivider />
<!-- labelled where the toolbar has room; double-clicking the chart opens it too -->
<button
  type="button"
  title={t('Edit data')}
  aria-label={t('Edit data')}
  data-chart-edit-data
  onclick={() => (ui.chartData = el.id)}
  class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-ink-700 transition-colors hover:bg-ink-100"
>
  <Icon icon={Sheet} size={15} />
  <span class="hidden lg:inline">{t('Edit data')}</span>
</button>
<ChartDataDialog open={ui.chartData === el.id} onClose={() => (ui.chartData = null)} {el} />
{#if !pie && chart.type !== 'scatter'}
  <IconBtn label={t('Switch Row/Column')} onclick={() => change(switchRowColumn)}>
    <Icon icon={ArrowLeftRight} size={15} />
  </IconBtn>
{/if}
<Popover width={280}>
  {#snippet trigger(open)}
    <IconBtn label={t('Chart elements')} active={open}>
      <Icon icon={LayoutList} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="flex flex-col gap-3 p-3 text-xs">
      <label class="flex flex-col gap-1">
        <span class="text-ink-500">{t('Chart title')}</span>
        <input
          class="rounded border border-ink-200 px-2 py-1"
          data-chart-title
          value={chart.title ?? ''}
          onchange={(e) => {
            const v = e.currentTarget.value.trim()
            change((c) => {
              if (v) c.title = v
              else delete c.title
            })
          }}
        />
      </label>
      {#if !pie}
        {#each [['category', 'Category axis title'], ['value', 'Value axis title']] as const as [axis, label] (axis)}
          <label class="flex flex-col gap-1">
            <span class="text-ink-500">{t(label)}</span>
            <input
              class="rounded border border-ink-200 px-2 py-1"
              value={chart.axisTitles?.[axis] ?? ''}
              onchange={(e) => {
                const v = e.currentTarget.value.trim()
                change((c) => {
                  const titles = { ...c.axisTitles }
                  if (v) titles[axis] = v
                  else delete titles[axis]
                  if (titles.category || titles.value) c.axisTitles = titles
                  else delete c.axisTitles
                })
              }}
            />
          </label>
        {/each}
      {/if}
      <div class="flex flex-col gap-1">
        <span class="text-ink-500">{t('Legend')}</span>
        <Segmented
          options={LEGENDS.map((value) => ({ value, label: t(LEGEND_NAMES[value]) }))}
          value={chart.legend}
          onChange={(legend) => change((c) => (c.legend = legend))}
        />
      </div>
      <div class="flex items-center justify-between">
        <span class="text-ink-700">{t('Data labels')}</span>
        <Switch
          on={!!chart.dataLabels}
          label={t('Data labels')}
          onChange={(on) =>
            change((c) => {
              if (on) c.dataLabels = true
              else delete c.dataLabels
            })}
        />
      </div>
      {#if !pie && chart.type !== 'radar'}
        <div class="flex items-center justify-between">
          <span class="text-ink-700">{t('Gridlines')}</span>
          <Switch
            on={!!chart.gridlines}
            label={t('Gridlines')}
            onChange={(on) =>
              change((c) => {
                if (on) c.gridlines = true
                else delete c.gridlines
              })}
          />
        </div>
      {/if}
    </div>
  {/snippet}
</Popover>
<Popover width={340}>
  {#snippet trigger(open)}
    <IconBtn label={t('Chart styles')} active={open}>
      <Icon icon={Paintbrush} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="grid grid-cols-3 gap-2 p-2" data-chart-styles>
      {#each CHART_STYLES as _, i (i)}
        {@const styled = { ...el, chart: styledChart(i + 1) }}
        <button
          type="button"
          data-chart-style={i + 1}
          aria-label="{t('Chart styles')} {i + 1}"
          aria-pressed={chart.style === i + 1}
          onclick={() => {
            change((c) => applyChartStyle(c, i + 1))
            close()
          }}
          class="overflow-hidden rounded-md border transition-colors {chart.style === i + 1
            ? 'border-brand-500 ring-2 ring-brand-200'
            : 'border-ink-200 hover:border-brand-300'}"
        >
          <!-- each style drawn with this chart's own data, scaled down -->
          <div class="artboard-chart-preview" style:aspect-ratio="{el.width} / {el.height}">
            {@html trustedHtml(chartSvgNow(styled) ?? '')}
          </div>
        </button>
      {/each}
    </div>
  {/snippet}
</Popover>
<Popover width={220}>
  {#snippet trigger(open)}
    <IconBtn label={t('Chart colors')} active={open}>
      <Icon icon={Palette} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="flex flex-col gap-1 p-2">
      {#each Object.keys(CHART_PALETTES) as ChartPalette[] as palette (palette)}
        <button
          type="button"
          data-chart-palette={palette}
          aria-pressed={(chart.palette ?? 'office') === palette}
          onclick={() => {
            change((c) => {
              c.palette = palette
              // a palette recolours every series
              for (const s of c.series) {
                delete s.color
                delete s.pointColors
              }
            })
            close()
          }}
          class="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-ink-100 {(chart.palette ??
            'office') === palette
            ? 'bg-brand-50'
            : ''}"
        >
          <span class="flex">
            {#each CHART_PALETTES[palette] as c (c)}
              <span class="h-4 w-4" style:background={c}></span>
            {/each}
          </span>
          {t(PALETTE_NAMES[palette])}
        </button>
      {/each}
    </div>
  {/snippet}
</Popover>
