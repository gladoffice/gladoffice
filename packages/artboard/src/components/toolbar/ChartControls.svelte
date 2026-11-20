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
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import Switch from '../ui/Switch.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import LazyPart from '../LazyPart.svelte'
  import { lazyParts } from '../lazy-parts'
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
    <IconBtn label={t('Chart type')} data-command="toolbar.chart.Chart type" active={open}>
      <Icon icon={CHART_TYPE_UI[chart.type].icon} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="types">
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
          class="type {chart.type === type ? 'type-on' : 'type-off'}"
        >
          <Icon icon={CHART_TYPE_UI[type].icon} size={20} />
        </button>
      {/each}
    </div>
    {#if has3D(chart)}
      <div class="three-d">
        <span class="switch-label">{t('3-D')}</span>
        <Switch
          on={!!chart.threeD}
          label={t('3-D')}
          command="toolbar.chart.3-D"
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
      { value: 'clustered', label: t('Clustered'), command: 'toolbar.chart.Clustered' },
      { value: 'stacked', label: t('Stacked'), command: 'toolbar.chart.Stacked' },
      { value: 'percent', label: t('100% stacked'), command: 'toolbar.chart.100% stacked' },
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
  data-command="toolbar.chart.Edit data"
  onclick={() => (ui.chartData = el.id)}
  class="edit-data"
>
  <Icon icon={Sheet} size={15} />
  <span class="edit-data-label">{t('Edit data')}</span>
</button>
<LazyPart
  part={lazyParts.chartData}
  when={ui.chartData === el.id}
  open={ui.chartData === el.id}
  onClose={() => (ui.chartData = null)}
  {el}
/>
{#if !pie && chart.type !== 'scatter'}
  <IconBtn
    label={t('Switch Row/Column')}
    data-command="toolbar.chart.Switch Row/Column"
    onclick={() => change(switchRowColumn)}
  >
    <Icon icon={ArrowLeftRight} size={15} />
  </IconBtn>
{/if}
<Popover width={280}>
  {#snippet trigger(open)}
    <IconBtn label={t('Chart elements')} data-command="toolbar.chart.Chart elements" active={open}>
      <Icon icon={LayoutList} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="options">
      <label class="field">
        <span class="field-label">{t('Chart title')}</span>
        <input
          class="field-input"
          data-chart-title
          data-command="toolbar.chart.Chart elements"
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
          <label class="field">
            <span class="field-label">{t(label)}</span>
            <input
              class="field-input"
              data-command="toolbar.chart.Chart elements"
              data-axis-title={axis}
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
      <div class="field">
        <span class="field-label">{t('Legend')}</span>
        <Segmented
          options={LEGENDS.map((value) => ({
            value,
            label: t(LEGEND_NAMES[value]),
            command: 'toolbar.chart.Chart elements',
          }))}
          value={chart.legend}
          onChange={(legend) => change((c) => (c.legend = legend))}
        />
      </div>
      <div class="switch-row">
        <span class="switch-label">{t('Data labels')}</span>
        <Switch
          on={!!chart.dataLabels}
          label={t('Data labels')}
          command="toolbar.chart.Data labels"
          onChange={(on) =>
            change((c) => {
              if (on) c.dataLabels = true
              else delete c.dataLabels
            })}
        />
      </div>
      {#if !pie && chart.type !== 'radar'}
        <div class="switch-row">
          <span class="switch-label">{t('Gridlines')}</span>
          <Switch
            on={!!chart.gridlines}
            label={t('Gridlines')}
            command="toolbar.chart.Gridlines"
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
    <IconBtn label={t('Chart styles')} data-command="toolbar.chart.Chart styles" active={open}>
      <Icon icon={Paintbrush} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="styles" data-chart-styles>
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
          class="style {chart.style === i + 1 ? 'style-on' : 'style-off'}"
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
    <IconBtn label={t('Chart colors')} data-command="toolbar.chart.Chart colors" active={open}>
      <Icon icon={Palette} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="palettes">
      {#each Object.keys(CHART_PALETTES) as ChartPalette[] as palette (palette)}
        <button
          type="button"
          data-chart-palette={palette}
          data-command="toolbar.chart.Chart colors"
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
          class="palette {(chart.palette ?? 'office') === palette ? 'palette-on' : ''}"
        >
          <span class="swatches">
            {#each CHART_PALETTES[palette] as c (c)}
              <span class="swatch" style:background={c}></span>
            {/each}
          </span>
          {t(PALETTE_NAMES[palette])}
        </button>
      {/each}
    </div>
  {/snippet}
</Popover>

<style>
  .types {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.25rem;
    padding: 0.5rem;
  }

  .type {
    display: flex;
    aspect-ratio: 1 / 1;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .type-on {
    background-color: var(--color-brand-50);
    color: var(--color-brand-600);
  }

  .type-off {
    color: var(--color-ink-500);
  }

  @media (hover: hover) {
    .type-off:hover {
      background-color: var(--color-ink-100);
    }
  }

  .three-d {
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .switch-label {
    color: var(--color-ink-700);
  }

  .edit-data {
    display: flex;
    height: 2rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    padding-inline: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .edit-data:hover {
      background-color: var(--color-ink-100);
    }
  }

  .edit-data-label {
    display: none;
  }

  @media (width >= 64rem) {
    .edit-data-label {
      display: inline;
    }
  }

  .options {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .field-label {
    color: var(--color-ink-500);
  }

  .field-input {
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
  }

  .switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .styles {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    padding: 0.5rem;
  }

  .style {
    overflow: hidden;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .style-on {
    border-color: var(--color-brand-500);
    box-shadow: 0 0 0 2px var(--color-brand-200);
  }

  .style-off {
    border-color: var(--color-ink-200);
  }

  @media (hover: hover) {
    .style-off:hover {
      border-color: var(--color-brand-300);
    }
  }

  .palettes {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.5rem;
  }

  .palette {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.375rem;
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .palette:hover {
      background-color: var(--color-ink-100);
    }
  }

  .palette-on {
    background-color: var(--color-brand-50);
  }

  .swatches {
    display: flex;
  }

  .swatch {
    height: 1rem;
    width: 1rem;
  }
</style>
