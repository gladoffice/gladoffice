<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../i18n/runtime.svelte'
  import type { SaveFormat } from '@gladoffice/platform'
  import { en, type ShellKey } from '../i18n/en'
  import { dialogs, type CloseAnswer } from '../lib/dialogs.svelte'

  let closeDialog = $state<HTMLDialogElement>()
  let saveDialog = $state<HTMLDialogElement>()
  let confirmDialog = $state<HTMLDialogElement>()
  let formatDialog = $state<HTMLDialogElement>()
  let bridgeDialog = $state<HTMLDialogElement>()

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
  $effect(() => {
    if (!dialogs.saveFormat || !formatDialog || formatDialog.open) return
    formatDialog.returnValue = 'cancel'
    formatDialog.showModal()
  })
  $effect(() => {
    if (!bridgeDialog) return
    // closed unanswered when every client waiting for it left
    if (!dialogs.bridge) return void (bridgeDialog.open && bridgeDialog.close())
    if (bridgeDialog.open) return
    // Escape closes without a value: Deny
    bridgeDialog.returnValue = 'deny'
    bridgeDialog.showModal()
  })
  const chosenFormat = $derived(
    dialogs.saveFormat?.formats.find((format) => format.id === dialogs.saveFormat?.selected),
  )
  // Shell labels name the types editors write today, a kind's own first (the Video viewer's
  // animated GIF is not the picture editor's layered one); another type shows its extension.
  const formatLabel = (format: SaveFormat) => {
    const own = `saveFormat_${dialogs.saveFormat?.kind}_${format.id}`
    if (own in en) return t(own as ShellKey)
    return `saveFormat_${format.id}` in en
      ? t(`saveFormat_${format.id}` as ShellKey)
      : `.${format.extensions[0]}`
  }
  const notices = {
    macros: 'saveFormatNoticeMacros',
    lossy: 'saveFormatNoticeLossy',
    converter: 'saveFormatNoticeConverter',
  } as const
  // a lossy type's caution names what it loses, by the type's media family
  const lossyNotices: Record<string, ShellKey> = {
    image: 'saveFormatNoticeLossyPicture',
    audio: 'saveFormatNoticeLossySound',
    video: 'saveFormatNoticeLossyVideo',
    // a 3D scene as plain geometry (scene3d.md, Save As and Export)
    model: 'saveFormatNoticeLossyModel',
  }
  const noticeKey = (format: SaveFormat): ShellKey | undefined =>
    format.notice === 'lossy'
      ? (lossyNotices[format.mimeType.split('/')[0]!] ?? notices.lossy)
      : format.notice && notices[format.notice]
  const chosenNotice = $derived(chosenFormat && noticeKey(chosenFormat))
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
      {dialogs.saveReady ? t('saveReadyPrompt', { name: dialogs.saveReady.name }) : ''}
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
        }}>{t('saveReadyAction')}</button
      >
    </div>
  </form>
</dialog>

<dialog
  id="confirm-dialog"
  class="shell-dialog"
  aria-labelledby="confirm-title"
  aria-describedby="confirm-message"
  bind:this={confirmDialog}
  onclose={() => dialogs.confirm?.answer(confirmDialog!.returnValue === 'confirm')}
>
  <form method="dialog">
    <h2 id="confirm-title">{dialogs.confirm?.title ?? ''}</h2>
    <p id="confirm-message">{dialogs.confirm?.message ?? ''}</p>
    <div class="dialog-actions">
      <button value="cancel" class="quiet-button">{t('cancel')}</button>
      <button value="confirm" class="primary-button">{dialogs.confirm?.confirm ?? ''}</button>
    </div>
  </form>
</dialog>

<dialog
  id="bridge-dialog"
  class="shell-dialog"
  aria-labelledby="bridge-title"
  aria-describedby="bridge-message bridge-detail"
  bind:this={bridgeDialog}
  onclose={() => dialogs.bridge?.answer(bridgeDialog!.returnValue === 'allow')}
>
  <form method="dialog">
    <h2 id="bridge-title">{t('bridgeAskTitle')}</h2>
    <p id="bridge-message">
      {dialogs.bridge ? t('bridgeAskMessage', { name: dialogs.bridge.name }) : ''}
    </p>
    <p id="bridge-detail">{t('bridgeAskDetail')}</p>
    <div class="dialog-actions">
      <button value="deny" class="quiet-button">{t('bridgeDeny')}</button>
      <button value="allow" class="primary-button">{t('bridgeAllow')}</button>
    </div>
  </form>
</dialog>

<dialog
  id="save-format-dialog"
  class="shell-dialog"
  aria-labelledby="save-format-title"
  bind:this={formatDialog}
  onclose={() =>
    dialogs.saveFormat?.answer(formatDialog!.returnValue === 'save' ? chosenFormat : undefined)}
>
  <form method="dialog">
    <h2 id="save-format-title">{t('saveFormatTitle')}</h2>
    {#if dialogs.saveFormat}
      <label class="save-format-field">
        <span>{t('saveFormatLabel')}</span>
        <select bind:value={dialogs.saveFormat.selected}>
          {#each dialogs.saveFormat.formats as format (format.id)}
            <option value={format.id}>{formatLabel(format)}</option>
          {/each}
        </select>
      </label>
      <p class="save-format-notice" role="status">
        {chosenNotice ? t(chosenNotice) : ''}
      </p>
    {/if}
    <div class="dialog-actions">
      <button value="cancel" class="quiet-button">{t('cancel')}</button>
      <button value="save" class="primary-button">{t('save')}</button>
    </div>
  </form>
</dialog>
