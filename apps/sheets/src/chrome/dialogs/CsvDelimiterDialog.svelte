<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The delimiter by hand: Data › From Text/CSV before its file picker, Reopen as… for a CSV
     tab (spreadsheet.md, CSV delimiter). An empty value is Automatic, the delimiter rule. -->
<script lang="ts">
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { getChrome } from '../context'
  import Dialog from './Dialog.svelte'

  let { reopen }: { reopen: boolean } = $props()
  const chrome = getChrome()
  const t = $derived(chrome.t)
  const opened = reopen ? chrome.snapshot.csvDelimiter : null
  // a `sep=|` file's delimiter is none of the four: Automatic reads its sep= line again
  let delimiter = $state(opened !== null && [',', ';', '\t'].includes(opened) ? opened : '')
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
  </div>
  <footer class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('appCancel')}</button>
    <button
      class="gladoffice-dialog-primary"
      onclick={() => {
        // the picker needs this click's user activation: run before the dialog closes
        chrome.run(`${reopen ? 'csv-reopen' : 'import-csv'}:${delimiter}`)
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
