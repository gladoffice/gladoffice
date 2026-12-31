<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The Ask me prompt for a version the app found by itself (docs/spec/desktop-electron.md,
  // Ask me). A close without a button neither installs nor skips.
  import { keepFocus } from '@gladoffice/ui/keep-focus'
  import { showModalWhen } from '@gladoffice/ui/show-modal'
  import { t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import { runUpdateCommand, setUpdateMode, skipUpdate } from '../lib/desktop-updates'
  import { updatePrompts } from '../lib/update-prompts.svelte'

  let dialog = $state<HTMLDialogElement>()
  let stopAsking = $state(false)
  let off = $state(false)
  const version = $derived(updatePrompts.ready ?? '')

  $effect(() => {
    showModalWhen(dialog, updatePrompts.ready, { close: true })
  })

  const failed = (error: unknown) => console.error('GladOffice could not answer the update', error)

  function answer(now: boolean): void {
    ;(now ? runUpdateCommand('updates_install') : skipUpdate(version)).catch(failed)
    if (!stopAsking) {
      dialog?.close()
      return
    }
    setUpdateMode('off').catch(failed)
    off = true
  }

  function closed(): void {
    updatePrompts.ready = undefined
    stopAsking = false
    off = false
  }
</script>

<dialog
  id="update-ready-prompt"
  class="shell-dialog gladoffice-dialog"
  aria-labelledby="update-ready-title"
  bind:this={dialog}
  onclose={closed}
  {@attach keepFocus}
>
  <div class="gladoffice-dialog-header">
    <h2 id="update-ready-title" class="gladoffice-dialog-title">
      {t('updateReadyTitle', { version })}
    </h2>
    <button
      data-close
      type="button"
      class="gladoffice-dialog-close"
      aria-label={t('close')}
      onclick={() => dialog?.close()}
    ></button>
  </div>
  {#if off}
    <p id="update-ready-off" role="status">{t('updateReadyOff')}</p>
    <div class="gladoffice-dialog-actions">
      <button
        type="button"
        id="update-ready-ok"
        class="gladoffice-dialog-primary"
        onclick={() => dialog?.close()}>{t('ok')}</button
      >
    </div>
  {:else}
    <p>
      <a
        id="update-ready-whats-new"
        href="https://github.com/gladoffice/gladoffice/releases/tag/v{version}"
        target="_blank"
        rel="noopener noreferrer">{t('updateReadyWhatsNew')}</a
      >
    </p>
    <label class="update-ready-stop">
      <input type="checkbox" id="update-ready-stop" bind:checked={stopAsking} />
      {t('updateReadyStopAsking')}
    </label>
    <div class="gladoffice-dialog-actions">
      <button type="button" id="update-ready-later" onclick={() => answer(false)}
        >{t('updateReadyLater')}</button
      >
      <button
        type="button"
        id="update-ready-now"
        class="gladoffice-dialog-primary"
        onclick={() => answer(true)}>{t('updateReadyNow')}</button
      >
    </div>
  {/if}
</dialog>

<style>
  .update-ready-stop {
    display: flex;
    gap: 8px;
    align-items: center;
    color: var(--text);
    cursor: pointer;
  }
  .update-ready-stop input {
    margin: 0;
    accent-color: var(--accent);
    cursor: pointer;
  }
</style>
