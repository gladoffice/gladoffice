<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Settings (docs/spec/shell.md, Settings): the app's own preferences, with the Install
     dialog's frame. Loaded the first time it opens; each change is stored and applies at once. -->
<script lang="ts">
  import { platform } from '@gladoffice/platform'
  import { t } from '../i18n/runtime.svelte'
  import { ui } from '../lib/ui.svelte'
  import {
    MOTION_LEVELS,
    putHomeLayout,
    readMotion,
    setSetting,
    storedHomeLayout,
    writeMotion,
  } from '../settings/store'
  import { readUserName, writeUserName } from '@gladoffice/ui/user-name'
  import { middleClickInBrowser } from '../middle-click'
  import { notify } from '../lib/notices.svelte'
  import { settingsText as s } from '../settings/strings.svelte'
  import SettingsBackup from './SettingsBackup.svelte'

  let dialog = $state<HTMLDialogElement>()
  /** read from storage on each click, so it lives here, not in the shell's state */
  let browserClicks = $state(middleClickInBrowser())
  let name = $state(readUserName())
  let motion = $state(readMotion())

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
    <fieldset class="settings-section" id="settings-motion">
      <legend>{s('settingsMotion')}</legend>
      {#each MOTION_LEVELS as level (level)}
        <label class="settings-choice"
          ><input
            type="radio"
            name="settings-motion"
            value={level}
            checked={motion === level}
            onchange={() => {
              motion = level
              writeMotion(level)
            }}
          />{s(`settingsMotion_${level}`)}</label
        >
      {/each}
    </fieldset>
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
    <!-- the one name on comments and PDF annotations (shell.md, Settings › Comments) -->
    <section class="settings-section" aria-labelledby="settings-comments">
      <h3 id="settings-comments">{s('settingsComments')}</h3>
      <label class="settings-field"
        >{s('settingsCommentName')}<input
          type="text"
          id="settings-name"
          autocomplete="name"
          bind:value={name}
          oninput={() => writeUserName(name)}
        /></label
      >
    </section>
    <SettingsBackup />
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
  fieldset.settings-section {
    margin: 0;
    padding: 0;
    border: 0;
  }
  :is(h3, legend) {
    margin: 0 0 6px;
    padding: 0;
    font-size: 14px;
    font-weight: 600;
  }
  .settings-field {
    display: grid;
    gap: 4px;
    max-width: 320px;
    font-size: 13px;
    color: var(--text-secondary);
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
