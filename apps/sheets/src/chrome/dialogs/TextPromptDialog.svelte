<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. Svelte port of the chart text, row height / column width and
     link dialogs (ExcelShell.tsx), which share one single-field layout. -->
<script lang="ts">
  import { formatUnitValue, parseUnitValue, type Unit } from '@gladoffice/ui/units'
  import { isComposing } from '@gladoffice/ui/composing'
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { getChrome } from '../context'
  import type { ChromeDialog } from '../types'
  import Dialog from './Dialog.svelte'

  let { dialog }: { dialog: Extract<ChromeDialog, { kind: 'chart-text' | 'axis-size' | 'link' }> } =
    $props()

  const chrome = getChrome()
  const t = $derived(chrome.t)
  const chart = chrome.snapshot.selectedChart
  const link = chrome.snapshot.selectionFormat?.link ?? null
  // A dialog instance serves one request (Dialogs.svelte keys it), so its prop is fixed.
  // svelte-ignore state_referenced_locally
  const initial =
    dialog.kind === 'chart-text'
      ? dialog.target === 'title'
        ? (chart?.title ?? '')
        : ((dialog.target === 'axis-category'
            ? chart?.axisTitles?.category
            : chart?.axisTitles?.value) ?? '')
      : dialog.kind === 'link'
        ? (link ?? '')
        : ''
  let value = $state(initial)

  const heading = $derived(
    dialog.kind === 'chart-text'
      ? t(
          (
            {
              title: 'appChartTitleEl',
              'axis-category': 'appCategoryAxisTitle',
              'axis-value': 'appValueAxisTitle',
            } as const
          )[dialog.target],
        )
      : dialog.kind === 'axis-size'
        ? t(dialog.axis === 'row' ? 'appRowHeight' : 'appColWidth')
        : t(link ? 'appEditLinkTitle' : 'appInsertLinkTitle'),
  )
  const fieldLabel = $derived(
    dialog.kind === 'chart-text'
      ? t(dialog.target === 'title' ? 'appTitleText' : 'appAxisTitleText')
      : dialog.kind === 'axis-size'
        ? t(dialog.axis === 'row' ? 'appRowHeightLabel' : 'appColWidthLabel')
        : t('appLinkAddressLabel'),
  )
  // A row height is in points (a typed unit converts; shell.md, Units inside number fields);
  // a column width is in characters, which has no unit symbol.
  const unit: Unit | '' = $derived(dialog.kind === 'axis-size' && dialog.axis === 'row' ? 'pt' : '')
  const typed = $derived(
    unit ? parseUnitValue(value, unit) : Number(value.trim().replace(',', '.')),
  )
  const size = $derived(typed === null ? NaN : Number(formatUnitValue(typed)))
  // Excel's limits: 409.5 points per row, 255 characters per column.
  const valid = $derived(
    dialog.kind === 'axis-size'
      ? value.trim() !== '' &&
          Number.isFinite(size) &&
          typed! >= 0 &&
          typed! <= (dialog.axis === 'row' ? 409.5 : 255)
      : dialog.kind === 'link'
        ? value.trim() !== ''
        : true,
  )

  function apply(): void {
    if (!valid) return
    if (dialog.kind === 'chart-text') {
      const command = {
        title: 'chart-title',
        'axis-category': 'chart-axis-cat',
        'axis-value': 'chart-axis-val',
      }[dialog.target]
      // An empty axis title removes it; an empty chart title blanks it.
      chrome.run(`${command}:${value.trim()}`)
    } else if (dialog.kind === 'axis-size')
      chrome.run(`${dialog.axis === 'row' ? 'row-height' : 'col-width'}:${size}`)
    else chrome.run(`link-set:${encodeURIComponent(value)}`)
    chrome.closeDialog()
  }
</script>

<Dialog label={heading} className="link-dialog" onClose={chrome.closeDialog} title={heading}>
  <div class="dialog-body">
    <label>
      {fieldLabel}
      <UnitBox {unit}>
        {#snippet children(unitId)}
          <input
            data-autofocus
            type="text"
            inputmode={dialog.kind === 'axis-size' ? 'decimal' : undefined}
            maxlength={dialog.kind === 'chart-text' ? 255 : undefined}
            placeholder={dialog.kind === 'link' ? t('appLinkPlaceholder') : undefined}
            aria-describedby={unitId}
            bind:value
            onkeydown={(event) => {
              if (event.key === 'Enter' && !isComposing(event)) apply()
            }}
          />
        {/snippet}
      </UnitBox>
    </label>
  </div>
  <footer class="gladoffice-dialog-actions">
    {#if dialog.kind === 'link' && link}
      <button
        onclick={() => {
          chrome.run('link-remove')
          chrome.closeDialog()
        }}>{t('appRemoveLink')}</button
      >
    {/if}
    <button onclick={chrome.closeDialog}>{t('appCancel')}</button>
    <button class="gladoffice-dialog-primary" disabled={!valid} onclick={apply}>{t('appOk')}</button
    >
  </footer>
</Dialog>
