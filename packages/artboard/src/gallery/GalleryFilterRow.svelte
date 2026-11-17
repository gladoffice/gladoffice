<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import MenuSelect from '@gladoffice/ui/svelte/MenuSelect.svelte'
  import '@gladoffice/ui/menu-select.css'
  import { t } from '../i18n'
  import { TEMPLATE_FACETS } from './facets'
  import ChoiceFilter from './ChoiceFilter.svelte'
  import SizeFilter from './SizeFilter.svelte'
  import type { SizeOption } from './sizes'
  import { searchUseChoices } from './uses'
  import type { GalleryFilters } from './galleryUrl'

  type Facet = NonNullable<(typeof TEMPLATE_FACETS)[string]['filter']>
  type Choices = ComponentProps<typeof ChoiceFilter>['choices']

  /**
   * The template gallery's filter row: the size, the host's facets in its order, then Made with,
   * Style, Looks and Use (docs/spec/shell.md, Home › Templates › Gallery filters)
   */
  let {
    set,
    sizeChoices,
    size,
    facetFilters,
    choice,
    setChoice,
    scopeAuthors,
    oldAuthors,
    newAuthors,
    chosenAre,
    modelOptions,
    authors,
    showStyle,
    style,
    onStyle,
    showLooks,
    lookOptions,
    lookNamesFailed,
    looks,
    onLooksOpen,
    showUses,
    useOptions,
    useNamesFailed,
    uses,
    onUsesOpen,
  }: {
    set: (patch: Partial<GalleryFilters>) => void
    sizeChoices: SizeOption[]
    size: GalleryFilters['size']
    facetFilters: {
      id: string
      filter: Facet
      options: ReturnType<Facet['options']>
    }[]
    choice: (id: string) => string
    setChoice: (id: string, value: string) => void
    scopeAuthors: string[]
    oldAuthors: string[]
    newAuthors: string[]
    chosenAre: (group: string[]) => boolean
    modelOptions: Choices
    authors: string[]
    /** whether the gallery has a Style filter */
    showStyle: boolean
    style: string | undefined
    /** the Style filter was pressed: open the style picker */
    onStyle: () => void
    showLooks: boolean
    lookOptions: Choices
    lookNamesFailed: boolean
    looks: string[]
    onLooksOpen: () => void
    showUses: boolean
    useOptions: Choices
    useNamesFailed: boolean
    uses: string[]
    onUsesOpen: () => void
  } = $props()

  const optionLabel = (option: { label: string; raw?: boolean }) =>
    option.raw ? option.label : t(option.label)
</script>

<!-- the size, the host's facets in its order, then Made with, Style, Looks and Use -->
<div class="filters">
  <SizeFilter options={sizeChoices} bind:value={() => size, (value) => set({ size: value })} />
  {#each facetFilters as { id, filter, options } (id)}
    {#if filter.control === 'select'}
      {@const chosen = options.find((option) => option.value === choice(id))}
      <!-- a long list (every catalogue language): the shared menu, which no webview cuts off
           (docs/spec/shell.md, UI consistency) -->
      <span class="filter-select gladoffice-form" data-filter={id} data-value={choice(id)}>
        <MenuSelect
          label={t(filter.label)}
          tip={t(filter.label)}
          value={choice(id)}
          options={() =>
            options.map((option) => ({ value: option.value, label: optionLabel(option) }))}
          onPick={(value) => setChoice(id, value)}>{chosen ? optionLabel(chosen) : ''}</MenuSelect
        >
      </span>
    {:else if filter.control === 'toggle'}
      <label class="filter-toggle">
        <input
          type="checkbox"
          checked={choice(id) !== filter.any}
          onchange={(event) =>
            setChoice(id, event.currentTarget.checked ? options[0]!.value : filter.any)}
          class="check"
        />
        {t(options[0]!.label)}
      </label>
    {/if}
  {/each}
  {#if scopeAuthors.length > 1}
    {#snippet modelGroups()}
      <div class="author-groups">
        {#each [[t('All old'), oldAuthors], [t('All new'), newAuthors]] as const as [label, group] (label)}
          <button
            type="button"
            disabled={!group.length}
            aria-pressed={chosenAre(group)}
            onclick={() => set({ authors: [...group] })}
            class="author-group"
            class:on={chosenAre(group)}>{label}</button
          >
        {/each}
      </div>
    {/snippet}
    <ChoiceFilter
      label={t('Made with')}
      name="model"
      item="model"
      texts={{ search: t('Search models'), empty: t('No models found') }}
      choices={modelOptions}
      bind:selected={() => authors, (selected) => set({ authors: selected })}
      header={modelGroups}
    />
  {/if}
  {#if showStyle}
    <button
      type="button"
      onclick={onStyle}
      aria-haspopup="dialog"
      class="style-filter"
      class:on={!!style}
      data-style-filter
    >
      {t('Style|design style')}
      <svg
        viewBox="0 0 24 24"
        class="chevron"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"><path d="m6 9 6 6 6-6" stroke-linecap="round" /></svg
      >
    </button>
  {/if}
  {#if showLooks}
    <ChoiceFilter
      label={t('Looks')}
      name="looks"
      item="look"
      texts={{
        search: t('Search looks'),
        loading: t('Loading looks…'),
        failed: t('Could not load looks'),
        empty: t('No looks found'),
      }}
      choices={lookOptions}
      failed={lookNamesFailed}
      bind:selected={() => looks, (selected) => set({ looks: selected })}
      onOpen={onLooksOpen}
    />
  {/if}
  {#if showUses}
    <ChoiceFilter
      label={t('Use|what a template is for')}
      name="uses"
      item="use"
      texts={{
        search: t('Search uses'),
        loading: t('Loading uses…'),
        failed: t('Could not load uses'),
        empty: t('No uses found'),
      }}
      choices={useOptions}
      failed={useNamesFailed}
      search={searchUseChoices}
      bind:selected={() => uses, (selected) => set({ uses: selected })}
      onOpen={onUsesOpen}
    />
  {/if}
</div>

<style>
  .chevron {
    height: 0.875rem;
    width: 0.875rem;
  }

  .filters {
    margin-top: 0.5rem;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  /* the menu's trigger wears the row's chip look (.style-filter); the list is the shared menu */
  .filter-select {
    display: inline-flex;
    max-width: 100%;
    min-width: 0;
  }

  .filter-select :global(.menu-select > button) {
    gap: 0.375rem;
    border-radius: 0.75rem;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-700);
  }

  .filter-toggle {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-700);
  }

  .check {
    accent-color: var(--color-brand-600);
  }

  .author-groups {
    margin-bottom: 0.5rem;
    display: flex;
    gap: 0.375rem;
  }

  .author-group {
    flex: 1;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    border-color: var(--color-ink-200);
    color: var(--color-ink-700);
  }

  .author-group.on {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  .style-filter {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    border-color: var(--color-ink-200);
    color: var(--color-ink-700);
  }

  .style-filter.on {
    border-color: var(--color-brand-400);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .author-group:not(.on):hover,
    .style-filter:not(.on):hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
