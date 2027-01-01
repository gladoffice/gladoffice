<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Of a large workbook the grid has a part: a command that needs all of it, such as a filter or
     a sort, offers to load the rest first (offerFullLoad). -->
<script lang="ts">
  import { getChrome } from '../context'
  import Dialog from './Dialog.svelte'

  let { tooLarge }: { tooLarge: boolean } = $props()

  const chrome = getChrome()
  const t = $derived(chrome.t)
</script>

<Dialog
  label={t('appFullLoadFilterTitle')}
  title={t('appFullLoadFilterTitle')}
  className="recovery-dialog"
  backdropCloses={false}
  onClose={chrome.closeDialog}
>
  <section class="dialog-body">
    <p class="recovery-body">{t(tooLarge ? 'appFullLoadTooLarge' : 'appFullLoadFilterBody')}</p>
  </section>
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('appDialogCancel')}</button>
    {#if !tooLarge}
      <button
        class="gladoffice-dialog-primary"
        data-autofocus
        onclick={() => {
          chrome.closeDialog()
          chrome.actions.loadEntireWorkbook()
        }}>{t('appFullLoadStart')}</button
      >
    {/if}
  </div>
</Dialog>
