<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Search, SlidersHorizontal, X } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { t } from '../i18n'

  /** The style picker's header: title, search, Filters, Not sure? and close */
  let {
    headingId,
    query = $bindable(),
    filtersOpen = $bindable(),
    ready,
    onSearchInput,
    onNotSure,
    onClose,
  }: {
    /** the dialog's heading id (aria-labelledby) */
    headingId: string
    query: string
    /** whether the category tree and facets drawer is open (below lg) */
    filtersOpen: boolean
    /** whether the styles are in: Not sure? needs them */
    ready: boolean
    /** the search text changed */
    onSearchInput: () => void
    onNotSure: () => void
    onClose: () => void
  } = $props()
</script>

<!-- header: title, search, Not sure?, close -->
<div class="header">
  <h2 id={headingId} class="title">
    {t('Choose a style')}
  </h2>
  <div class="search">
    <Icon icon={Search} size={15} class="search-icon" />
    <input
      type="search"
      bind:value={query}
      oninput={onSearchInput}
      placeholder={t('Search styles')}
      aria-label={t('Search styles')}
      class="search-input"
      style:outline="none"
    />
  </div>
  <div class="header-actions">
    <button
      type="button"
      class="filters-toggle"
      aria-expanded={filtersOpen}
      onclick={() => (filtersOpen = !filtersOpen)}
    >
      <span class="filters-label"><Icon icon={SlidersHorizontal} size={14} />{t('Filters')}</span>
    </button>
    <button
      type="button"
      class="not-sure"
      onclick={onNotSure}
      disabled={!ready}
      data-not-sure
      data-command="stylepicker.header.Not sure?"
    >
      {t('Not sure?')}
    </button>
    <button
      type="button"
      onclick={onClose}
      class="close"
      aria-label={t('Close')}
      data-command="stylepicker.header.Close"
    >
      <Icon icon={X} size={16} />
    </button>
  </div>
</div>

<style>
  /* header: title, search, Filters, Not sure?, close */
  .header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 1rem;
    padding-block: 0.75rem;
  }

  .title {
    margin-right: 0.5rem;
    font-size: 1rem;
    line-height: 1.5;
    font-weight: 700;
    color: var(--color-ink-900);
  }

  .search {
    order: 9999;
    display: flex;
    min-width: 0;
    flex-basis: 100%;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
  }

  .search:focus-within {
    border-color: var(--color-brand-400);
  }

  @media (width >= 40rem) {
    .search {
      order: 0;
      flex-basis: auto;
      flex: 1;
    }
  }

  .search :global(.search-icon) {
    flex-shrink: 0;
    color: var(--color-ink-400);
  }

  .search-input {
    width: 100%;
    min-width: 0;
    background-color: transparent;
    padding-block: 0.5rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    outline-style: none;
  }

  .search-input::placeholder {
    color: var(--color-ink-400);
  }

  .header-actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  @media (width >= 40rem) {
    .header-actions {
      margin-left: 0;
    }
  }

  .filters-toggle {
    border-radius: 0.5rem;
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (width >= 64rem) {
    .filters-toggle {
      display: none;
    }
  }

  .filters-label {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .not-sure {
    border-radius: 0.5rem;
    background-color: var(--color-brand-50);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-brand-700);
  }

  .close {
    display: flex;
    height: 2rem;
    width: 2rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .filters-toggle:hover {
      background-color: var(--color-ink-100);
    }

    .not-sure:hover {
      background-color: var(--color-brand-100);
    }

    .close:hover {
      color: var(--color-ink-700);
      background-color: var(--color-ink-100);
    }
  }
</style>
