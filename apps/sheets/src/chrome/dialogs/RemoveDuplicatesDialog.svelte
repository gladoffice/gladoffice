<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: Svelte port of the Remove Duplicates dialog (ExcelShell.tsx). -->
<script lang="ts">
  import { getChrome } from '../context'
  import Dialog from './Dialog.svelte'

  const chrome = getChrome()
  const t = $derived(chrome.t)
  let hasHeader = $state(true)
</script>

<Dialog label={t('appRemoveDuplicates')} className="sort-dialog" onClose={chrome.closeDialog}>
  <header>{t('appRemoveDuplicates')}</header>
  <div class="dialog-body">
    <p class="dialog-note">{t('appRemoveDuplicatesNote')}</p>
    <label class="sort-header-check">
      <input type="checkbox" bind:checked={hasHeader} />
      {t('appMyDataHasHeaders')}
    </label>
  </div>
  <footer class="dialog-actions">
    <button onclick={chrome.closeDialog}>{t('appCancel')}</button>
    <button
      class="primary"
      onclick={() => {
        chrome.run(`remove-duplicates:${hasHeader ? 1 : 0}`)
        chrome.closeDialog()
      }}>{t('appOk')}</button
    >
  </footer>
</Dialog>
