<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { LayoutList, Palette, Sheet } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { ChartData, ChartElement, ChartPalette } from '../../types'
  import { t } from '../../i18n'
  import { CHART_PALETTES, CHART_TYPES, changeChartType, isPie } from '../../chart/data'
  import { CHART_TYPE_UI } from '../../chart/types-ui'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import Switch from '../ui/Switch.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import ChartDataDialog from './ChartDataDialog.svelte'

  /**
   * The chart toolbar (docs/spec/editors.md, Charts): chart type, Edit data, chart
   * elements and colours. Every change is one undo step.
   */
  let { el }: { el: ChartElement } = $props()

  const chart = $derived(el.chart)
  const pie = $derived(isPie(chart.type))
  let editing = $state(false)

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
    onChange={(g) => change((c) => (c.grouping = g))}
  />
{/if}
<ToolbarDivider />
<IconBtn label={t('Edit data')} onclick={() => (editing = true)}>
  <Icon icon={Sheet} size={15} />
</IconBtn>
<ChartDataDialog open={editing} onClose={() => (editing = false)} {el} />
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
