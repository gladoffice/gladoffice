<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Lock, Minus, Plus, ShieldCheck } from 'lucide';
  import { isSigned } from '@/app/document/saveDocument';
  import { isEncrypted } from '@/engine/pdfium/security';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useViewStore, ZOOM_STEPS } from '@/app/stores/viewStore';
  import Icon from '@/web-svelte/Icon.svelte';
  import { t, watch } from '@/web-svelte/reactive';

  const document = watch(useDocumentStore);
  const view = watch(useViewStore);
  const pageCount = $derived(document.current.pages.length);
  const currentPage = $derived(view.current.currentPage);
  const zoom = $derived(view.current.zoom);
  const badges = $derived.by(() => {
    const { doc, revision } = document.current;
    void revision;
    try {
      return { signed: !!doc && isSigned(doc), encrypted: !!doc && isEncrypted(doc) };
    } catch {
      return { signed: false, encrypted: false };
    }
  });
  let pageInput = $derived(String(currentPage + 1));

  function commitPage(explicit = false) {
    const n = parseInt(pageInput, 10);
    if (Number.isFinite(n) && n >= 1 && n <= pageCount) {
      // Leaving an unchanged field must not reset a scrolled page to its top.
      if (explicit || n - 1 !== currentPage) useViewStore.getState().goToPage(n - 1);
    } else pageInput = String(currentPage + 1);
  }
</script>

<div
  data-testid="status-bar"
  class="flex h-7 shrink-0 items-center gap-3 border-t border-slate-300 bg-slate-100 px-3 text-[12px] text-slate-700"
>
  {#if pageCount > 0}
    <span class="flex items-center gap-1">
      {t('status.page')}
      <input
        aria-label={t('status.page')}
        data-testid="page-input"
        class="h-5 w-10 rounded border border-slate-300 bg-white px-1 text-center"
        value={pageInput}
        oninput={(e) => (pageInput = e.currentTarget.value)}
        onblur={() => commitPage()}
        onkeydown={(e) => e.key === 'Enter' && commitPage(true)}
      />
      <span data-testid="page-count">{t('status.of')} {pageCount}</span>
    </span>
    {#if document.current.dirty}<span class="text-amber-700">{t('status.modified')}</span>{/if}
    {#if badges.signed}
      <button
        type="button"
        class="flex items-center gap-1 text-green-700 hover:underline"
        onclick={() => useViewStore.getState().setLeftPanel('signatures')}
        data-testid="status-signed"
      >
        <Icon icon={ShieldCheck} size={13} />
        {t('status.signed')}
      </button>
    {/if}
    {#if badges.encrypted}
      <span class="flex items-center gap-1 text-slate-600" data-testid="status-encrypted">
        <Icon icon={Lock} size={13} />
        {t('status.encrypted')}
      </span>
    {/if}
    <span class="flex-1"></span>
    <span class="flex items-center gap-1">
      <button
        type="button"
        aria-label={t('ribbon.home.zoomOut')}
        onclick={() => useViewStore.getState().zoomOut()}
        class="rounded p-0.5 hover:bg-slate-200"><Icon icon={Minus} size={14} /></button
      >
      <select
        aria-label={t('status.zoom')}
        data-testid="zoom-select"
        class="h-5 rounded border border-slate-300 bg-white px-1"
        value={ZOOM_STEPS.includes(zoom) ? String(zoom) : 'custom'}
        onchange={(e) =>
          e.currentTarget.value !== 'custom' &&
          useViewStore.getState().setZoom(Number(e.currentTarget.value))}
      >
        {#if !ZOOM_STEPS.includes(zoom)}
          <option value="custom">{Math.round(zoom * 100)}%</option>
        {/if}
        {#each ZOOM_STEPS as z (z)}
          <option value={String(z)}>{Math.round(z * 100)}%</option>
        {/each}
      </select>
      <button
        type="button"
        aria-label={t('ribbon.home.zoomIn')}
        onclick={() => useViewStore.getState().zoomIn()}
        class="rounded p-0.5 hover:bg-slate-200"><Icon icon={Plus} size={14} /></button
      >
    </span>
  {/if}
</div>
