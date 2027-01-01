<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { ClipboardPaste, Plus, X } from 'lucide'
  import { platformShortcuts } from '@gladoffice/i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { editor } from '../../store/editorStore.svelte'
  import type { ChartData, ChartElement } from '../../types'
  import { t } from '../../i18n'
  import { readTypedNumber, typedNumberText } from '@gladoffice/platform/typed-number'
  import { comboLayout, isPie, resizeChartData } from '../../chart/data'
  import { categoryText, fillChartData, readCategory } from '../../chart/data-text'
  import { chartHolds, chartTextFits } from './chart-room'
  import { mayHoldTable } from '../../slides/paste-route'
  import { toast } from '../overlays.svelte'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Modal from '../ui/Modal.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import Switch from '../ui/Switch.svelte'

  /**
   * Edit data (docs/spec/editors.md, Charts): categories down, series across. The grid
   * edits a copy; Apply writes it back as one undo step.
   */
  let { open, onClose, el }: { open: boolean; onClose: () => void; el: ChartElement } = $props()

  let draft = $state<ChartData>({ type: 'column', categories: [], series: [], legend: 'bottom' })
  // a colour per value (PowerPoint's Format Data Point › Fill), shown on request: on when
  // the dialog opens on a chart that has some, then the user's choice
  let pointColors = $state(false)
  $effect(() => {
    if (!open) return
    const chart = structuredClone(untrack(() => $state.snapshot(el.chart)))
    draft = chart
    pointColors = !isPie(chart.type) && chart.series.some((s) => s.pointColors?.some(Boolean))
  })
  const pie = $derived(isPie(draft.type))

  const shown = (value: number | null | undefined) => (value == null ? '' : typedNumberText(value))
  const sayUnread = (count: number) =>
    toast(t('Cells left empty, as they hold no number: {count}', { count }))
  const typeValue = (s: ChartData['series'][number], i: number, field: HTMLInputElement) => {
    const value = readTypedNumber(field.value)
    if (value === null && field.value.trim()) sayUnread(1)
    s.values[i] = value
    field.value = shown(value)
  }
  const typeCategory = (i: number, field: HTMLInputElement) => {
    const category = readCategory(draft, field.value)
    if (category === null) sayUnread(1)
    draft.categories[i] = category ?? ''
    field.value = categoryText(draft, draft.categories[i])
  }
  const resize = (rows: number, cols: number) => {
    if (chartHolds(draft, rows, cols)) resizeChartData(draft, rows, cols)
  }
  const removeRow = (i: number) => {
    draft.categories.splice(i, 1)
    for (const s of draft.series) {
      s.values.splice(i, 1)
      s.pointColors?.splice(i, 1)
    }
  }
  // Paste data (docs/spec/conversions.md, Slides and Design): a table on the clipboard
  // replaces the grid; the parser loads on the paste
  const fillFrom = async (html: string, text: string) => {
    const { tableFromClipboard } = await import('../../slides/paste-table')
    const grid = tableFromClipboard(html, text)?.map((row) => row.map((c) => c.text))
    const cols = Math.max(0, ...(grid ?? []).map((row) => row.length - 1))
    if (grid && !chartHolds(draft, grid.length - 1, cols)) return
    const unread = grid ? fillChartData(draft, grid) : null
    if (unread === null) toast(t('No table on the clipboard'))
    else if (unread) sayUnread(unread)
  }
  const pasteData = async () => {
    let html = ''
    let text = ''
    try {
      if (navigator.clipboard.read) {
        for (const item of await navigator.clipboard.read()) {
          if (item.types.includes('text/html'))
            html ||= await (await item.getType('text/html')).text()
          if (item.types.includes('text/plain'))
            text ||= await (await item.getType('text/plain')).text()
        }
      } else text = await navigator.clipboard.readText()
    } catch {
      // no permission: the paste event needs none
      toast(t('Press {key} to paste', { key: platformShortcuts('⌘V', locale.current) }))
      return
    }
    await fillFrom(html, text)
  }
  /** a table pasted into the grid fills it; a single value pastes into its field */
  const onGridPaste = (e: ClipboardEvent) => {
    const html = e.clipboardData?.getData('text/html') ?? ''
    const text = e.clipboardData?.getData('text/plain') ?? ''
    // the canvas behind the dialog never takes this paste
    e.stopPropagation()
    if (!mayHoldTable(html, text)) return
    e.preventDefault()
    void fillFrom(html, text)
  }
  const names = (chart: ChartData) => [...chart.categories, ...chart.series.map((s) => s.name)]
  const apply = () => {
    const next = $state.snapshot(draft)
    if (!chartTextFits(names(next), names(el.chart))) return
    editor.updateElements([el.id], (e) => {
      if (e.type === 'chart') e.chart = next
    })
    onClose()
  }
</script>

<Modal {open} {onClose} title={t('Edit data')} width={640}>
  <div class="chart-data" data-chart-data onpaste={onGridPaste}>
    <table class="data-grid">
      <thead>
        <tr>
          <th class="corner">
            {t('Categories')}
          </th>
          {#each draft.series as s, j (j)}
            <th class="head">
              <div class="cell-row">
                <input
                  class="series-name"
                  aria-label={t('Series name')}
                  data-command="dialog.chart-data.Series name"
                  bind:value={s.name}
                />
                {#if !pie}
                  <ColorPickerPopover
                    label={t('Color')}
                    command="dialog.chart-data.Color"
                    value={s.color ?? 'transparent'}
                    onChange={(c) => {
                      if (typeof c === 'string') s.color = c
                    }}
                  />
                {/if}
                {#if draft.series.length > 1}
                  <button
                    type="button"
                    class="delete"
                    aria-label={t('Delete')}
                    title={t('Delete')}
                    data-command="dialog.chart-data.Delete"
                    onclick={() => draft.series.splice(j, 1)}><Icon icon={X} size={12} /></button
                  >
                {/if}
              </div>
              {#if draft.type === 'combo'}
                <!-- PowerPoint's Combo: each series columns or a line, on either axis -->
                {@const layout = comboLayout(draft)[j]!}
                <div class="combo" data-combo-series={j}>
                  <Select
                    aria-label={t('Chart type')}
                    data-command="dialog.chart-data.Chart type"
                    class="combo-type"
                    value={layout.line ? 'line' : 'column'}
                    options={[
                      { value: 'column', label: t('Column') },
                      { value: 'line', label: t('Line') },
                    ]}
                    onchange={(e) => {
                      const now = comboLayout(draft)
                      draft.series.forEach((x, k) => {
                        x.plot =
                          k === j
                            ? (e.currentTarget.value as 'column' | 'line')
                            : now[k]!.line
                              ? 'line'
                              : 'column'
                        x.secondary = now[k]!.secondary
                      })
                    }}
                  />
                  <label class="secondary"
                    ><input
                      type="checkbox"
                      data-command="dialog.chart-data.Chart type"
                      checked={layout.secondary}
                      onchange={(e) => {
                        const now = comboLayout(draft)
                        draft.series.forEach((x, k) => {
                          x.plot = now[k]!.line ? 'line' : 'column'
                          x.secondary = k === j ? e.currentTarget.checked : now[k]!.secondary
                        })
                      }}
                    />{t('Secondary axis')}</label
                  >
                </div>
              {/if}
            </th>
          {/each}
          {#if !pie}
            <th class="head">
              <button
                type="button"
                data-add-series
                data-command="dialog.chart-data.Add series"
                class="add-series"
                onclick={() => resize(draft.categories.length, draft.series.length + 1)}
                ><Icon icon={Plus} size={12} />{t('Add series')}</button
              >
            </th>
          {/if}
        </tr>
      </thead>
      <tbody>
        {#each draft.categories as _, i (i)}
          <tr>
            <td class="td">
              <div class="cell-row">
                <input
                  class="category"
                  aria-label={t('Categories')}
                  value={categoryText(draft, draft.categories[i]!)}
                  onchange={(e) => typeCategory(i, e.currentTarget)}
                />
                {#if pie && draft.series[0]}
                  {@const first = draft.series[0]}
                  <ColorPickerPopover
                    label={t('Color')}
                    value={first.pointColors?.[i] ?? 'transparent'}
                    onChange={(c) => {
                      if (typeof c !== 'string') return
                      first.pointColors ??= draft.categories.map(() => null)
                      first.pointColors[i] = c
                    }}
                  />
                {/if}
              </div>
            </td>
            {#each draft.series as s, j (j)}
              <td class="td">
                <div class="cell-row">
                  <input
                    class="value"
                    inputmode="decimal"
                    aria-label="{s.name} · {draft.categories[i]}"
                    data-value="{i}:{j}"
                    value={shown(s.values[i])}
                    onchange={(e) => typeValue(s, i, e.currentTarget)}
                  />
                  {#if pointColors && !pie}
                    <ColorPickerPopover
                      label={t('Color')}
                      command="dialog.chart-data.Color single values"
                      value={s.pointColors?.[i] ?? s.color ?? 'transparent'}
                      onChange={(c) => {
                        if (typeof c !== 'string') return
                        s.pointColors ??= draft.categories.map(() => null)
                        s.pointColors[i] = c
                      }}
                    />
                  {/if}
                </div>
              </td>
            {/each}
            <td class="td">
              {#if draft.categories.length > 1}
                <button
                  type="button"
                  class="delete"
                  aria-label={t('Delete')}
                  title={t('Delete')}
                  onclick={() => removeRow(i)}><Icon icon={X} size={12} /></button
                >
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
    <div class="add-row">
      <button
        type="button"
        data-add-category
        data-command="dialog.chart-data.Add category"
        class="add-category"
        onclick={() => resize(draft.categories.length + 1, draft.series.length)}
        ><Icon icon={Plus} size={12} />{t('Add category')}</button
      >
      <button
        type="button"
        data-paste-chart-data
        data-command="dialog.chart-data.Paste data"
        class="paste"
        onclick={pasteData}><Icon icon={ClipboardPaste} size={12} />{t('Paste data')}</button
      >
    </div>
  </div>
  {#if !pie}
    <label class="point-colors">
      <Switch
        on={pointColors}
        label={t('Color single values')}
        command="dialog.chart-data.Color single values"
        onChange={(on) => (pointColors = on)}
      />
      {t('Color single values')}
    </label>
  {/if}
  <div class="gladoffice-dialog-actions">
    <button type="button" data-command="dialog.chart-data.Cancel" onclick={onClose}
      >{t('Cancel')}</button
    >
    <button
      type="button"
      data-apply-chart-data
      data-command="dialog.chart-data.Apply"
      class="gladoffice-dialog-primary"
      onclick={apply}>{t('Apply')}</button
    >
  </div>
</Modal>

<style>
  .chart-data {
    max-height: 60vh;
    overflow: auto;
  }

  .data-grid {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .corner {
    position: sticky;
    top: 0;
    background-color: var(--color-surface);
    padding: 0.25rem;
    text-align: start;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .head {
    position: sticky;
    top: 0;
    background-color: var(--color-surface);
    padding: 0.25rem;
  }

  .cell-row {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .series-name {
    width: 100%;
    min-width: 4rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    font-weight: 600;
  }

  .delete {
    border-radius: 0.25rem;
    padding: 0.125rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .delete:hover {
      color: var(--color-ink-700);
      background-color: var(--color-ink-100);
    }
  }

  .combo {
    margin-top: 0.25rem;
    display: flex;
    align-items: center;
    gap: 0.375rem;
    font-weight: 400;
  }

  .secondary {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 11px;
    color: var(--color-ink-600);
  }

  .add-series {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.25rem;
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    white-space: nowrap;
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .add-series:hover {
      background-color: var(--color-brand-50);
    }
  }

  .td {
    padding: 0.25rem;
  }

  .category {
    width: 100%;
    min-width: 5rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
  }

  .value {
    width: 100%;
    min-width: 3.5rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .add-row {
    margin-top: 0.25rem;
    display: flex;
    gap: 0.5rem;
  }

  .add-category {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.25rem;
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .add-category:hover {
      background-color: var(--color-brand-50);
    }
  }

  .paste {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.25rem;
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .paste:hover {
      background-color: var(--color-brand-50);
    }
  }

  .point-colors {
    margin-top: 0.75rem;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }
</style>
