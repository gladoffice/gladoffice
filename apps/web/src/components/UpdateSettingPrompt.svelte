<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The first-run update question (docs/spec/desktop-electron.md, First run). Only OK
  // answers it: any other close leaves it for the next start.
  import { showModalWhen } from '@gladoffice/ui/show-modal'
  import { t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import {
    asksFirstRun,
    setUpdateMode,
    UPDATE_MODES,
    updateInfo,
    type UpdateMode,
  } from '../lib/desktop-updates'
  import { firstRunDue, updatePrompts } from '../lib/update-prompts.svelte'

  let dialog = $state<HTMLDialogElement>()
  let mode = $state<UpdateMode>('auto')
  const label = (choice: UpdateMode) =>
    t(choice === 'off' ? 'appUpdatesMode_off' : `updateSettingMode_${choice}`)

  // asked again just before showing: Updates & storage or a settings import may have
  // answered meanwhile
  $effect(() => {
    if (!dialog || !firstRunDue()) return
    updateInfo().then(
      (info) => {
        if (asksFirstRun(info) && firstRunDue()) showModalWhen(dialog, true)
        else updatePrompts.firstRun = false
      },
      () => (updatePrompts.firstRun = false),
    )
  })

  function answer(): void {
    setUpdateMode(mode).catch((error: unknown) =>
      console.error('GladOffice could not save the update setting', error),
    )
    dialog?.close()
  }
</script>

<dialog
  id="update-setting-prompt"
  class="shell-dialog gladoffice-dialog"
  aria-labelledby="update-setting-title"
  bind:this={dialog}
  onclose={() => (updatePrompts.firstRun = false)}
>
  <div class="gladoffice-dialog-header">
    <h2 id="update-setting-title" class="gladoffice-dialog-title">{t('updateSettingTitle')}</h2>
    <button
      data-close
      type="button"
      class="gladoffice-dialog-close"
      aria-label={t('close')}
      onclick={() => dialog?.close()}
    ></button>
  </div>
  <fieldset class="update-setting-modes" aria-labelledby="update-setting-title">
    {#each UPDATE_MODES as choice (choice)}
      <label>
        <input type="radio" name="update-setting-mode" value={choice} bind:group={mode} />
        {label(choice)}
      </label>
    {/each}
  </fieldset>
  <p class="update-setting-note">{t('updateSettingLater')}</p>
  <div class="gladoffice-dialog-actions">
    <button type="button" id="update-setting-ok" class="gladoffice-dialog-primary" onclick={answer}
      >{t('ok')}</button
    >
  </div>
</dialog>

<style>
  .update-setting-modes {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .update-setting-modes label {
    display: flex;
    gap: 8px;
    align-items: center;
    color: var(--text);
    cursor: pointer;
  }
  .update-setting-modes input {
    margin: 0;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .update-setting-note {
    margin: 16px 0 0;
    font-size: 12px;
    color: var(--text-muted);
  }
</style>
