<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Excel's Select Data Source: rename, repoint, add, remove and reorder series, or
     switch row and column. Applies as one full series replacement (one undo step). -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { transposeChartSeries } from '@gladoffice/xlsx-gateway/domain/chart-visual'
  import type { ChartEditData, ChartPanelState } from '../../renderer/panel-models'
  import { getChrome } from '../context'
  import Dialog from '../dialogs/Dialog.svelte'

  interface SeriesRow {
    name: string
    valuesRange: string
    categoriesRange: string
    /// Index into the chart's current series; null for a freshly added row.
    source: number | null
  }

  let { panel }: { panel: ChartPanelState } = $props()

  const chrome = getChrome()
  const t = $derived(chrome.t)
  const chart = $derived(panel.chart)
  // The rows start from the chart at open time; later publishes do not reset them.
  let rows: SeriesRow[] = $state(
    untrack(() =>
      panel.chart.series.map((series, index) => ({
        name: series.name,
        valuesRange: '',
        categoriesRange: '',
        source: index,
      })),
    ),
  )
  let error: string | null = $state(null)
  let busy = $state(false)
  const close = (): void => chrome.actions.closeChartPanel()

  function moveRow(index: number, delta: -1 | 1): void {
    const row = rows[index]
    const other = rows[index + delta]
    if (!row || !other) return
    rows[index] = other
    rows[index + delta] = row
  }

  async function buildSeriesSet(): Promise<NonNullable<ChartEditData['seriesSet']>> {
    const entries: NonNullable<ChartEditData['seriesSet']> = []
    for (const [at, row] of rows.entries()) {
      const original = row.source === null ? undefined : chart.series[row.source]
      const name = row.name.trim() || original?.name || t('appSeriesN', { n: at + 1 })
      const valuesRange = row.valuesRange.trim()
      const categoriesRange = row.categoriesRange.trim()
      if (!original && !valuesRange) throw new Error(t('appSeriesNeedsValues', { name }))
      let values = original?.values ?? []
      let valuesRef = original?.valuesRef
      if (valuesRange) {
        const read = await chrome.actions.readChartVector(valuesRange)
        values = read.vector.map((value) => {
          const numeric = typeof value === 'number' ? value : Number(String(value ?? '').trim())
          return Number.isFinite(numeric) ? numeric : 0
        })
        valuesRef = read.ref
      }
      let categories = original?.categories
      let categoriesRef = original?.categoriesRef
      if (categoriesRange) {
        const read = await chrome.actions.readChartVector(categoriesRange)
        categories = read.vector.map((value) => String(value ?? '').slice(0, 255))
        categoriesRef = read.ref
      }
      entries.push({
        name: name.slice(0, 255),
        values,
        ...(categories === undefined ? {} : { categories }),
        ...(valuesRef === undefined ? {} : { valuesRef }),
        ...(categoriesRef === undefined ? {} : { categoriesRef }),
        ...(original?.color === undefined ? {} : { color: original.color }),
      })
    }
    if (entries.length === 0) throw new Error(t('appKeepOneSeries'))
    return entries
  }

  function switchRowColumn(): void {
    const seriesSet = transposeChartSeries(chart.series, (n) => t('appSeriesN', { n }))
    if (!seriesSet) {
      error = t('appNoCategoriesToSwitch')
      return
    }
    chrome.actions.editChart({ seriesSet })
    close()
  }

  function apply(): void {
    busy = true
    error = null
    buildSeriesSet()
      .then((seriesSet) => {
        chrome.actions.editChart({ seriesSet })
        close()
      })
      .catch((reason: unknown) => {
        error = reason instanceof Error ? reason.message : t('appCannotReadDataRange')
      })
      .finally(() => (busy = false))
  }

  const placeholder = (row: SeriesRow, ref: 'valuesRef' | 'categoriesRef'): string =>
    row.source !== null
      ? (chart.series[row.source]?.[ref] ?? t('appKeepUnchanged'))
      : t(ref === 'valuesRef' ? 'appValuesRangeExample' : 'appCategoriesRangeExample')
</script>

<Dialog
  label={t('appSelectDataSource')}
  className="select-data-dialog"
  onClose={close}
  title={t('appSelectDataSource')}
>
  <div class="dialog-body">
    {#if !panel.supported}
      <p>{t('appComboNoSelectData')}</p>
    {:else}
      <div class="select-data-row select-data-head">
        <span>{t('appSeriesName')}</span>
        <span>{t('appValuesRange')}</span>
        <span>{t('appCategoriesRange')}</span>
        <span></span>
      </div>
      <div class="select-data-rows">
        {#each rows as row, index (index)}
          <div class="select-data-row">
            <input bind:value={row.name} placeholder={t('appSeriesN', { n: index + 1 })} />
            <input bind:value={row.valuesRange} placeholder={placeholder(row, 'valuesRef')} />
            <input
              bind:value={row.categoriesRange}
              placeholder={placeholder(row, 'categoriesRef')}
            />
            <span>
              <button
                data-tip={t('appMoveUp')}
                aria-label={t('appMoveUp')}
                disabled={index === 0}
                onclick={() => moveRow(index, -1)}>↑</button
              >
              <button
                data-tip={t('appMoveDown')}
                aria-label={t('appMoveDown')}
                disabled={index === rows.length - 1}
                onclick={() => moveRow(index, 1)}>↓</button
              >
              <button
                data-tip={t('appRemoveSeries')}
                aria-label={t('appRemoveSeries')}
                onclick={() => rows.splice(index, 1)}>✕</button
              >
            </span>
          </div>
        {/each}
      </div>
      <div class="select-data-actions">
        <button
          disabled={rows.length >= 24}
          onclick={() =>
            rows.push({ name: '', valuesRange: '', categoriesRange: '', source: null })}
          >{t('appAddSeries')}</button
        >
        <button disabled={chart.series.length === 0} onclick={switchRowColumn}
          >{t('appSwitchRowColumn')}</button
        >
      </div>
    {/if}
    {#if error}<div class="chart-editor-error">{error}</div>{/if}
  </div>
  <footer class="gladoffice-dialog-actions">
    <button data-command="panel.closeChartPanel" onclick={close}>{t('appCancel')}</button>
    <button
      class="gladoffice-dialog-primary"
      disabled={!panel.supported || busy || rows.length === 0}
      onclick={apply}>{busy ? t('appReading') : t('appOk')}</button
    >
  </footer>
</Dialog>
