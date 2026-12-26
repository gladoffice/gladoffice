<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Excel's custom auto-filter (Data > Advanced), minimal: one column, up to two
     conditions joined by AND or OR, applied the same way as the AI's filter op. -->
<script lang="ts">
  import type { AdvancedFilterColumn, AdvancedFilterOperator } from '../../renderer/dialog-models'
  import { handleApplyAdvancedFilter } from '../../renderer/advanced-filter-action'
  import { getChrome } from '../context'
  import Dropdown from '@gladoffice/ui/svelte/Dropdown.svelte'
  import type { SheetsKey } from '../i18n'
  import Dialog from './Dialog.svelte'

  let { columns }: { columns: readonly AdvancedFilterColumn[] } = $props()

  const OPERATORS: readonly (readonly [AdvancedFilterOperator, SheetsKey])[] = [
    ['equal', 'dlgAdvFilterOpEqual'],
    ['notEqual', 'dlgAdvFilterOpNotEqual'],
    ['greaterThan', 'dlgAdvFilterOpGreaterThan'],
    ['greaterThanOrEqual', 'dlgAdvFilterOpGreaterThanOrEqual'],
    ['lessThan', 'dlgAdvFilterOpLessThan'],
    ['lessThanOrEqual', 'dlgAdvFilterOpLessThanOrEqual'],
  ]
  const chrome = getChrome()
  const t = $derived(chrome.t)
  const operatorOptions = $derived(OPERATORS.map(([value, label]) => ({ value, label: t(label) })))
  // svelte-ignore state_referenced_locally
  let colId = $state(columns[0]?.colId ?? 0)
  let operator1: AdvancedFilterOperator = $state('equal')
  let value1 = $state('')
  let operator2: AdvancedFilterOperator = $state('equal')
  let value2 = $state('')
  let and = $state(true)
  let error: string | null = $state(null)

  function ok(): void {
    if (value1 === '') {
      error = t('dlgAdvFilterNeedValue1')
      return
    }
    error = handleApplyAdvancedFilter(chrome.actions.dataTools(), {
      colId,
      and,
      filters: [
        { operator: operator1, val: value1 },
        ...(value2 === '' ? [] : [{ operator: operator2, val: value2 }]),
      ],
    })
    if (error === null) chrome.closeDialog()
  }
</script>

<Dialog label={t('dlgAdvFilterTitle')} onClose={chrome.closeDialog} title={t('dlgAdvFilterTitle')}>
  {#if columns.length === 0}
    <p class="dialog-note">{t('dlgAdvFilterNoColumns')}</p>
  {:else}
    <div class="dialog-grid">
      <label class="dialog-span">
        {t('dlgAdvFilterColumn')}
        <Dropdown
          ariaLabel={t('dlgAdvFilterColumn')}
          value={String(colId)}
          options={columns.map((column) => ({ value: String(column.colId), label: column.label }))}
          onPick={(value) => (colId = Number(value))}
        />
      </label>
      <label>
        {t('dlgAdvFilterCondition1')}
        <Dropdown
          ariaLabel={t('dlgAdvFilterCondition1')}
          value={operator1}
          options={operatorOptions}
          onPick={(value) => (operator1 = value)}
        />
      </label>
      <label>
        {t('dlgAdvFilterValue')}
        <input bind:value={value1} />
      </label>
      <label class="dialog-check">
        <input
          type="radio"
          name="advanced-filter-join"
          checked={and}
          onchange={() => (and = true)}
        />
        {t('dlgAdvFilterAnd')}
      </label>
      <label class="dialog-check">
        <input
          type="radio"
          name="advanced-filter-join"
          checked={!and}
          onchange={() => (and = false)}
        />
        {t('dlgAdvFilterOr')}
      </label>
      <label>
        {t('dlgAdvFilterCondition2')}
        <Dropdown
          ariaLabel={t('dlgAdvFilterCondition2')}
          value={operator2}
          options={operatorOptions}
          onPick={(value) => (operator2 = value)}
        />
      </label>
      <label>
        {t('dlgAdvFilterValue')}
        <input bind:value={value2} />
      </label>
      <p class="dialog-note dialog-span">{t('dlgAdvFilterNote')}</p>
    </div>
  {/if}
  {#if error}<p class="dialog-note" role="alert">{error}</p>{/if}
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgCancel')}</button>
    {#if columns.length > 0}
      <button class="gladoffice-dialog-primary" onclick={ok}>{t('dlgOk')}</button>
    {/if}
  </div>
</Dialog>
