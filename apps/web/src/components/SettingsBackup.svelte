<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Settings › Back up (docs/spec/shell.md): Export settings, with the documents stored in
     this browser, and Import settings, by category. -->
<script lang="ts">
  import { htmlLang } from '@gladoffice/i18n'
  import { platform } from '@gladoffice/platform'
  import { version } from '../brand'
  import { formatBytes } from '../file-kind'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { notify } from '../lib/notices.svelte'
  import { messageForError } from '../lib/error-message'
  import { settingsText as s } from '../settings/strings.svelte'
  import { CATEGORIES, type Category } from '../settings/transfer-keys'
  import {
    applySettings,
    backupZip,
    collectSettings,
    documentsSize,
    exportName,
    readBackup,
    restoreDocuments,
    type Documents,
    type SettingsFile,
  } from '../settings/transfer'
  import { applyOnScreen, appHost, showRestored } from '../settings/transfer-app'

  const host = appHost()
  /** documents are the browser's: the desktop app keeps them as files on disk */
  const browserDocuments = platform.app !== 'desktop'
  let withDocuments = $state(false)
  /** the documents' bytes, measured when the box is checked */
  let documentBytes = $state<number>()
  let picker = $state<HTMLInputElement>()
  let invalid = $state(false)
  let incoming = $state<{ settings: SettingsFile; documents: Documents }>()
  let chosen = $state<Category[]>([])
  let restoreDocs = $state(true)

  const size = (bytes: number) => formatBytes(bytes, htmlLang(currentLang()))
  const documentCount = (documents: Documents) => documents.files.length + documents.recovery.length

  $effect(() => {
    if (withDocuments && documentBytes === undefined)
      void documentsSize(host).then((bytes) => (documentBytes = bytes))
  })

  async function exportSettings(): Promise<void> {
    const now = new Date()
    const settings = await collectSettings(host, { version, now })
    const zip = browserDocuments && withDocuments
    const { bytes, leftOut } = zip
      ? await backupZip(settings, host)
      : { bytes: new TextEncoder().encode(JSON.stringify(settings, null, 2)), leftOut: 0 }
    await platform.files.export({
      id: 'gladoffice-settings-export',
      name: exportName(now, zip),
      mimeType: zip ? 'application/zip' : 'application/json',
      lastModified: now.getTime(),
      bytes,
    })
    if (leftOut)
      notify(() => s('settingsExportLeftOut', { n: leftOut }), false, undefined, { stay: true })
  }

  async function choose(file: File | undefined): Promise<void> {
    if (!file) return
    const read = readBackup(new Uint8Array(await file.arrayBuffer()))
    invalid = !read
    incoming = read
    chosen = read ? CATEGORIES.filter((category) => read.settings.categories[category]) : []
    restoreDocs = true
  }

  /** an export or import the browser's storage refused, said as the shell says it */
  const refused = (error: unknown) =>
    notify(() => t('storageUnavailable', { error: messageForError(error) }), true)

  async function importSettings(): Promise<void> {
    if (!incoming) return
    const { settings, documents } = incoming
    await applySettings(host, settings, chosen)
    await applyOnScreen(chosen)
    const restored = restoreDocs && documentCount(documents) > 0
    if (restored) {
      await restoreDocuments(host, documents)
      await showRestored()
    }
    incoming = undefined
    notify(() => s(restored ? 'settingsImportedDocuments' : 'settingsImported'))
  }
</script>

<section class="settings-section" aria-labelledby="settings-backup">
  <h3 id="settings-backup">{s('settingsBackup')}</h3>
  {#if browserDocuments}
    <!-- eslint-disable svelte/no-useless-mustaches -- {' '} keeps the space before the size, which Svelte trims at the start of an {#if} block -->
    <label class="settings-choice"
      ><input type="checkbox" id="settings-export-documents" bind:checked={withDocuments} /><span
        >{s('settingsExportDocuments')}{#if withDocuments && documentBytes !== undefined}{' '}<span
            class="settings-size"
            id="settings-export-size">{s('settingsExportSize', { size: size(documentBytes) })}</span
          >{/if}</span
      ></label
    >
    <!-- eslint-enable svelte/no-useless-mustaches -->
  {/if}
  <div class="settings-buttons">
    <button
      type="button"
      class="quiet-button"
      id="settings-export"
      onclick={() => void exportSettings().catch(refused)}>{s('settingsExport')}</button
    >
    <button type="button" class="quiet-button" id="settings-import" onclick={() => picker?.click()}
      >{s('settingsImport')}</button
    >
    <input
      type="file"
      accept=".json,.zip,application/json,application/zip"
      hidden
      bind:this={picker}
      onchange={(event) => {
        void choose(event.currentTarget.files?.[0])
        event.currentTarget.value = ''
      }}
    />
  </div>
  <p class="settings-note" id="settings-export-keys">{s('settingsExportKeys')}</p>
  {#if invalid}
    <p class="settings-error" id="settings-import-invalid" role="alert">
      {s('settingsImportInvalid')}
    </p>
  {/if}
  {#if incoming}
    {@const documents = documentCount(incoming.documents)}
    <div
      class="settings-panel"
      id="settings-import-panel"
      role="group"
      aria-labelledby="settings-import-warning"
    >
      {#each CATEGORIES.filter((category) => incoming?.settings.categories[category]) as category (category)}
        <label class="settings-choice"
          ><input type="checkbox" value={category} bind:group={chosen} />{s(
            `settingsCategory_${category}`,
          )}</label
        >
      {/each}
      {#if documents}
        <label class="settings-choice"
          ><input type="checkbox" id="settings-import-documents" bind:checked={restoreDocs} />{s(
            'settingsImportDocuments',
            { n: documents },
          )}</label
        >
      {/if}
      <p class="settings-warning" id="settings-import-warning">{s('settingsImportWarning')}</p>
      <div class="settings-buttons">
        <button type="button" class="quiet-button" onclick={() => (incoming = undefined)}
          >{t('cancel')}</button
        >
        <button
          type="button"
          class="primary-button"
          id="settings-import-apply"
          disabled={!chosen.length && !(documents && restoreDocs)}
          onclick={() => void importSettings().catch(refused)}>{s('settingsImportApply')}</button
        >
      </div>
    </div>
  {/if}
</section>

<style>
  .settings-section {
    margin-top: 18px;
    padding-top: 14px;
    border-top: 1px solid var(--border-subtle);
  }
  h3 {
    margin: 0 0 6px;
    font-size: 14px;
    font-weight: 600;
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
  .settings-size {
    color: var(--text-muted);
    font-size: 12px;
  }
  .settings-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 8px;
  }
  .settings-buttons :is(.quiet-button, .primary-button) {
    padding: 7px 12px;
    font-size: 13px;
  }
  :global(.shell-dialog) p.settings-note {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--text-muted);
  }
  :global(.shell-dialog) p.settings-error {
    margin: 8px 0 0;
    color: var(--danger);
    font-size: 13px;
  }
  :global(.shell-dialog) p.settings-warning {
    margin: 8px 0 0;
    color: var(--text);
    font-size: 13px;
    font-weight: 600;
  }
  .settings-panel {
    margin-top: 12px;
    padding: 12px 14px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface-subtle);
  }
</style>
