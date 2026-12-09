<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The delimiter by hand: Data › From Text/CSV before its file picker, Reopen as… for a CSV
     tab, and the decimal, as Excel's Advanced… (spreadsheet.md, CSV delimiter and CSV decimal
     separator). An empty value is Automatic: the delimiter rule, the Region's decimal. -->
<script lang="ts">
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { getChrome } from '../context'
  import Dialog from './Dialog.svelte'

  let { reopen }: { reopen: boolean } = $props()
  const chrome = getChrome()
  const t = $derived(chrome.t)
  // Reopen as… starts at the tab's delimiter and decimal; a `sep=|` file's delimiter is none
  // of the four, and Automatic reads its sep= line again
  const initial = (): string => {
    const opened = reopen ? chrome.snapshot.csvDelimiter : null
    return opened !== null && [',', ';', '\t'].includes(opened) ? opened : ''
  }
  let delimiter = $state(initial())
  const initialDecimal = (): string => (reopen ? chrome.snapshot.csvDecimal : null) ?? ''
  let decimal = $state(initialDecimal())
  const title = $derived(t(reopen ? 'appCsvReopenAs' : 'appFromTextCsv'))
</script>

<Dialog label={title} className="csv-delimiter-dialog" onClose={chrome.closeDialog} {title}>
  <div class="dialog-body">
    <label class="csv-delimiter-field">
      {t('appCsvDelimiter')}
      <Select
        bind:value={delimiter}
        label={t('appCsvDelimiter')}
        options={[
          { value: '', label: t('appCsvDelimiterAuto') },
          { value: ',', label: t('appCsvDelimiterComma') },
          { value: ';', label: t('appCsvDelimiterSemicolon') },
          { value: '\t', label: t('appCsvDelimiterTab') },
        ]}
      />
    </label>
    <label class="csv-delimiter-field">
      {t('appCsvDecimal')}
      <Select
        bind:value={decimal}
        label={t('appCsvDecimal')}
        options={[
          { value: '', label: t('appCsvDelimiterAuto') },
          { value: '.', label: t('appCsvDecimalPoint') },
          { value: ',', label: t('appCsvDelimiterComma') },
        ]}
      />
    </label>
  </div>
  <footer class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('appCancel')}</button>
    <button
      class="gladoffice-dialog-primary"
      onclick={() => {
        // the picker needs this click's user activation: run before the dialog closes
        chrome.run(`${reopen ? 'csv-reopen' : 'import-csv'}:${delimiter}:${decimal}`)
        chrome.closeDialog()
      }}>{t('appOk')}</button
    >
  </footer>
</Dialog>

<style>
  .csv-delimiter-field {
    display: flex;
    align-items: center;
    gap: 8px;
  }
</style>
