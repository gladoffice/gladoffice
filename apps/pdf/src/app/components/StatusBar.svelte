<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, ChevronUp, Columns2, Lock, Moon, ShieldCheck } from 'lucide';
  import { platformShortcuts, type Lang } from '@gladoffice/i18n';
  import { typedNumber } from '@gladoffice/platform/digits';
  import ZoomGroup from '@gladoffice/ui/svelte/ZoomGroup.svelte';
  import ShortcutsButton from '@gladoffice/ui/svelte/ShortcutsButton.svelte';
  import { isSigned } from '@/app/document/saveDocument';
  import { isEncrypted } from '@/engine/pdfium/security';
  import { documentStore } from '@/app/stores/documentStore';
  import { MAX_ZOOM, MIN_ZOOM, viewStore } from '@/app/stores/viewStore';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import { lang, t } from '@/web-svelte/reactive';

  const document = documentStore;
  const view = viewStore;
  const pageCount = $derived(document.current.pages.length);
  const currentPage = $derived(view.current.currentPage);
  const zoom = $derived(view.current.zoom);
  const zoomMode = $derived(view.current.zoomMode);
  const facing = $derived(view.current.facing);
  /** facing pages needs two pages or more (owner decision, 2026-11-09) */
  const canFace = $derived(pageCount > 1);
  const night = $derived(view.current.night);
  /** status bar icon buttons, here and in the zoom group (global rules below) */
  const iconButton = 'icon-button';
  const toggleButton = (on: boolean) => [iconButton, on && 'pressed'];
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
  /** the Keyboard shortcuts list, loaded when first opened (docs/spec/editors.md) */
  let shortcutsOpen = $state(false);

  function commitPage(explicit = false) {
    const n = Math.trunc(typedNumber(pageInput)?.value ?? 0);
    if (n >= 1 && n <= pageCount) {
      // Leaving an unchanged field must not reset a scrolled page to its top.
      if (explicit || n - 1 !== currentPage) viewStore.getState().goToPage(n - 1);
    } else pageInput = String(currentPage + 1);
  }
</script>

<div data-testid="status-bar" class="status-bar" data-status-bar role="group" aria-label={t('status.bar')}>
  {#if pageCount > 0}
    <span class="page-nav">
      <button
        type="button"
        aria-label={t('status.previousPage')}
        data-tip={t('status.previousPage')}
        data-testid="page-previous"
        data-command="status.previousPage"
        class={iconButton}
        disabled={currentPage <= 0}
        onclick={() => viewStore.getState().goToPage(currentPage - 1)}
        ><Icon icon={ChevronUp} size={14} /></button
      >
      <span class="page-label">{t('status.page')}</span>
      <input
        aria-label={t('status.page')}
        data-testid="page-input"
        data-command="status.page"
        class="page-input"
        value={pageInput}
        oninput={(e) => (pageInput = e.currentTarget.value)}
        onblur={() => commitPage()}
        onkeydown={(e) => e.key === 'Enter' && commitPage(true)}
      />
      <span data-testid="page-count" class="page-count"
        ><span class="page-of">{t('status.of')}</span><span class="page-slash">/</span>
        {pageCount}</span
      >
      <button
        type="button"
        aria-label={t('status.nextPage')}
        data-tip={t('status.nextPage')}
        data-testid="page-next"
        data-command="status.nextPage"
        class={iconButton}
        disabled={currentPage >= pageCount - 1}
        onclick={() => viewStore.getState().goToPage(currentPage + 1)}
        ><Icon icon={ChevronDown} size={14} /></button
      >
    </span>
    {#if document.current.dirty}<span class="modified">{t('status.modified')}</span>{/if}
    {#if badges.signed}
      <button
        type="button"
        class="status-signed"
        onclick={() => viewStore.getState().setLeftPanel('signatures')}
        data-testid="status-signed"
        data-command="status.signed"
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
    <span class="spacer"></span>
    <span class="view-toggles">
      <button
        type="button"
        aria-label={t('view.facingPages')}
        data-tip={canFace ? t('view.facingPages') : t('view.facingPagesNeedsTwo')}
        aria-pressed={facing && canFace}
        disabled={!canFace}
        data-testid="view-facing-pages"
        data-command="status.facingPages"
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
        data-command="status.night"
        class={toggleButton(night)}
        onclick={() => viewStore.getState().setNight(!night)}><Icon icon={Moon} size={14} /></button
      >
    </span>
    <!-- the last control before Zoom out (docs/spec/editors.md, Keyboard shortcuts button), in
         the bar's own button size; no key opens the list, so its tooltip is the name alone -->
    <ShortcutsButton
      label={t('status.shortcuts')}
      keys=""
      class={iconButton}
      onclick={() => (shortcutsOpen = true)}
    />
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
      class="zoom-group"
      buttonClass={iconButton}
      pressedClass="pressed"
      sliderClass="zoom-slider-wide"
      optionalClass="zoom-optional"
      percentClass="zoom-percent"
      fieldClass="zoom-field"
    />
  {/if}
</div>
{#if shortcutsOpen}
  {#await import('@/app/shortcuts/ShortcutsList.svelte') then { default: ShortcutsList }}
    <ShortcutsList onClose={() => (shortcutsOpen = false)} />
  {/await}
{/if}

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

  .page-nav,
  .view-toggles {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.25rem;
  }

  .page-label,
  .page-slash {
    display: none;
  }

  @media (width >= 420px) {
    .page-label {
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

  .modified {
    display: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--warning);
  }

  @media (width >= 40rem) {
    .modified {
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

  .spacer {
    flex: 1;
  }

  /* Icon buttons, the pressed toggles and the zoom group's controls (ZoomGroup takes their
     classes as props). */
  .status-bar :global(.icon-button) {
    display: flex;
    height: 1.25rem;
    width: 1.25rem;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    border-radius: 0.25rem;
  }

  .status-bar :global(.pressed) {
    background-color: var(--accent-soft);
    color: var(--accent-dark);
  }

  @media (hover: hover) {
    .status-bar :global(.icon-button:hover) {
      background-color: var(--border);
    }

    .status-bar :global(.icon-button:hover:disabled) {
      background-color: transparent;
    }
  }

  .status-bar :global(.zoom-group) {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.25rem;
  }

  .status-bar :global(.zoom-slider-wide) {
    display: none;
  }

  @media (width >= 40rem) {
    .status-bar :global(.zoom-slider-wide) {
      display: flex;
    }
  }

  @media (width < 419px) {
    .status-bar :global(.zoom-optional) {
      display: none;
    }
  }

  .status-bar :global(.zoom-percent) {
    height: 1.25rem;
    width: 2.75rem;
    cursor: pointer;
    border-radius: 0.25rem;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  @media (hover: hover) {
    .status-bar :global(.zoom-percent:hover) {
      background-color: var(--border);
    }
  }

  .status-bar :global(.zoom-field) {
    height: 1.25rem;
    width: 2.75rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--surface);
    padding-inline: 0.25rem;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  /* Below 420 px the bar packs tighter, so a 320 px window keeps every control in view,
     the Keyboard shortcuts button included (docs/spec/editors/pdf.md, PDF status bar zoom
     group). Last in the file, so it overrides the gaps above. */
  @media (width < 420px) {
    .status-bar {
      gap: 0.25rem;
      padding-inline: 0.25rem;
    }

    .page-nav,
    .view-toggles,
    .status-bar :global(.zoom-group) {
      gap: 0.125rem;
    }

    /* the compact counter, "N / M", in every language */
    .page-of {
      display: none;
    }

    .page-slash {
      display: inline;
    }
  }
</style>
