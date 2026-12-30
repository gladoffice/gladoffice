<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. Modified by GladOffice. -->
<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import GalleryFilterToggle from '@gladoffice/ui/svelte/GalleryFilterToggle.svelte'
  import MenuSelect from '@gladoffice/ui/svelte/MenuSelect.svelte'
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
   * Style, Looks, Motion and Use (docs/spec/shell.md, Home › Templates › Gallery filters)
   */
  let {
    set,
    sizeChoices,
    size,
    facetFilters,
    choice,
    setChoice,
    scopeAuthors,
    modelOptions,
    authors,
    byEffort,
    setByEffort,
    showStyle,
    style,
    onStyle,
    showLooks,
    lookOptions,
    lookNamesFailed,
    looks,
    onLooksOpen,
    showMotions,
    motionOptions,
    motions,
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
    modelOptions: Choices
    authors: string[]
    /** the Made with filter lists each author with its effort (docs/spec/author-names.md) */
    byEffort: boolean
    setByEffort: (on: boolean) => void
    /** whether the gallery has a Style filter */
    showStyle: boolean
    style: string | undefined
    /** the Style filter was pressed: open the style picker */
    onStyle: () => void
    showLooks: boolean
    lookOptions: Choices
    lookNamesFailed: boolean
    looks: string[]
    /** the Looks or the Motion filter opened: load their names, which are in one file */
    onLooksOpen: () => void
    showMotions: boolean
    motionOptions: Choices
    motions: string[]
    showUses: boolean
    useOptions: Choices
    useNamesFailed: boolean
    uses: string[]
    onUsesOpen: () => void
  } = $props()

  const optionLabel = (option: { label: string; raw?: boolean }) =>
    option.raw ? option.label : t(option.label)
</script>

<!-- the size, the host's facets in its order, then Made with, Style, Looks, Motion and Use -->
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
      <GalleryFilterToggle
        bind:checked={
          () => choice(id) !== filter.any,
          (on) => setChoice(id, on ? options[0]!.value : filter.any)
        }
        label={t(options[0]!.label)}
      />
    {/if}
  {/each}
  {#if scopeAuthors.length > 1}
    <ChoiceFilter
      label={t('Made with')}
      name="model"
      item="model"
      texts={{ search: t('Search models'), empty: t('No models found') }}
      pressToggle={{ label: t('Split by effort'), pressed: byEffort, set: setByEffort }}
      choices={modelOptions}
      bind:selected={() => authors, (selected) => set({ authors: selected })}
    />
  {/if}
  {#if showStyle}
    <button
      type="button"
      onclick={onStyle}
      aria-haspopup="dialog"
      class="style-filter"
      class:on={!!style}
      aria-pressed={!!style}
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
  {#if showMotions}
    <ChoiceFilter
      label={t('Motion')}
      name="motions"
      item="motion"
      texts={{
        search: t('Search motions'),
        loading: t('Loading motions…'),
        failed: t('Could not load motions'),
        empty: t('No motions found'),
      }}
      choices={motionOptions}
      failed={lookNamesFailed}
      bind:selected={() => motions, (selected) => set({ motions: selected })}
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
    .style-filter:not(.on):hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
