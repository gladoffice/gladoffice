<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Excel's Data > Subtotal, minimal: one "at each change in" column, one
     aggregated column; SUBTOTAL rows go in per group plus a grand total. -->
<script lang="ts">
  import type { SubtotalConfig } from '../../renderer/dialog-models'
  import { getChrome } from '../context'
  import Dropdown from '@gladoffice/ui/svelte/Dropdown.svelte'
  import Dialog from './Dialog.svelte'

  const chrome = getChrome()
  const t = $derived(chrome.t)
  const fields = chrome.actions.pivotFields()
  let groupCol = $state(fields[0]?.colIndex ?? 0)
  let valueCol = $state(fields[1]?.colIndex ?? fields[0]?.colIndex ?? 0)
  let agg: SubtotalConfig['agg'] = $state('sum')
  let error: string | null = $state(null)
  const fieldOptions = fields.map((field) => ({
    value: String(field.colIndex),
    label: field.label,
  }))
</script>

<Dialog label={t('dlgSubtotalTitle')} onClose={chrome.closeDialog} title={t('dlgSubtotalTitle')}>
  {#if fields.length === 0}
    <p class="dialog-note">{t('dlgSubtotalNoFields')}</p>
  {:else}
    <div class="dialog-grid">
      <label>
        {t('dlgSubtotalGroupBy')}
        <Dropdown
          ariaLabel={t('dlgSubtotalGroupBy')}
          value={String(groupCol)}
          options={fieldOptions}
          onPick={(value) => (groupCol = Number(value))}
        />
      </label>
      <label>
        {t('dlgSubtotalFunction')}
        <Dropdown
          ariaLabel={t('dlgSubtotalFunction')}
          value={agg}
          options={[
            { value: 'sum', label: t('dlgPivotAggSum') },
            { value: 'count', label: t('dlgPivotAggCount') },
            { value: 'average', label: t('dlgPivotAggAverage') },
          ]}
          onPick={(value) => (agg = value)}
        />
      </label>
      <label>
        {t('dlgSubtotalAddTo')}
        <Dropdown
          ariaLabel={t('dlgSubtotalAddTo')}
          value={String(valueCol)}
          options={fieldOptions}
          onPick={(value) => (valueCol = Number(value))}
        />
      </label>
      <p class="dialog-note">{t('dlgSubtotalNote')}</p>
    </div>
  {/if}
  {#if error}<p class="dialog-note" role="alert">{error}</p>{/if}
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgCancel')}</button>
    {#if fields.length > 0}
      <button
        class="gladoffice-dialog-primary"
        onclick={() => {
          error = chrome.actions.createSubtotal({ groupCol, valueCol, agg })
          // the offer to load the workbook may stand in its place
          if (error === null && chrome.dialog?.kind === 'subtotal') chrome.closeDialog()
        }}>{t('dlgOk')}</button
      >
    {/if}
  </div>
</Dialog>
