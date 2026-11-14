<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, ChevronUp, Columns2, Lock, Moon, ShieldCheck } from 'lucide';
  import { platformShortcuts, type Lang } from '@gladoffice/i18n';
  import ZoomGroup from '@gladoffice/ui/svelte/ZoomGroup.svelte';
  import { isSigned } from '@/app/document/saveDocument';
  import { isEncrypted } from '@/engine/pdfium/security';
  import { documentStore } from '@/app/stores/documentStore';
  import { MAX_ZOOM, MIN_ZOOM, viewStore } from '@/app/stores/viewStore';
  import Icon from '@/web-svelte/Icon.svelte';
  import { lang, t, watch } from '@/web-svelte/reactive';

  const document = watch(documentStore);
  const view = watch(viewStore);
  const pageCount = $derived(document.current.pages.length);
  const currentPage = $derived(view.current.currentPage);
  const zoom = $derived(view.current.zoom);
  const zoomMode = $derived(view.current.zoomMode);
  const facing = $derived(view.current.facing);
  /** facing pages needs two pages or more (owner decision, 2026-11-09) */
  const canFace = $derived(pageCount > 1);
  const night = $derived(view.current.night);
  const iconButton =
    'flex h-5 w-5 cursor-pointer items-center justify-center rounded outline-none hover:bg-slate-200 focus-visible:ring-2 focus-visible:ring-blue-500 disabled:hover:bg-transparent';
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
  /** ScreenTip attributes, with the shortcut in this system's key names */
  const tip = (label: string, keys?: string) => ({
    'data-tip': label,
    ...(keys ? { 'data-tip-kbd': platformShortcuts(keys, lang() as Lang) } : {}),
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
  class="status-bar"
>
  {#if pageCount > 0}
    <span class="text">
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
      <span class="text-text">{t('status.page')}</span>
      <input
        aria-label={t('status.page')}
        data-testid="page-input"
        class="page-input"
        value={pageInput}
        oninput={(e) => (pageInput = e.currentTarget.value)}
        onblur={() => commitPage()}
        onkeydown={(e) => e.key === 'Enter' && commitPage(true)}
      />
      <span data-testid="page-count" class="page-count">{t('status.of')} {pageCount}</span>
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
    {#if document.current.dirty}<span class="status-bar-text"
        >{t('status.modified')}</span
      >{/if}
    {#if badges.signed}
      <button
        type="button"
        class="status-signed"
        onclick={() => viewStore.getState().setLeftPanel('signatures')}
        data-testid="status-signed"
      >
        <Icon icon={ShieldCheck} size={13} />
        {t('status.signed')}
      </button>
    {/if}
    {#if badges.encrypted}
      <span class="status-encrypted" data-testid="status-encrypted">
        <Icon icon={Lock} size={13} />
        {t('status.encrypted')}
      </span>
    {/if}
    <span class="text-2"></span>
    <span class="text">
      <button
        type="button"
        aria-label={t('view.facingPages')}
        data-tip={canFace ? t('view.facingPages') : t('view.facingPagesNeedsTwo')}
        aria-pressed={facing && canFace}
        disabled={!canFace}
        data-testid="view-facing-pages"
        class={toggleButton(facing && canFace)}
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
    <ZoomGroup
      {zoom}
      min={MIN_ZOOM}
      max={MAX_ZOOM}
      labels={{
        zoom: t('status.zoom'),
        zoomOut: t('ribbon.home.zoomOut'),
        zoomIn: t('ribbon.home.zoomIn'),
        zoomLevel: t('status.zoomLevel'),
        fitWidth: t('status.fitWidth'),
        fitPage: t('status.fitWidthHeight'),
      }}
      {tip}
      fit={zoomMode === 'fit-width' ? 'width' : zoomMode === 'fit-page' ? 'page' : null}
      onZoomTo={(z) => viewStore.getState().setZoom(z)}
      onZoomOut={() => viewStore.getState().zoomOut()}
      onZoomIn={() => viewStore.getState().zoomIn()}
      onFitWidth={() => viewStore.getState().setZoomMode('fit-width')}
      onFitPage={() => viewStore.getState().setZoomMode('fit-page')}
      class="flex shrink-0 items-center gap-1"
      buttonClass={iconButton}
      pressedClass="bg-blue-100 text-blue-900 hover:bg-blue-100"
      sliderClass="hidden sm:flex"
      optionalClass="max-[419px]:hidden"
      percentClass="h-5 w-11 cursor-pointer rounded text-center tabular-nums outline-none hover:bg-slate-200 focus-visible:ring-2 focus-visible:ring-blue-500"
      fieldClass="h-5 w-11 rounded border border-slate-300 bg-white px-1 text-center tabular-nums"
    />
  {/if}
</div>

<style>
  .status-bar {
    display: flex;
    height: 1.75rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
    overflow: hidden;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--bg-hover-subtle);
    padding-inline: 0.5rem;
    font-size: 12px;
    color: var(--text);
  }

  @media (width >= 40rem) {
    .status-bar {
      gap: 0.75rem;
      padding-inline: 0.75rem;
    }
  }

  .text {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.25rem;
  }

  .text-text {
    display: none;
  }

  @media (width >= 420px) {
    .text-text {
      display: inline;
    }
  }

  .page-input {
    height: 1.25rem;
    width: 2.5rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--surface);
    padding-inline: 0.25rem;
    text-align: center;
  }

  .page-count {
    white-space: nowrap;
  }

  .status-bar-text {
    display: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--warning);
  }

  @media (width >= 40rem) {
    .status-bar-text {
      display: inline;
    }
  }

  .status-signed {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--success);
  }

  @media (hover: hover) {
    .status-signed:hover {
      text-decoration-line: underline;
    }
  }

  .status-encrypted {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--text-secondary);
  }

  .text-2 {
    flex: 1;
  }
</style>
