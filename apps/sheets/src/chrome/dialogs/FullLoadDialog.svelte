<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: the streaming filter gate's prompt (formerly inline in App.tsx). -->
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
  className="recovery-dialog"
  backdropCloses={false}
  onClose={chrome.closeDialog}
>
  <section class="dialog-body">
    <div class="recovery-heading">
      <h2>{t('appFullLoadFilterTitle')}</h2>
    </div>
    <p class="recovery-body">{t(tooLarge ? 'appFullLoadTooLarge' : 'appFullLoadFilterBody')}</p>
  </section>
  <div class="dialog-actions">
    <button class="secondary" onclick={chrome.closeDialog}>{t('appDialogCancel')}</button>
    {#if !tooLarge}
      <button
        class="primary-action"
        data-autofocus
        onclick={() => {
          chrome.closeDialog()
          chrome.actions.loadEntireWorkbook()
        }}>{t('appFullLoadStart')}</button
      >
    {/if}
  </div>
</Dialog>
