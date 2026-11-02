<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ScanText, X } from 'lucide';
  import Icon from '@/web-svelte/Icon.svelte';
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
  <div
    role="status"
    data-testid="scanned-bar"
    class="flex shrink-0 items-center gap-2 border-b border-slate-300 bg-blue-50 px-3 py-1.5 text-[12px] text-slate-800"
  >
    <Icon icon={ScanText} size={16} class="shrink-0 text-blue-700" />
    <span class="min-w-0 flex-1">{t('ocrBar.text')}</span>
    <button
      type="button"
      data-testid="scanned-bar-ocr"
      class="shrink-0 cursor-pointer rounded-md border border-blue-300 bg-white px-2.5 py-1 font-medium text-blue-800 hover:bg-blue-100"
      onclick={() => uiStore.getState().openDialog('ocr')}>{t('ocrBar.action')}</button
    >
    <button
      type="button"
      aria-label={t('common.close')}
      data-testid="scanned-bar-close"
      class="shrink-0 cursor-pointer rounded p-1 text-slate-500 hover:bg-slate-200"
      onclick={() => (closedFor = docState.current.sourceGeneration)}
      ><Icon icon={X} size={14} /></button
    >
  </div>
{/if}
