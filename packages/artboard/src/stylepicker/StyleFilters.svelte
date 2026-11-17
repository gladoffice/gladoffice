<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, ChevronRight } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { t } from '../i18n'
  import { categoryId, type StyleFilter } from './filter'
  import type { StyleAxis, StyleCategory, StyleFacetDefs } from './types'

  /** The style picker's category tree and facets: a drawer below lg, a column from lg up */
  let {
    tree,
    defs,
    filter = $bindable(),
    filtering,
    open,
  }: {
    tree: StyleCategory[]
    defs: StyleFacetDefs | undefined
    filter: StyleFilter
    /** whether any filter is set */
    filtering: boolean
    /** the drawer is open (below lg) */
    open: boolean
  } = $props()

  let expanded = $state<string | null>(null)

  function setAxis(axis: StyleAxis, value: number) {
    filter = { ...filter, temperament: { ...filter.temperament, [axis]: value } }
  }
</script>

{#snippet facetSelect(
  facet: string,
  label: string,
  value: string | undefined,
  options: { id: string; name: string }[],
  set: (v: string | undefined) => void,
)}
  <label class="facet">
    {label}
    <select
      class="facet-select"
      data-facet={facet}
      value={value ?? ''}
      onchange={(e) => set(e.currentTarget.value || undefined)}
    >
      <option value="">{t('Any')}</option>
      {#each options as option (option.id)}
        <option value={option.id}>{option.name}</option>
      {/each}
    </select>
  </label>
{/snippet}

<!-- the category tree and facets -->
<aside class="artboard-scroll filters" class:open aria-label={t('Filters')}>
  <p class="filters-heading">
    {t('Categories')}
  </p>
  <nav class="categories" data-style-categories>
    <button
      type="button"
      class="all-styles"
      data-command="stylepicker.filters.All styles"
      class:chosen={!filter.category}
      aria-pressed={!filter.category}
      onclick={() => (filter = { ...filter, category: undefined })}>{t('All styles')}</button
    >
    {#each tree as group (group.id)}
      <div>
        <div class="category-row">
          <button
            type="button"
            class="expand"
            data-expand={group.id}
            data-command={expanded === group.id
              ? 'stylepicker.filters.Collapse'
              : 'stylepicker.filters.Expand'}
            aria-label={expanded === group.id ? t('Collapse') : t('Expand')}
            aria-expanded={expanded === group.id}
            onclick={() => (expanded = expanded === group.id ? null : group.id)}
          >
            <Icon icon={expanded === group.id ? ChevronDown : ChevronRight} size={13} />
          </button>
          <button
            type="button"
            class="category"
            data-category={group.id}
            class:chosen={filter.category === group.id}
            aria-pressed={filter.category === group.id}
            onclick={() => {
              filter = { ...filter, category: group.id }
              expanded = group.id
            }}>{group.name}</button
          >
        </div>
        {#if expanded === group.id}
          <div class="subcategories" data-style-subcategories>
            {#each group.children ?? [] as child (child.id)}
              {@const id = categoryId(group.id, child.id)}
              <button
                type="button"
                class="subcategory"
                data-category={id}
                class:chosen={filter.category === id}
                aria-pressed={filter.category === id}
                onclick={() => (filter = { ...filter, category: id })}>{child.name}</button
              >
            {/each}
          </div>
        {/if}
      </div>
    {/each}
  </nav>

  {#if defs}
    <div class="style-facets" data-style-facets>
      {@render facetSelect(
        'era',
        t('Era'),
        filter.era,
        defs.era,
        (v) => (filter = { ...filter, era: v }),
      )}
      {@render facetSelect(
        'region',
        t('Region'),
        filter.region?.id,
        defs.regions,
        (v) => (filter = { ...filter, region: defs.regions.find((r) => r.id === v) }),
      )}
      {@render facetSelect(
        'use',
        t('Use'),
        filter.use,
        defs.uses,
        (v) => (filter = { ...filter, use: v }),
      )}
      {@render facetSelect(
        'complexity',
        t('Complexity'),
        filter.complexity === undefined ? undefined : String(filter.complexity),
        Array.from({ length: defs.complexity[1] - defs.complexity[0] + 1 }, (_, i) => {
          const n = defs.complexity[0] + i
          return { id: String(n), name: t('Up to {n}', { n }) }
        }),
        (v) => (filter = { ...filter, complexity: v ? Number(v) : undefined }),
      )}
      <p class="facets-heading">
        {t('Mood')}
      </p>
      {#each defs.axes as axis (axis.id)}
        {@const value = filter.temperament?.[axis.id] ?? 0}
        <label class="axis" data-axis={axis.id}>
          <span class="sr-label">{axis.name}</span>
          <input
            type="range"
            min="-2"
            max="2"
            step="1"
            {value}
            aria-valuetext={value === 0
              ? t('Any')
              : `${value < 0 ? axis.low : axis.high} ${Math.abs(value)}`}
            oninput={(e) => setAxis(axis.id, Number(e.currentTarget.value))}
            class="axis-range"
          />
          <span class="axis-ends">
            <span class:lean={value < 0}>{axis.low}</span>
            <span class:lean={value > 0}>{axis.high}</span>
          </span>
        </label>
      {/each}
      {#if filtering}
        <button
          type="button"
          class="clear-filters"
          data-command="stylepicker.filters.Clear filters"
          onclick={() => (filter = {})}>{t('Clear filters')}</button
        >
      {/if}
    </div>
  {/if}
</aside>

<style>
  .facet {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .facet-select {
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-800);
    outline-style: none;
  }

  .facet-select:focus {
    border-color: var(--color-brand-400);
  }

  /* the category tree and facets: a drawer below lg, a column from lg up */
  .filters {
    display: none;
    flex-shrink: 0;
    overflow-y: auto;
    border-color: var(--color-ink-100);
    padding-inline: 1rem;
    padding-block: 0.75rem;
  }

  .filters.open {
    display: block;
    max-height: 45%;
    border-bottom-style: solid;
    border-bottom-width: 1px;
  }

  @media (width >= 64rem) {
    .filters {
      display: block;
      width: 15rem;
      border-right-style: solid;
      border-right-width: 1px;
    }
  }

  .filters-heading,
  .facets-heading {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .filters-heading {
    margin-bottom: 0.375rem;
  }

  .facets-heading {
    margin-top: 0.25rem;
  }

  .categories,
  .axis {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
  }

  .all-styles,
  .category,
  .subcategory {
    border-radius: 0.5rem;
    text-align: left;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .all-styles {
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-weight: 500;
    color: var(--color-ink-600);
  }

  .category-row {
    display: flex;
    align-items: center;
  }

  .expand {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 0.25rem;
    color: var(--color-ink-400);
  }

  .category {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-inline: 0.375rem;
    padding-block: 0.375rem;
    font-weight: 500;
    color: var(--color-ink-700);
  }

  .subcategories {
    margin-left: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
  }

  .subcategory {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    color: var(--color-ink-600);
  }

  .chosen {
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  .subcategory.chosen {
    font-weight: 600;
  }

  @media (hover: hover) {
    .expand:hover,
    .all-styles:not(.chosen):hover,
    .category:not(.chosen):hover,
    .subcategory:not(.chosen):hover {
      background-color: var(--color-ink-50);
    }
  }

  .style-facets {
    margin-top: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  .sr-label {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border-width: 0;
  }

  .axis-range {
    width: 100%;
    accent-color: var(--color-brand-600);
  }

  .axis-ends {
    display: flex;
    justify-content: space-between;
    font-size: 10px;
    color: var(--color-ink-500);
  }

  .lean {
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .clear-filters {
    margin-top: 0.25rem;
    align-self: flex-start;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .clear-filters:hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
