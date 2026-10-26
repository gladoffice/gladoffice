<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy } from 'svelte'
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
    if (choice === 'keep' && remember) localStorage.setItem(DELIMITED_SAVE_NO_WARNING, '1')
    dialog.resolve(choice)
    chrome.closeDialog()
  }
  onDestroy(() => dialog.resolve('cancel'))
</script>

<Dialog
  label={t('appDelimitedSaveTitle', { format })}
  className="recovery-dialog"
  onClose={chrome.closeDialog}
>
  <section class="dialog-body">
    <div class="recovery-heading"><h2>{t('appDelimitedSaveTitle', { format })}</h2></div>
    <p class="recovery-body">{t('appDelimitedSaveBody', { format })}</p>
    <label><input type="checkbox" bind:checked={remember} /> {t('appDelimitedSaveDontAsk')}</label>
  </section>
  <div class="dialog-actions">
    <button class="secondary" onclick={chrome.closeDialog}>{t('appDialogCancel')}</button>
    <button class="secondary" onclick={() => choose('xlsx')}>{t('appDelimitedSaveXlsx')}</button>
    <button class="primary-action" data-autofocus onclick={() => choose('keep')}>
      {t('appDelimitedSaveKeep', { format })}
    </button>
  </div>
</Dialog>
