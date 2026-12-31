<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import { saveFormatLabel } from '../save-format-label'
  import MenuSelect from '@gladoffice/ui/svelte/MenuSelect.svelte'
  import type { SaveFormat } from '@gladoffice/platform'
  import type { FontEmbedString } from '@gladoffice/fonts'
  import type FontEmbedListComponent from '@gladoffice/fonts/FontEmbedList.svelte'
  import type { ShellKey } from '../i18n/en'
  import { dialogs, type CloseAnswer } from '../lib/dialogs.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { showModalWhen } from '@gladoffice/ui/show-modal'

  let closeDialog = $state<HTMLDialogElement>()
  let saveDialog = $state<HTMLDialogElement>()
  let confirmDialog = $state<HTMLDialogElement>()
  let confirmPrimary = $state<HTMLButtonElement>()
  let confirmMessage = $state<HTMLParagraphElement>()
  let formatDialog = $state<HTMLDialogElement>()
  let bridgeDialog = $state<HTMLDialogElement>()

  // Escape closes without a value: it answers Cancel, never the previous answer
  $effect(() => void showModalWhen(closeDialog, dialogs.close, { cancel: 'cancel' }))
  // closed unanswered when the AI run waiting for it is stopped
  $effect(() => void showModalWhen(saveDialog, dialogs.saveReady, { close: true }))
  // an untitled question stands for the browser's confirm, and a message with one button for
  // its alert: OK takes Enter, also when it replaces a question the dialog still shows. A
  // script's focus is not keyboard focus (shell.md, Focus): after a dropped file a browser
  // would ring it; Tab shows the ring as usual
  $effect(() => {
    // closed unanswered when what it waits for has come (a sign-in in another window)
    showModalWhen(confirmDialog, dialogs.confirm, { cancel: 'cancel', close: true })
    if (dialogs.confirm && (!dialogs.confirm.title || dialogs.confirm.alone))
      confirmPrimary?.focus({ focusVisible: false } as FocusOptions)
    // Chrome and Firefox let the keyboard into a scroller by themselves; WebKitGTK does not,
    // so a message that overflows (Music's Conversion report) takes a tab stop of its own
    const message = confirmMessage
    if (!message || !dialogs.confirm) return
    if (message.scrollHeight > message.clientHeight) message.tabIndex = 0
    else message.removeAttribute('tabindex')
  })
  $effect(() => void showModalWhen(formatDialog, dialogs.saveFormat, { cancel: 'cancel' }))
  // Deny; closed unanswered when every client waiting for it left
  $effect(() => void showModalWhen(bridgeDialog, dialogs.bridge, { cancel: 'deny', close: true }))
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

  const chosenSigned = $derived(
    chosenFormat?.signed ? ('saveFormatNoticeSigned' as const) : undefined,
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
  aria-labelledby="close-title"
  aria-describedby="close-message"
  class="shell-dialog gladoffice-dialog {kindClass(dialogs.close?.kind)}"
  bind:this={closeDialog}
  onclose={() => dialogs.close?.answer((closeDialog!.returnValue || 'cancel') as CloseAnswer)}
>
  <form method="dialog">
    <div class="gladoffice-dialog-header">
      <h2 id="close-title" class="gladoffice-dialog-title">{t('closeTitle')}</h2>
      <button data-close value="cancel" class="gladoffice-dialog-close" aria-label={t('close')}
      ></button>
    </div>
    <p id="close-message">{dialogs.close ? t('closeMessage', { name: dialogs.close.name }) : ''}</p>
    <div class="gladoffice-dialog-actions">
      <button value="cancel">{t('cancel')}</button>
      {#if dialogs.close?.discard}<button value="discard">{t('discard')}</button>{/if}
      <button value="save" class="gladoffice-dialog-primary">{t('save')}</button>
    </div>
  </form>
</dialog>

<dialog
  id="save-dialog"
  aria-labelledby="save-ready-title"
  aria-describedby="save-ready-message"
  class="shell-dialog gladoffice-dialog {kindClass(dialogs.saveReady?.kind)}"
  bind:this={saveDialog}
  onclose={() => dialogs.saveReady?.cancel()}
>
  <form method="dialog">
    <div class="gladoffice-dialog-header">
      <h2 id="save-ready-title" class="gladoffice-dialog-title">{t('saveReadyTitle')}</h2>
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
  aria-labelledby={dialogs.confirm?.title ? 'confirm-title' : 'confirm-message'}
  aria-describedby="confirm-message"
  bind:this={confirmDialog}
  onclose={() => {
    if (confirmDialog!.returnValue === 'other') dialogs.confirm?.other?.pick()
    dialogs.confirm?.answer(confirmDialog!.returnValue === 'confirm')
  }}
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
            if (event.key !== 'Enter' || isComposing(event)) return
            event.preventDefault()
            confirmDialog?.close('confirm')
          }}
        /></label
      >
    {:else}
      <p id="confirm-message" class="confirm-message" bind:this={confirmMessage}>
        {dialogs.confirm?.message ?? ''}
      </p>
    {/if}
    <div class="gladoffice-dialog-actions">
      {#if !dialogs.confirm?.alone}<button value="cancel">{t('cancel')}</button>{/if}
      {#if dialogs.confirm?.other}<button value="other">{dialogs.confirm.other.label}</button>{/if}
      <button value="confirm" class="gladoffice-dialog-primary" bind:this={confirmPrimary}
        >{dialogs.confirm?.confirm ?? ''}</button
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
  class="shell-dialog gladoffice-dialog {kindClass(
    dialogs.saveFormat?.tile ?? dialogs.saveFormat?.kind,
  )}"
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
        {[chosenNotice, chosenMacros, chosenSigned]
          .filter((key) => key !== undefined)
          .map((key) => t(key))
          .join(' ')}
      </p>
      {#if fontsRequest && fontsRequest.status !== 'none'}
        {@const fonts = fontsRequest}
        <!-- there before its list has loaded, so the buttons below never move under the pointer -->
        <div class="save-format-fonts" data-command="dialog.save-format.fonts">
          {#if FontEmbedList}<FontEmbedList
              embedding={fonts.state && fonts.setting
                ? { ...fonts.state, setting: fonts.setting }
                : fonts.state}
              t={fontText}
              onChange={(setting: NonNullable<typeof fonts.setting>) => (fonts.setting = setting)}
            />{/if}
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
  /* a long message (Music's Conversion report) scrolls between the title and the buttons,
     which stay in a short window (the dialog's own height is .shell-dialog's); 42px is the
     frame's padding and border */
  #confirm-dialog form:has(.confirm-message) {
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - 32px - 42px);
  }
  /* an editor's message may hold lines (Music's interchange report) */
  .confirm-message {
    white-space: pre-line;
    min-height: 0;
    overflow-y: auto;
  }
  .save-format-fonts {
    margin-top: var(--space-4);
    /* one line, the switch */
    min-height: 1lh;
    font-size: var(--text-md);
  }
</style>
