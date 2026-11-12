<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ClipboardPaste, Plus, X } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { ChartData, ChartElement } from '../../types'
  import { t } from '../../i18n'
  import {
    comboLayout,
    fillChartData,
    isPie,
    parseChartNumber,
    resizeChartData,
  } from '../../chart/data'
  import { mayHoldTable } from '../../slides/paste-route'
  import { toast } from '../overlays.svelte'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '../ui/Icon.svelte'
  import Modal from '../ui/Modal.svelte'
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
    const chart = structuredClone($state.snapshot(el.chart))
    draft = chart
    pointColors = !isPie(chart.type) && chart.series.some((s) => s.pointColors?.some(Boolean))
  })
  const pie = $derived(isPie(draft.type))

  const parse = parseChartNumber
  const resize = (rows: number, cols: number) => resizeChartData(draft, rows, cols)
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
    if (!grid || !fillChartData(draft, grid)) toast(t('No table on the clipboard'))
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
      toast(
        t('Press {key} to paste', {
          key: /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘V' : 'Ctrl+V',
        }),
      )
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
  const apply = () => {
    const next = $state.snapshot(draft)
    editor.updateElements([el.id], (e) => {
      if (e.type === 'chart') e.chart = next
    })
    onClose()
  }
</script>

<Modal {open} {onClose} title={t('Edit data')} width={640}>
  <div class="max-h-[60vh] overflow-auto" data-chart-data onpaste={onGridPaste}>
    <table class="w-full border-collapse text-xs">
      <thead>
        <tr>
          <th class="sticky top-0 bg-surface p-1 text-left font-semibold text-ink-500">
            {t('Categories')}
          </th>
          {#each draft.series as s, j (j)}
            <th class="sticky top-0 bg-surface p-1">
              <div class="flex items-center gap-1">
                <input
                  class="w-full min-w-16 rounded border border-ink-200 px-1.5 py-1 font-semibold"
                  aria-label={t('Series name')}
                  bind:value={s.name}
                />
                {#if !pie}
                  <ColorPickerPopover
                    label={t('Color')}
                    value={s.color ?? 'transparent'}
                    onChange={(c) => {
                      if (typeof c === 'string') s.color = c
                    }}
                  />
                {/if}
                {#if draft.series.length > 1}
                  <button
                    type="button"
                    class="rounded p-0.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
                    aria-label={t('Delete')}
                    title={t('Delete')}
                    onclick={() => draft.series.splice(j, 1)}><Icon icon={X} size={12} /></button
                  >
                {/if}
              </div>
              {#if draft.type === 'combo'}
                <!-- PowerPoint's Combo: each series columns or a line, on either axis -->
                {@const layout = comboLayout(draft)[j]!}
                <div class="mt-1 flex items-center gap-1.5 font-normal" data-combo-series={j}>
                  <select
                    aria-label={t('Chart type')}
                    class="rounded border border-ink-200 bg-surface px-1 py-0.5"
                    value={layout.line ? 'line' : 'column'}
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
                  >
                    <option value="column">{t('Column')}</option>
                    <option value="line">{t('Line')}</option>
                  </select>
                  <label class="flex items-center gap-1 text-[11px] text-ink-600"
                    ><input
                      type="checkbox"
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
            <th class="sticky top-0 bg-surface p-1">
              <button
                type="button"
                data-add-series
                class="flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-1 text-brand-600 hover:bg-brand-50"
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
            <td class="p-1">
              <div class="flex items-center gap-1">
                <input
                  class="w-full min-w-20 rounded border border-ink-200 px-1.5 py-1"
                  aria-label={t('Categories')}
                  bind:value={draft.categories[i]}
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
              <td class="p-1">
                <div class="flex items-center gap-1">
                  <input
                    class="w-full min-w-14 rounded border border-ink-200 px-1.5 py-1 text-right tabular-nums"
                    inputmode="decimal"
                    aria-label="{s.name} · {draft.categories[i]}"
                    data-value="{i}:{j}"
                    value={s.values[i] ?? ''}
                    onchange={(e) => (s.values[i] = parse(e.currentTarget.value))}
                  />
                  {#if pointColors && !pie}
                    <ColorPickerPopover
                      label={t('Color')}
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
            <td class="p-1">
              {#if draft.categories.length > 1}
                <button
                  type="button"
                  class="rounded p-0.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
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
    <div class="mt-1 flex gap-2">
      <button
        type="button"
        data-add-category
        class="flex items-center gap-1 rounded px-1.5 py-1 text-xs text-brand-600 hover:bg-brand-50"
        onclick={() => resize(draft.categories.length + 1, draft.series.length)}
        ><Icon icon={Plus} size={12} />{t('Add category')}</button
      >
      <button
        type="button"
        data-paste-chart-data
        class="flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-xs text-brand-600 hover:bg-brand-50"
        onclick={pasteData}><Icon icon={ClipboardPaste} size={12} />{t('Paste data')}</button
      >
    </div>
  </div>
  {#if !pie}
    <label class="mt-3 flex items-center gap-2 text-xs text-ink-700">
      <Switch
        on={pointColors}
        label={t('Color single values')}
        onChange={(on) => (pointColors = on)}
      />
      {t('Color single values')}
    </label>
  {/if}
  <div class="mt-4 flex justify-end gap-2">
    <button
      type="button"
      class="rounded-lg px-3 py-1.5 text-sm text-ink-600 hover:bg-ink-100"
      onclick={onClose}>{t('Cancel')}</button
    >
    <button
      type="button"
      data-apply-chart-data
      class="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-on-brand hover:bg-brand-700"
      onclick={apply}>{t('Apply')}</button
    >
  </div>
</Modal>
