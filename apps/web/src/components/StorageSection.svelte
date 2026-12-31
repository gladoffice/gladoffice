<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import type { Snippet } from 'svelte'

  /**
   * Where the Storage section's numbers come from and what its buttons clear: the
   * browser's caches in the Install dialog, the app's own folders in the desktop app's
   * Updates and storage (docs/spec/shell.md, Install › Storage; docs/spec/desktop.md,
   * Updates and storage).
   */
  export interface StorageStore {
    /**
     * Bytes in use (undefined where unknown), bytes the first button frees and, where they
     * can be measured, the parts of the downloads, each with its label.
     */
    measure(): Promise<{
      used?: number
      downloads: number
      parts?: { label: string; bytes: number }[]
    }>
    /** Clears the downloads; the message to show. */
    clearDownloads(): Promise<string>
    /** Clears everything and reloads. */
    clearAll(): Promise<void>
    /** The first button's label, with the size when there is one. */
    downloadsLabel(size?: string): string
    /** a line under each button that says what it clears and what stays */
    downloadsNote?: string
    clearAllNote?: string
  }
</script>

<script lang="ts">
  import { htmlLang } from '@gladoffice/i18n'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import { roundedMegabytes } from '../install-offer'
  import { hasUnsavedWork } from '../lib/workspace.svelte'

  let {
    store,
    open = true,
    children,
  }: { store: StorageStore; open?: boolean; children?: Snippet } = $props()

  let used = $state<number>()
  let downloads = $state(0)
  let parts = $state<{ label: string; bytes: number }[]>([])
  let cleared = $state<string>()
  let confirmClearAll = $state(false)

  const megabytes = (bytes: number) =>
    new Intl.NumberFormat(htmlLang(currentLang()), {
      style: 'unit',
      unit: 'megabyte',
      unitDisplay: 'short',
      maximumFractionDigits: 0,
    }).format(roundedMegabytes(bytes))

  async function measure(): Promise<void> {
    const measured = await store
      .measure()
      .catch(() => ({ used: undefined, downloads: 0, parts: undefined }))
    used = measured.used
    downloads = measured.downloads
    // a part of 0 is left out
    parts = (measured.parts ?? []).filter((part) => part.bytes > 0)
  }
  // measured each time the dialog opens
  $effect(() => {
    if (open) void measure()
  })

  async function clearDownloads(): Promise<void> {
    cleared = await store.clearDownloads()
    await measure()
  }

  /** what Clear all data could not clear (the desktop app names the file) */
  let clearAllError = $state('')

  /** another window shows a document with unsaved work (its recovery copy would go too) */
  let unsavedThere = $state(false)
  /** why the other windows could not be asked: Clear all data stays refused */
  let checkFailed = $state('')
  const unsaved = () => hasUnsavedWork() || unsavedThere
  const blocked = () => unsaved() || !!checkFailed
  async function checkOtherWindows(): Promise<boolean> {
    try {
      const locks = await import('../lib/workspace/file-lock')
      unsavedThere = await locks.unsavedInOtherWindows()
      checkFailed = ''
    } catch (error) {
      checkFailed = t('storageUnavailable', {
        error: error instanceof Error ? error.message : String(error),
      })
    }
    return unsavedThere || !!checkFailed
  }

  async function toggleClearAll(): Promise<void> {
    confirmClearAll = !confirmClearAll
    if (confirmClearAll) await checkOtherWindows()
  }

  async function clearEverything(): Promise<void> {
    if (hasUnsavedWork() || (await checkOtherWindows())) return
    clearAllError = ''
    try {
      await store.clearAll()
    } catch (error) {
      clearAllError = t('installClearAllFailed', {
        reason: error instanceof Error ? error.message : String(error),
      })
    }
  }
</script>

<section class="install-storage" id="install-storage" aria-labelledby="install-storage-title">
  <h3 id="install-storage-title">
    {t('installStorage')}{#if used !== undefined}<span class="install-storage-used"
        >{t('installStorageUsed', { size: megabytes(used) })}</span
      >{/if}
  </h3>
  {#if parts.length}
    <ul class="install-storage-parts" id="install-storage-parts">
      {#each parts as part (part.label)}
        <li>{t('installStoragePart', { name: part.label, size: megabytes(part.bytes) })}</li>
      {/each}
    </ul>
  {/if}
  <div class="install-storage-actions">
    <div>
      <button
        class="quiet-button"
        id="install-clear-offline"
        aria-describedby={store.downloadsNote ? 'install-clear-offline-note' : undefined}
        onclick={() => void clearDownloads()}
        >{store.downloadsLabel(downloads > 0 ? megabytes(downloads) : undefined)}</button
      >
      {#if store.downloadsNote}
        <p class="install-storage-note" id="install-clear-offline-note">{store.downloadsNote}</p>
      {/if}
    </div>
    <div>
      <button
        class="quiet-button danger-button"
        id="install-clear-all"
        aria-expanded={confirmClearAll}
        aria-controls="install-clear-all-confirm"
        aria-describedby={store.clearAllNote ? 'install-clear-all-note' : undefined}
        onclick={() => void toggleClearAll()}>{t('installClearAll')}</button
      >
      {#if store.clearAllNote}
        <p class="install-storage-note" id="install-clear-all-note">{store.clearAllNote}</p>
      {/if}
    </div>
  </div>
  {#if clearAllError}
    <p class="install-danger-text" id="install-clear-all-error" role="alert">{clearAllError}</p>
  {/if}
  {#if cleared}
    <p class="install-cleared" id="install-cleared" aria-live="polite">{cleared}</p>
  {/if}
  {#if confirmClearAll}
    <div class="install-panel" id="install-clear-all-confirm" role="alert">
      <p><strong>{t('installClearAllTitle')}</strong></p>
      <ul>
        <li>{t('installClearAllSettings')}</li>
        <li>{t('installClearAllRecent')}</li>
        <li>{t('installClearAllKeys')}</li>
        <li class="install-danger-text">{t('installClearAllRecovery')}</li>
        <li>{t('installClearAllOffline')}</li>
      </ul>
      <p>{t('installClearAllKept')}</p>
      {#if unsaved()}
        <p class="install-danger-text" id="install-clear-all-unsaved">
          {t('installClearAllUnsaved')}
        </p>
      {:else if checkFailed}
        <p class="install-danger-text" id="install-clear-all-check-failed">{checkFailed}</p>
      {/if}
      <div class="install-panel-buttons">
        <button class="quiet-button" onclick={() => (confirmClearAll = false)}>{t('cancel')}</button
        >
        {#if !blocked()}
          <button
            class="quiet-button danger-button"
            id="install-clear-all-confirm-button"
            onclick={() => void clearEverything()}>{t('installClearAllConfirm')}</button
          >
        {/if}
      </div>
    </div>
  {/if}
  {@render children?.()}
</section>

<style>
  .install-storage {
    margin-top: 20px;
    padding-top: 14px;
    border-top: 1px solid var(--border-subtle);
  }
  .install-storage h3 {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    align-items: baseline;
    margin: 0;
    font-size: 14px;
  }
  .install-storage-used {
    color: var(--text-muted);
    font-size: 12px;
    font-weight: 400;
  }
  .install-storage-actions {
    display: grid;
    gap: 10px;
    margin-top: 10px;
  }
  .install-storage-actions .quiet-button {
    padding: 7px 12px;
    font-size: 13px;
  }
  :global(.shell-dialog) p.install-storage-note {
    margin: 4px 0 0;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 1.45;
  }
  .install-storage ul {
    margin: 8px 0;
    padding-inline-start: 20px;
    font-size: 13px;
    line-height: 1.6;
    color: var(--text-secondary);
  }
  .install-storage .install-panel p {
    margin: 0;
  }
  .install-storage .install-panel p + ul,
  .install-storage .install-panel ul + p {
    margin-top: 8px;
  }
  .install-storage :global(details p) {
    margin: 8px 0 0;
  }
  .install-storage :global(details ul) {
    margin: 8px 0;
    padding-inline-start: 20px;
    font-size: 13px;
    line-height: 1.6;
    color: var(--text-secondary);
  }
  .install-panel {
    margin-top: 14px;
    padding: 12px 14px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface-subtle);
  }
  .install-panel-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }
  .install-panel-buttons .quiet-button {
    padding: 7px 12px;
    font-size: 13px;
  }
  .install-storage .danger-button {
    border-color: var(--danger);
    background: transparent;
    color: var(--danger);
  }
  .install-danger-text,
  :global(.shell-dialog) p.install-danger-text {
    color: var(--danger);
    font-weight: 600;
  }
  :global(.shell-dialog) p.install-cleared {
    margin: 8px 0 0;
    color: var(--success);
  }
</style>
