<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { getChrome } from '../context'
  import Dialog from './Dialog.svelte'

  const chrome = getChrome()
  const t = $derived(chrome.t)
  let { hasHeader }: { hasHeader: boolean } = $props()
</script>

<Dialog
  label={t('appRemoveDuplicates')}
  className="sort-dialog"
  onClose={chrome.closeDialog}
  title={t('appRemoveDuplicates')}
>
  <div class="dialog-body">
    <p class="dialog-note">{t('appRemoveDuplicatesNote')}</p>
    <label class="sort-header-check">
      <input type="checkbox" bind:checked={hasHeader} />
      {t('appMyDataHasHeaders')}
    </label>
  </div>
  <footer class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('appCancel')}</button>
    <button
      class="gladoffice-dialog-primary"
      onclick={() => {
        chrome.run(`remove-duplicates:${hasHeader ? 1 : 0}`)
        chrome.closeDialog()
      }}>{t('appOk')}</button
    >
  </footer>
</Dialog>
