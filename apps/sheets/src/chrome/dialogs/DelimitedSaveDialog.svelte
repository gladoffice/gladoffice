<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import { writeLocalPref } from '@gladoffice/platform/local-pref'
  import { getChrome } from '../context'
  import { DELIMITED_SAVE_NO_WARNING } from '../delimited-save'
  import type { ChromeDialog } from '../types'
  import Dialog from './Dialog.svelte'

  let { dialog }: { dialog: Extract<ChromeDialog, { kind: 'delimited-save' }> } = $props()
  const chrome = getChrome()
  const t = $derived(chrome.t)
  const format = $derived(dialog.format.toUpperCase())
  let remember = $state(false)

  function choose(choice: 'keep' | 'xlsx') {
    if (choice === 'keep' && remember) writeLocalPref(DELIMITED_SAVE_NO_WARNING, '1')
    dialog.resolve(choice)
    chrome.closeDialog()
  }
  onDestroy(() => dialog.resolve('cancel'))
</script>

<Dialog
  label={t('appDelimitedSaveTitle', { format })}
  title={t('appDelimitedSaveTitle', { format })}
  className="recovery-dialog"
  onClose={chrome.closeDialog}
>
  <section class="dialog-body">
    <p class="recovery-body">{t('appDelimitedSaveBody', { format })}</p>
    <label><input type="checkbox" bind:checked={remember} /> {t('appDelimitedSaveDontAsk')}</label>
  </section>
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('appDialogCancel')}</button>
    <button onclick={() => choose('xlsx')}>{t('appDelimitedSaveXlsx')}</button>
    <button class="gladoffice-dialog-primary" data-autofocus onclick={() => choose('keep')}>
      {t('appDelimitedSaveKeep', { format })}
    </button>
  </div>
</Dialog>
