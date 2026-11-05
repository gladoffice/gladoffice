<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, ChevronUp, Columns2, Lock, Minus, Moon, Plus, ShieldCheck } from 'lucide';
  import { isSigned } from '@/app/document/saveDocument';
  import { isEncrypted } from '@/engine/pdfium/security';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore, ZOOM_STEPS } from '@/app/stores/viewStore';
  import Icon from '@/web-svelte/Icon.svelte';
  import { t, watch } from '@/web-svelte/reactive';

  const document = watch(documentStore);
  const view = watch(viewStore);
  const pageCount = $derived(document.current.pages.length);
  const currentPage = $derived(view.current.currentPage);
  const zoom = $derived(view.current.zoom);
  const facing = $derived(view.current.facing);
  const night = $derived(view.current.night);
  const iconButton =
    'flex h-5 w-5 cursor-pointer items-center justify-center rounded outline-none hover:bg-slate-200 focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent';
  const toggleButton = (on: boolean) => [
    iconButton,
    on && 'bg-blue-100 text-blue-900 hover:bg-blue-100',
  ];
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
      if (explicit || n - 1 !== currentPage) viewStore.getState().goToPage(n - 1);
    } else pageInput = String(currentPage + 1);
  }
</script>

<div
  data-testid="status-bar"
  class="flex h-7 shrink-0 items-center gap-1.5 overflow-hidden border-t border-slate-300 bg-slate-100 px-2 text-[12px] text-slate-700 sm:gap-3 sm:px-3"
>
  {#if pageCount > 0}
    <span class="flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label={t('status.previousPage')}
        data-tip={t('status.previousPage')}
        data-testid="page-previous"
        class={iconButton}
        disabled={currentPage <= 0}
        onclick={() => viewStore.getState().goToPage(currentPage - 1)}
        ><Icon icon={ChevronUp} size={14} /></button
      >
      <span class="hidden min-[420px]:inline">{t('status.page')}</span>
      <input
        aria-label={t('status.page')}
        data-testid="page-input"
        class="h-5 w-10 rounded border border-slate-300 bg-white px-1 text-center"
        value={pageInput}
        oninput={(e) => (pageInput = e.currentTarget.value)}
        onblur={() => commitPage()}
        onkeydown={(e) => e.key === 'Enter' && commitPage(true)}
      />
      <span data-testid="page-count" class="whitespace-nowrap">{t('status.of')} {pageCount}</span>
      <button
        type="button"
        aria-label={t('status.nextPage')}
        data-tip={t('status.nextPage')}
        data-testid="page-next"
        class={iconButton}
        disabled={currentPage >= pageCount - 1}
        onclick={() => viewStore.getState().goToPage(currentPage + 1)}
        ><Icon icon={ChevronDown} size={14} /></button
      >
    </span>
    {#if document.current.dirty}<span class="hidden truncate text-amber-700 sm:inline"
        >{t('status.modified')}</span
      >{/if}
    {#if badges.signed}
      <button
        type="button"
        class="flex items-center gap-1 text-green-700 hover:underline"
        onclick={() => viewStore.getState().setLeftPanel('signatures')}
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
    <span class="flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label={t('view.facingPages')}
        data-tip={t('view.facingPages')}
        aria-pressed={facing}
        data-testid="view-facing-pages"
        class={toggleButton(facing)}
        onclick={() => viewStore.getState().setFacing(!facing)}
        ><Icon icon={Columns2} size={14} /></button
      >
      <button
        type="button"
        aria-label={t('view.night')}
        data-tip={t('view.night')}
        aria-pressed={night}
        data-testid="view-night"
        class={toggleButton(night)}
        onclick={() => viewStore.getState().setNight(!night)}
        ><Icon icon={Moon} size={14} /></button
      >
    </span>
    <span class="flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label={t('ribbon.home.zoomOut')}
        onclick={() => viewStore.getState().zoomOut()}
        class={iconButton}><Icon icon={Minus} size={14} /></button
      >
      <select
        aria-label={t('status.zoom')}
        data-testid="zoom-select"
        class="h-5 rounded border border-slate-300 bg-white px-1"
        value={ZOOM_STEPS.includes(zoom) ? String(zoom) : 'custom'}
        onchange={(e) =>
          e.currentTarget.value !== 'custom' &&
          viewStore.getState().setZoom(Number(e.currentTarget.value))}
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
        onclick={() => viewStore.getState().zoomIn()}
        class={iconButton}><Icon icon={Plus} size={14} /></button
      >
    </span>
  {/if}
</div>
