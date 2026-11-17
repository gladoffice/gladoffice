<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ScanText, X } from 'lucide';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import { t, watch } from '@/web-svelte/reactive';
  import { documentStore } from '@/app/stores/documentStore';
  import { uiStore } from '@/app/stores/uiStore';
  import { looksScanned } from '@/engine/pdfium/page-content';

  // A scanned PDF (no text layer) offers OCR until it is closed for this document.
  const docState = watch(documentStore);
  let closedFor = $state(-1);
  const scanned = $derived.by(() => {
    const { doc, loading, revision } = docState.current;
    void revision;
    if (!doc || doc.isDisposed || loading) return false;
    try {
      return looksScanned(doc);
    } catch {
      return false;
    }
  });
  const shown = $derived(scanned && closedFor !== docState.current.sourceGeneration);
</script>

{#if shown}
  <div role="status" data-testid="scanned-bar" class="scanned-bar">
    <Icon icon={ScanText} size={16} class="scanned-icon" />
    <span class="message">{t('ocrBar.text')}</span>
    <button
      type="button"
      data-testid="scanned-bar-ocr"
      data-command="scanned-bar.ocr"
      class="scanned-bar-ocr"
      onclick={() => uiStore.getState().openDialog('ocr')}>{t('ocrBar.action')}</button
    >
    <button
      type="button"
      aria-label={t('common.close')}
      data-testid="scanned-bar-close"
      data-command="scanned-bar.close"
      class="scanned-bar-close"
      onclick={() => (closedFor = docState.current.sourceGeneration)}
      ><Icon icon={X} size={14} /></button
    >
  </div>
{/if}

<style>
  .scanned-bar {
    display: flex;
    flex-shrink: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--accent-soft);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 12px;
    color: var(--text);
  }

  /* a narrow bar (phone, Pages panel open) wraps Recognize text below the message */
  .message {
    min-width: 0;
    flex: 1 1 12rem;
  }

  .scanned-bar :global(.scanned-icon) {
    flex-shrink: 0;
    color: var(--accent-dark);
  }

  .scanned-bar-ocr {
    flex-shrink: 0;
    cursor: pointer;
    border-radius: var(--radius-md);
    border-style: solid;
    border-width: 1px;
    border-color: var(--accent);
    background-color: var(--surface);
    padding-inline: 0.625rem;
    padding-block: 0.25rem;
    font-weight: 500;
    color: var(--accent-dark);
  }

  @media (hover: hover) {
    .scanned-bar-ocr:hover {
      background-color: var(--accent-soft);
    }
  }

  .scanned-bar-close {
    flex-shrink: 0;
    cursor: pointer;
    border-radius: 0.25rem;
    padding: 0.25rem;
    color: var(--text-muted);
  }

  @media (hover: hover) {
    .scanned-bar-close:hover {
      background-color: var(--border);
    }
  }
</style>
