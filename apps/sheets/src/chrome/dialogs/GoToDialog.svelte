<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Excel's Go To (⌘G / Ctrl+G, F5): a reference plus the workbook's defined names.
     Go, Enter or a double-click on a name jumps; a failure shows inline. -->
<script lang="ts">
  import { getChrome } from '../context'
  import { isComposing } from '@gladoffice/ui/composing'
  import Dialog from './Dialog.svelte'

  const chrome = getChrome()
  const t = $derived(chrome.t)
  const names = chrome.actions.listDefinedNames()
  let reference = $state('')
  let error: string | null = $state(null)

  function go(ref: string): void {
    error = chrome.actions.goToReference(ref)
    if (error === null) chrome.closeDialog()
  }
</script>

<Dialog label={t('dlgGoToTitle')} onClose={chrome.closeDialog} title={t('dlgGoToTitle')}>
  <section class="dialog-body">
    <div class="dialog-grid">
      <label class="dialog-span">
        {t('dlgGoToRef')}
        <input
          data-autofocus
          bind:value={reference}
          placeholder={t('dlgGoToRefPlaceholder')}
          onkeydown={(event) => {
            if (event.key === 'Enter' && !isComposing(event) && reference.trim() !== '')
              go(reference)
          }}
        />
      </label>
    </div>
    {#if names.length > 0}
      <ul class="goto-name-list">
        {#each names as entry (entry.name)}
          <li>
            <button
              type="button"
              data-tip={t('dlgGoToNameHint', { ref: entry.ref })}
              onclick={() => (reference = entry.name)}
              ondblclick={() => go(entry.name)}
            >
              <strong>{entry.name}</strong>
              <span>{entry.ref}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    <p class="dialog-note">{t('dlgGoToNote')}</p>
    {#if error}<p class="dialog-note dialog-error" role="alert">{error}</p>{/if}
  </section>
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgCancel')}</button>
    <button
      class="gladoffice-dialog-primary"
      disabled={reference.trim() === ''}
      onclick={() => go(reference)}>{t('dlgGoToGo')}</button
    >
  </div>
</Dialog>
