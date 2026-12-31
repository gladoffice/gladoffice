<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Settings (docs/spec/shell.md, Settings): the app's own preferences, with the Install
     dialog's frame. Loaded the first time it opens; each change is stored and applies at once. -->
<script lang="ts">
  import { platform } from '@gladoffice/platform'
  import { keepFocus } from '@gladoffice/ui/keep-focus'
  import { showModalWhen } from '@gladoffice/ui/show-modal'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import { region } from '@gladoffice/platform/region'
  import {
    chooseDefaultPaper,
    chooseRegion,
    DEFAULT_PAPER_KEY,
    PAPER_SIZES,
    regionCodes,
  } from '@gladoffice/platform/region-settings'
  import { settingsClosed, ui } from '../lib/ui.svelte'
  import {
    MOTION_LEVELS,
    type MotionChoice,
    putHomeLayout,
    readMotion,
    setSetting,
    storedHomeLayout,
    writeMotion,
  } from '../settings/store'
  import { readUserName, writeUserName } from '@gladoffice/ui/user-name'
  import { middleClickInBrowser } from '../middle-click'
  import { readLocalPref } from '@gladoffice/platform/local-pref'
  import { MOTION_CHANGE } from '@gladoffice/platform/motion-level'
  import { ASK_NOTE_KEY } from '../git-folder/prefs'
  import { notify } from '../lib/notices.svelte'
  import { settingsText as s } from '../settings/strings.svelte'
  import OfflineSettings from './OfflineSettings.svelte'
  import QuickBarSettings from './QuickBarSettings.svelte'
  import SettingsBackup from './SettingsBackup.svelte'

  let dialog = $state<HTMLDialogElement>()
  /** read from storage on each click, so it lives here, not in the shell's state */
  let browserClicks = $state(middleClickInBrowser())
  let name = $state(readUserName())
  let regionChoice = $state(region())
  // '' is Region default, which stores nothing
  const storedPaper = () => readLocalPref(DEFAULT_PAPER_KEY) ?? ''
  let paperChoice = $state(storedPaper())
  // read again each time the dialog opens: an import or another tab may have changed them
  $effect(() => {
    if (!ui.settingsOpen) return
    regionChoice = region()
    paperChoice = storedPaper()
  })
  // region names from Intl in the interface language, so none is ours to translate
  const regions = $derived.by(() => {
    const lang = currentLang()
    const names = new Intl.DisplayNames([lang], { type: 'region' })
    return regionCodes()
      .map((code) => ({ value: code, label: names.of(code) ?? code }))
      .sort((a, b) => a.label.localeCompare(b.label, lang))
  })
  let motion = $state(readMotion())
  // the choices shown follow an import or another tab's change (shell.md, Icon hover motion):
  // an import of the settings marks the motion level again, Region included; another tab's
  // import that leaves Motion as it was reaches this page only as storage events
  $effect(() => {
    const refresh = () => {
      motion = readMotion()
      regionChoice = region()
      paperChoice = storedPaper()
    }
    addEventListener(MOTION_CHANGE, refresh)
    addEventListener('storage', refresh)
    return () => {
      removeEventListener(MOTION_CHANGE, refresh)
      removeEventListener('storage', refresh)
    }
  })
  /** Ask for a note when saving: shown once a folder keeps history (git-folder.md) */
  let hasGitFolders = $state(false)
  let askNote = $state(readLocalPref(ASK_NOTE_KEY) === 'on')

  $effect(() => {
    showModalWhen(dialog, ui.settingsOpen, { close: true })
  })
  $effect(() => {
    if (!ui.settingsOpen || !platform.gitFolder) return
    platform.gitFolder
      .folders()
      .then((folders) => (hasGitFolders = folders.length > 0))
      .catch(() => (hasGitFolders = false))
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
  onclose={settingsClosed}
  {@attach keepFocus}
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
    <!-- once a folder keeps history, in the desktop app (git-folder.md, Save with note) -->
    {#if hasGitFolders}
      <section class="settings-section" aria-labelledby="settings-history">
        <h3 id="settings-history">{t('versionHistory')}</h3>
        <label class="settings-choice"
          ><input
            type="checkbox"
            id="settings-ask-note"
            checked={askNote}
            onchange={(event) => {
              askNote = event.currentTarget.checked
              setSetting('askNoteOnSave', askNote)
            }}
          />{t('settingsAskNote')}</label
        >
      </section>
    {/if}
    <!-- the one name on comments and PDF annotations (shell.md, Settings › Comments) -->
    <section class="settings-section gladoffice-form" aria-labelledby="settings-comments">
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
    <!-- dates, numbers and the default paper (shell.md, Settings › Region) -->
    <section class="settings-section gladoffice-form" aria-labelledby="settings-region-title">
      <h3 id="settings-region-title">{s('settingsRegion')}</h3>
      <Select
        id="settings-region"
        class="settings-select"
        aria-labelledby="settings-region-title"
        value={regionChoice}
        options={regions}
        onchange={(event) => {
          regionChoice = event.currentTarget.value
          chooseRegion(regionChoice)
        }}
      />
      <div class="settings-field settings-paper">
        <span id="settings-paper-title">{s('settingsDefaultPaper')}</span>
        <Select
          id="settings-paper"
          class="settings-select"
          aria-labelledby="settings-paper-title"
          value={paperChoice}
          options={[
            { value: '', label: s('settingsDefaultPaperRegion') },
            ...PAPER_SIZES.map((paper) => ({ value: paper.key, label: paper.name })),
          ]}
          onchange={(event) => {
            paperChoice = event.currentTarget.value
            chooseDefaultPaper(paperChoice)
          }}
        />
      </div>
    </section>
    <!-- the shared Select of the player's levels (shell.md, Settings › Motion) -->
    <section class="settings-section gladoffice-form" aria-labelledby="settings-motion-title">
      <h3 id="settings-motion-title">{s('settingsMotion')}</h3>
      <Select
        id="settings-motion"
        class="settings-select"
        aria-labelledby="settings-motion-title"
        value={motion}
        options={MOTION_LEVELS.map((level) => ({
          value: level,
          label: s(`settingsMotion_${level}`),
        }))}
        onchange={(event) => {
          motion = event.currentTarget.value as MotionChoice
          writeMotion(motion)
        }}
      />
    </section>
    {#if platform.app === 'desktop'}
      <OfflineSettings />
      <QuickBarSettings />
    {/if}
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
  h3 {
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
  .settings-paper {
    margin-top: 10px;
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
  .settings-section :global(.settings-select) {
    min-width: 200px;
  }
  .settings-restore {
    margin-top: 8px;
    padding: 7px 12px;
    font-size: 13px;
  }
</style>
