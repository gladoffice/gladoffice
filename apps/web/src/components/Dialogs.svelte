<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../i18n/runtime.svelte'
  import { dialogs, type CloseAnswer } from '../lib/dialogs.svelte'

  let closeDialog = $state<HTMLDialogElement>()
  let saveDialog = $state<HTMLDialogElement>()
  let confirmDialog = $state<HTMLDialogElement>()

  $effect(() => {
    if (!dialogs.close || !closeDialog || closeDialog.open) return
    // Escape closes without a value; treat it as Cancel, not the previous answer.
    closeDialog.returnValue = 'cancel'
    closeDialog.showModal()
  })
  $effect(() => {
    if (dialogs.saveReady && !saveDialog?.open) saveDialog?.showModal()
  })
  $effect(() => {
    if (!dialogs.confirm || !confirmDialog || confirmDialog.open) return
    confirmDialog.returnValue = 'cancel'
    confirmDialog.showModal()
  })
</script>

<dialog
  id="close-dialog"
  class="shell-dialog"
  bind:this={closeDialog}
  onclose={() => dialogs.close?.answer((closeDialog!.returnValue || 'cancel') as CloseAnswer)}
>
  <form method="dialog">
    <h2>{t('closeTitle')}</h2>
    <p id="close-message">{dialogs.close ? t('closeMessage', { name: dialogs.close.name }) : ''}</p>
    <div class="dialog-actions">
      <button value="cancel" class="quiet-button">{t('cancel')}</button>
      <button value="discard" class="quiet-button">{t('discard')}</button>
      <button value="save" class="primary-button">{t('save')}</button>
    </div>
  </form>
</dialog>

<dialog
  id="save-dialog"
  class="shell-dialog"
  bind:this={saveDialog}
  onclose={() => dialogs.saveReady?.cancel()}
>
  <form method="dialog">
    <h2>{t('saveReadyTitle')}</h2>
    <p id="save-ready-message">
      {dialogs.saveReady ? t('saveReadyMessage', { name: dialogs.saveReady.name }) : ''}
    </p>
    <div class="dialog-actions">
      <button value="cancel" class="quiet-button">{t('cancel')}</button>
      <!-- svelte-ignore a11y_autofocus -->
      <button
        type="button"
        id="continue-save"
        class="primary-button"
        autofocus
        onclick={() => {
          // Start the save inside this trusted click, then close the dialog.
          dialogs.saveReady?.start()
          saveDialog?.close()
        }}>{t('continueSaving')}</button
      >
    </div>
  </form>
</dialog>

<dialog
  id="confirm-dialog"
  class="shell-dialog"
  bind:this={confirmDialog}
  onclose={() => dialogs.confirm?.answer(confirmDialog!.returnValue === 'confirm')}
>
  <form method="dialog">
    <h2>{dialogs.confirm?.title ?? ''}</h2>
    <p id="confirm-message">{dialogs.confirm?.message ?? ''}</p>
    <div class="dialog-actions">
      <button value="cancel" class="quiet-button">{t('cancel')}</button>
      <button value="confirm" class="primary-button">{dialogs.confirm?.confirm ?? ''}</button>
    </div>
  </form>
</dialog>
