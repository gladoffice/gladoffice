<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Settings (docs/spec/shell.md, Settings): the app's own preferences, with the Install
     dialog's frame. Loaded the first time it opens; each change is stored and applies at once. -->
<script lang="ts">
  import { platform } from '@gladoffice/platform'
  import { t } from '../i18n/runtime.svelte'
  import { ui } from '../lib/ui.svelte'
  import { putHomeLayout, setSetting, storedHomeLayout } from '../settings/store'
  import { middleClickInBrowser } from '../middle-click'
  import { notify } from '../lib/notices.svelte'
  import { settingsText as s } from '../settings/strings.svelte'

  let dialog = $state<HTMLDialogElement>()
  /** read from storage on each click, so it lives here, not in the shell's state */
  let browserClicks = $state(middleClickInBrowser())

  $effect(() => {
    if (ui.settingsOpen && dialog && !dialog.open) dialog.showModal()
    else if (!ui.settingsOpen && dialog?.open) dialog.close()
  })

  /** the layout of a first visit; Undo puts back the stored one it replaced */
  function restoreLayout(): void {
    const before = storedHomeLayout()
    putHomeLayout(null)
    notify(() => s('settingsLayoutRestored'), false, {
      label: () => s('settingsUndo'),
      run: () => putHomeLayout(before),
    })
  }
</script>

<dialog
  id="settings-dialog"
  class="shell-dialog gladoffice-dialog settings-dialog"
  aria-labelledby="settings-title"
  bind:this={dialog}
  onclose={() => (ui.settingsOpen = false)}
>
  <div class="gladoffice-dialog-header">
    <h2 class="gladoffice-dialog-title" id="settings-title">{t('settings')}</h2>
    <button
      data-close
      type="button"
      class="gladoffice-dialog-close"
      aria-label={t('close')}
      onclick={() => dialog?.close()}
    ></button>
  </div>
  <div class="shell-dialog-body">
    <!-- the desktop app always keeps middle clicks in the app (shell.md, Links to routes) -->
    {#if platform.app !== 'desktop'}
      <section class="settings-section" aria-labelledby="settings-links">
        <h3 id="settings-links">{s('settingsLinks')}</h3>
        <label class="settings-choice"
          ><input
            type="checkbox"
            id="settings-middle-click"
            checked={browserClicks}
            onchange={(event) => {
              browserClicks = event.currentTarget.checked
              setSetting('middleClickInBrowser', browserClicks)
            }}
          />{s('settingsMiddleClick')}</label
        >
      </section>
    {/if}
    <section class="settings-section" aria-labelledby="settings-home">
      <h3 id="settings-home">{s('settingsHome')}</h3>
      <label class="settings-choice"
        ><input
          type="checkbox"
          id="settings-home-heading"
          checked={ui.homeHeading}
          onchange={(event) => setSetting('homeHeading', event.currentTarget.checked)}
        />{s('settingsHomeHeading')}</label
      >
      <label class="settings-choice"
        ><input
          type="checkbox"
          id="settings-home-descriptions"
          checked={ui.homeDescriptions}
          onchange={(event) => setSetting('homeDescriptions', event.currentTarget.checked)}
        />{s('settingsHomeDescriptions')}</label
      >
      <button
        type="button"
        class="quiet-button settings-restore"
        id="settings-restore-layout"
        onclick={restoreLayout}>{s('settingsRestoreLayout')}</button
      >
    </section>
  </div>
</dialog>

<style>
  .settings-dialog {
    width: 480px;
  }
  .settings-section + .settings-section {
    margin-top: 18px;
    padding-top: 14px;
    border-top: 1px solid var(--border-subtle);
  }
  h3 {
    margin: 0 0 6px;
    font-size: 14px;
  }
  .settings-choice {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 32px;
    font-size: 13px;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .settings-choice input {
    margin: 0;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .settings-restore {
    margin-top: 8px;
    padding: 7px 12px;
    font-size: 13px;
  }
</style>
