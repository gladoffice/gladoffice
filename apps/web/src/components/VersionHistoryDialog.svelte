<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Version history (docs/spec/version-history.md, The dialog): the open document's versions,
  // newest first, with Preview, Compare with current where the editor compares, and Restore.
  // Loaded the first time it opens, with the store (one chunk, `version-history`).
  import { htmlLang } from '@gladoffice/i18n'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { formatBytes } from '../file-kind'
  import { messageForError } from '../lib/error-message'
  import { notify } from '../lib/notices.svelte'
  import { ui } from '../lib/ui.svelte'
  import { type Tab, findTab } from '../lib/workspace/state.svelte'
  import { type VersionEntry, versionStore } from '../versions/store'
  import {
    canCompare,
    canRestore,
    compareVersion,
    previewVersion,
    restoreVersion,
  } from '../versions/actions'

  let dialog = $state<HTMLDialogElement>()
  let entries = $state.raw<VersionEntry[]>()
  let selected = $state<string>()
  const tab = $derived(ui.versionHistory ? findTab(ui.versionHistory) : undefined)
  const chosen = $derived(entries?.find((entry) => entry.id === selected))
  const lang = $derived(htmlLang(currentLang()))
  const when = $derived(new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }))

  $effect(() => {
    const open = tab
    if (!open || !dialog) return
    if (!dialog.open) dialog.showModal()
    entries = undefined
    const fileId = open.file?.id
    ;(fileId ? versionStore().list(fileId) : Promise.resolve([]))
      .then((list) => {
        if (ui.versionHistory !== open.id) return
        entries = list
        selected = list[0]?.id
      })
      .catch((error: unknown) => failed(error))
  })
  $effect(() => {
    if (!tab && dialog?.open) dialog.close()
  })

  function close(): void {
    ui.versionHistory = undefined
  }
  function failed(error: unknown): void {
    close()
    notify(() => t('versionsLoadFailed', { error: messageForError(error) }), true)
  }
  /** each action closes the dialog first */
  function act(run: (tab: Tab, entry: VersionEntry) => Promise<unknown>): void {
    const open = tab
    const entry = chosen
    if (!open || !entry) return
    close()
    run(open, entry).catch(failed)
  }
</script>

<dialog
  id="version-history-dialog"
  class="shell-dialog gladoffice-dialog kind-dialog {tab?.kind ?? ''}"
  aria-labelledby="version-history-title"
  bind:this={dialog}
  onclose={close}
>
  <div class="gladoffice-dialog-header">
    <h2 id="version-history-title" class="gladoffice-dialog-title">{t('versionHistory')}</h2>
    <button
      data-close
      type="button"
      class="gladoffice-dialog-close"
      aria-label={t('close')}
      onclick={() => dialog?.close()}
    ></button>
  </div>
  {#if tab && entries?.length}
    <div class="version-list" role="radiogroup" aria-label={tab.title}>
      {#each entries as entry (entry.id)}
        <label class="version-row">
          <input type="radio" name="version" value={entry.id} bind:group={selected} />
          <span>{when.format(entry.savedAt)}</span>
          <span class="version-size">{formatBytes(entry.size, lang)}</span>
        </label>
      {/each}
    </div>
    <div class="gladoffice-dialog-actions">
      <button
        type="button"
        data-command="dialog.version-history.preview"
        onclick={() =>
          act((open, entry) => previewVersion(open, entry, when.format(entry.savedAt)))}
        >{t('versionPreview')}</button
      >
      {#if chosen && canCompare(tab, chosen)}
        <button
          type="button"
          data-command="dialog.version-history.compare"
          onclick={() => act(compareVersion)}>{t('versionCompare')}</button
        >
      {/if}
      <button
        type="button"
        class="gladoffice-dialog-primary"
        data-command="dialog.version-history.restore"
        disabled={!chosen || !canRestore(tab, chosen)}
        onclick={() => act(restoreVersion)}>{t('versionRestore')}</button
      >
    </div>
  {:else if entries}
    <p class="version-none">{t('versionsNone')}</p>
  {/if}
</dialog>

<style>
  .version-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: min(360px, 50dvh);
    overflow-y: auto;
  }
  .version-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: var(--radius-md);
    font-size: 13px;
    cursor: pointer;
  }
  .version-row:hover {
    background: var(--hover);
  }
  .version-row:has(input:checked) {
    background: var(--bg-selected);
  }
  .version-size {
    margin-inline-start: auto;
    color: var(--text-secondary);
  }
</style>
