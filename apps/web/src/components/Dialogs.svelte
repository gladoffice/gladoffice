<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../i18n/runtime.svelte'
  import { saveFormatLabel } from '../save-format-label'
  import MenuSelect from '@gladoffice/ui/svelte/MenuSelect.svelte'
  import type { SaveFormat } from '@gladoffice/platform'
  import type { FontEmbedString } from '@gladoffice/fonts'
  import type FontEmbedListComponent from '@gladoffice/fonts/FontEmbedList.svelte'
  import type { ShellKey } from '../i18n/en'
  import { dialogs, type CloseAnswer } from '../lib/dialogs.svelte'

  let closeDialog = $state<HTMLDialogElement>()
  let saveDialog = $state<HTMLDialogElement>()
  let confirmDialog = $state<HTMLDialogElement>()
  let formatDialog = $state<HTMLDialogElement>()
  let bridgeDialog = $state<HTMLDialogElement>()
  let libraryUseDialog = $state<HTMLDialogElement>()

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
    if (!dialogs.libraryUse || !libraryUseDialog || libraryUseDialog.open) return
    // Escape closes without a value: Cancel
    libraryUseDialog.returnValue = 'cancel'
    libraryUseDialog.showModal()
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
  const formatLabel = (format: SaveFormat) =>
    saveFormatLabel(dialogs.saveFormat?.kind, format.id, format.extensions[0] ?? format.id)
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
  // a type that also drops the macros says so after its own caution (conversions.md, 11)
  const chosenMacros = $derived(
    !!chosenFormat?.macros && chosenFormat.notice !== 'macros' ? notices.macros : undefined,
  )

  // the Embed fonts row (docs/spec/font-embedding.md, 2): the list and the editor's fonts
  // load when a format that embeds fonts is first chosen, never with the shell
  let FontEmbedList = $state.raw<typeof FontEmbedListComponent>()
  let listLoad: Promise<unknown> | undefined
  const fontsRequest = $derived(chosenFormat?.fonts ? dialogs.saveFormat?.fonts : undefined)
  $effect(() => {
    const fonts = fontsRequest
    if (!fonts || fonts.status) return
    listLoad ??= import('@gladoffice/fonts/FontEmbedList.svelte').then(
      (module) => (FontEmbedList = module.default),
      () => (listLoad = undefined),
    )
    fonts.status = 'reading'
    void fonts
      .read()
      .catch(() => undefined)
      .then((state) => {
        if (dialogs.saveFormat?.fonts !== fonts) return
        // an editor without a list: the row stays hidden and the stored setting holds
        fonts.state = state
        fonts.status = state ? 'ready' : 'none'
      })
  })
  const fontKeys: Record<FontEmbedString, ShellKey> = {
    'Embed fonts': 'fontEmbedToggle',
    'Fonts to embed': 'fontEmbedList',
    'Reading the fonts…': 'fontEmbedReading',
    'This document uses no fonts that can be listed.': 'fontEmbedNone',
    'GladOffice font': 'fontEmbedHosted',
    'Embedded in this file': 'fontEmbedStored',
    'On this device': 'fontEmbedDevice',
    "Allow access to this device's fonts": 'fontEmbedAllowAccess',
    "This browser can't read installed fonts; use Chrome, Edge or the desktop app":
      'fontEmbedNoBrowserAccess',
    'Drawn with a compatible font; not embedded': 'fontEmbedMetricOnly',
    'Not installed on this device': 'fontEmbedMissing',
    '* Probably not an open font. You are responsible for having the right to embed it.':
      'fontEmbedFootnote',
    'Some fonts allow embedding only for viewing, or not at all; Word and PowerPoint may then open the file read-only or not use the font.':
      'fontEmbedFootnoteDetails',
    'How much of each font': 'fontEmbedScope',
    'Whole font': 'fontEmbedScopeFont',
    'Used slices': 'fontEmbedScopeSlices',
    'Used characters': 'fontEmbedScopeCharacters',
  }
  const fontText = (source: string) => t(fontKeys[source as FontEmbedString] ?? 'fontEmbedToggle')
  // a dialog that serves one editor fills its primary button with that kind's colour
  // (shell.md, UI consistency); the kind's class sets --file-color (home.css)
  const kindClass = (kind: string | undefined) => (kind ? `kind-dialog ${kind}` : '')
</script>

<dialog
  id="close-dialog"
  class="shell-dialog gladoffice-dialog {kindClass(dialogs.close?.kind)}"
  bind:this={closeDialog}
  onclose={() => dialogs.close?.answer((closeDialog!.returnValue || 'cancel') as CloseAnswer)}
>
  <form method="dialog">
    <div class="gladoffice-dialog-header">
      <h2 class="gladoffice-dialog-title">{t('closeTitle')}</h2>
      <button data-close value="cancel" class="gladoffice-dialog-close" aria-label={t('close')}
      ></button>
    </div>
    <p id="close-message">{dialogs.close ? t('closeMessage', { name: dialogs.close.name }) : ''}</p>
    <div class="gladoffice-dialog-actions">
      <button value="cancel">{t('cancel')}</button>
      <button value="discard">{t('discard')}</button>
      <button value="save" class="gladoffice-dialog-primary">{t('save')}</button>
    </div>
  </form>
</dialog>

<dialog
  id="save-dialog"
  class="shell-dialog gladoffice-dialog {kindClass(dialogs.saveReady?.kind)}"
  bind:this={saveDialog}
  onclose={() => dialogs.saveReady?.cancel()}
>
  <form method="dialog">
    <div class="gladoffice-dialog-header">
      <h2 class="gladoffice-dialog-title">{t('saveReadyTitle')}</h2>
      <button data-close value="cancel" class="gladoffice-dialog-close" aria-label={t('close')}
      ></button>
    </div>
    <p id="save-ready-message">
      {dialogs.saveReady ? t('saveReadyPrompt', { name: dialogs.saveReady.name }) : ''}
    </p>
    <div class="gladoffice-dialog-actions">
      <button value="cancel">{t('cancel')}</button>
      <!-- svelte-ignore a11y_autofocus -->
      <button
        type="button"
        id="continue-save"
        class="gladoffice-dialog-primary"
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
  class="shell-dialog gladoffice-dialog"
  aria-labelledby="confirm-title"
  aria-describedby="confirm-message"
  bind:this={confirmDialog}
  onclose={() => dialogs.confirm?.answer(confirmDialog!.returnValue === 'confirm')}
>
  <form method="dialog">
    <div class="gladoffice-dialog-header">
      <h2 id="confirm-title" class="gladoffice-dialog-title">{dialogs.confirm?.title ?? ''}</h2>
      <button data-close value="cancel" class="gladoffice-dialog-close" aria-label={t('close')}
      ></button>
    </div>
    {#if dialogs.confirm?.field}
      <!-- askText: one short text (a version's note; docs/spec/git-folder.md) -->
      <label class="confirm-field" id="confirm-message"
        >{dialogs.confirm.field.label}<input
          type="text"
          maxlength="200"
          bind:value={
            // the dialog may close (and its field go) before the input is torn down
            () => dialogs.confirm?.field?.value ?? '',
            (value) => {
              if (dialogs.confirm?.field) dialogs.confirm.field.value = value
            }
          }
          onkeydown={(event) => {
            // Enter is the dialog's primary action, never the header's close (git-folder.md)
            if (event.key !== 'Enter' || event.isComposing) return
            event.preventDefault()
            confirmDialog?.close('confirm')
          }}
        /></label
      >
    {:else}
      <p id="confirm-message">{dialogs.confirm?.message ?? ''}</p>
    {/if}
    <div class="gladoffice-dialog-actions">
      <button value="cancel">{t('cancel')}</button>
      <button value="confirm" class="gladoffice-dialog-primary"
        >{dialogs.confirm?.confirm ?? ''}</button
      >
    </div>
  </form>
</dialog>

<!-- a library item for a document with content (docs/spec/libraries.md, 3) -->
<dialog
  id="library-use-dialog"
  class="shell-dialog gladoffice-dialog"
  aria-labelledby="library-use-title"
  aria-describedby="library-use-message"
  bind:this={libraryUseDialog}
  onclose={() =>
    dialogs.libraryUse?.answer(
      (['overwrite', 'new'] as const).find((value) => value === libraryUseDialog!.returnValue) ??
        'cancel',
    )}
>
  <form method="dialog">
    <div class="gladoffice-dialog-header">
      <h2 id="library-use-title" class="gladoffice-dialog-title">
        {dialogs.libraryUse ? t('libraryUseTitle', { name: dialogs.libraryUse.name }) : ''}
      </h2>
      <button data-close value="cancel" class="gladoffice-dialog-close" aria-label={t('close')}
      ></button>
    </div>
    <p id="library-use-message">
      {dialogs.libraryUse ? t('libraryUseMessage', { document: dialogs.libraryUse.document }) : ''}
    </p>
    <div class="gladoffice-dialog-actions">
      <button value="cancel" data-command="dialog.library-use.cancel">{t('cancel')}</button>
      <button
        value="overwrite"
        class="library-use-overwrite"
        data-command="dialog.library-use.overwrite">{t('libraryUseOverwrite')}</button
      >
      <!-- svelte-ignore a11y_autofocus -->
      <button
        value="new"
        class="gladoffice-dialog-primary"
        data-command="dialog.library-use.new"
        autofocus>{t('libraryUseNew')}</button
      >
    </div>
  </form>
</dialog>

<dialog
  id="bridge-dialog"
  class="shell-dialog gladoffice-dialog"
  aria-labelledby="bridge-title"
  aria-describedby="bridge-message bridge-detail"
  bind:this={bridgeDialog}
  onclose={() => dialogs.bridge?.answer(bridgeDialog!.returnValue === 'allow')}
>
  <form method="dialog">
    <div class="gladoffice-dialog-header">
      <h2 id="bridge-title" class="gladoffice-dialog-title">{t('bridgeAskTitle')}</h2>
      <button data-close value="deny" class="gladoffice-dialog-close" aria-label={t('close')}
      ></button>
    </div>
    <p id="bridge-message">
      {dialogs.bridge ? t('bridgeAskMessage', { name: dialogs.bridge.name }) : ''}
    </p>
    <p id="bridge-detail">{t('bridgeAskDetail')}</p>
    <div class="gladoffice-dialog-actions">
      <button value="deny">{t('bridgeDeny')}</button>
      <button value="allow" class="gladoffice-dialog-primary">{t('bridgeAllow')}</button>
    </div>
  </form>
</dialog>

<dialog
  id="save-format-dialog"
  class="shell-dialog gladoffice-dialog {kindClass(dialogs.saveFormat?.kind)}"
  aria-labelledby="save-format-title"
  bind:this={formatDialog}
  onclose={() =>
    dialogs.saveFormat?.answer(formatDialog!.returnValue === 'save' ? chosenFormat : undefined)}
>
  <form method="dialog" class="gladoffice-form">
    <div class="gladoffice-dialog-header">
      <h2 id="save-format-title" class="gladoffice-dialog-title">{t('saveFormatTitle')}</h2>
      <button data-close value="cancel" class="gladoffice-dialog-close" aria-label={t('close')}
      ></button>
    </div>
    {#if dialogs.saveFormat}
      {@const request = dialogs.saveFormat}
      <div
        class="save-format-field"
        data-command="dialog.save-format.type"
        data-value={request.selected}
      >
        <span aria-hidden="true">{t('saveFormatLabel')}</span>
        <!-- a long list: the shared menu, which no webview cuts off (shell.md, UI consistency) -->
        <MenuSelect
          label={t('saveFormatLabel')}
          value={request.selected}
          options={() =>
            request.formats.map((format) => ({ value: format.id, label: formatLabel(format) }))}
          onPick={(id) => (request.selected = id)}
          >{chosenFormat ? formatLabel(chosenFormat) : ''}</MenuSelect
        >
      </div>
      <p class="save-format-notice" role="status">
        {[chosenNotice, chosenMacros]
          .filter((key) => key !== undefined)
          .map((key) => t(key))
          .join(' ')}
      </p>
      {#if fontsRequest && fontsRequest.status !== 'none' && FontEmbedList}
        {@const fonts = fontsRequest}
        <div class="save-format-fonts" data-command="dialog.save-format.fonts">
          <FontEmbedList
            embedding={fonts.state && fonts.setting
              ? { ...fonts.state, setting: fonts.setting }
              : fonts.state}
            t={fontText}
            onChange={(setting: NonNullable<typeof fonts.setting>) => (fonts.setting = setting)}
          />
        </div>
      {/if}
    {/if}
    <div class="gladoffice-dialog-actions">
      <button value="cancel" data-command="dialog.save-format.cancel">{t('cancel')}</button>
      <button value="save" class="gladoffice-dialog-primary" data-command="dialog.save-format"
        >{t('save')}</button
      >
    </div>
  </form>
</dialog>

<style>
  .confirm-field {
    display: grid;
    gap: 4px;
    margin: var(--space-4) 0;
    font-size: 13px;
    color: var(--text-secondary);
  }
  .save-format-fonts {
    margin-top: var(--space-4);
  }
  /* Overwrite current discards the document: the danger colour (libraries.md, 3) */
  .library-use-overwrite {
    border-color: var(--danger-border);
    color: var(--danger);
  }
</style>
