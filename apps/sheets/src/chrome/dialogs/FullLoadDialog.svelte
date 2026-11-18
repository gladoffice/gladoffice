<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- While a workbook streams in, a filter would count only the loaded part, so the
     user gets an explicit offer to load the whole workbook first. -->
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
