<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts">
  import type { CategoryEntry } from '../components/config'
  import { t } from '../i18n'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { galleryHref, type GalleryFilters } from './galleryUrl'

  /** The template gallery's category sidebar: categories and parents with their children */
  let {
    tree,
    categoryName,
    category,
    filters,
    onChoose,
  }: {
    tree: CategoryEntry[]
    categoryName: (id: string) => string
    /** the chosen category */
    category: string | undefined
    /** every filter, for each category link's address */
    filters: GalleryFilters
    /** a category link was clicked */
    onChoose: (event: MouseEvent, id: string | undefined) => void
  } = $props()

  /** parents the user folded; every parent starts open */
  let folded = $state<Record<string, boolean>>({})
</script>

{#snippet categoryButton(id: string | undefined, label: string, icon?: string)}
  <a
    href={galleryHref({ ...filters, category: id })}
    onclick={(event) => onChoose(event, id)}
    aria-current={category === id ? 'page' : undefined}
    class="category-link"
    class:current={category === id}
  >
    <span class="category-name">{label}</span>{#if icon}<span
        class="category-icon"
        aria-hidden="true">{@html trustedHtml(icon)}</span
      >{/if}
  </a>
{/snippet}

<!-- category sidebar -->
<aside class="sidebar">
  <p class="sidebar-title">
    {t('Categories')}
  </p>
  <nav>
    <ul class="category-list">
      <li class="category-item">{@render categoryButton(undefined, t('All'))}</li>
      {#each tree as entry (entry.id)}
        {@const name = categoryName(entry.id)}
        <li>
          <div class="category-row">
            {@render categoryButton(entry.id, name, entry.icon)}
            {#if entry.children}
              <button
                type="button"
                class="fold"
                aria-expanded={!folded[entry.id]}
                aria-label={t(
                  folded[entry.id] ? 'Show {name} categories' : 'Hide {name} categories',
                  {
                    name,
                  },
                )}
                title={t(folded[entry.id] ? 'Show {name} categories' : 'Hide {name} categories', {
                  name,
                })}
                onclick={() => (folded[entry.id] = !folded[entry.id])}
              >
                <svg
                  viewBox="0 0 16 16"
                  class="chevron"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                >
                  <path d="M3.5 8h9" />{#if folded[entry.id]}<path d="M8 3.5v9" />{/if}
                </svg>
              </button>
            {/if}
          </div>
          {#if entry.children && !folded[entry.id]}
            <ul class="subcategory-list">
              {#each entry.children as id (id)}
                <li class="category-item">{@render categoryButton(id, categoryName(id))}</li>
              {/each}
            </ul>
          {/if}
        </li>
      {/each}
    </ul>
  </nav>
</aside>

<style>
  .category-link {
    display: flex;
    min-width: 0;
    flex: 1;
    cursor: pointer;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    text-align: left;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 500;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .category-link.current {
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .category-link:not(.current):hover {
      color: var(--color-ink-900);
      background-color: var(--color-ink-50);
    }
  }

  .category-name {
    min-width: 0;
  }

  .category-icon {
    display: inline-flex;
    height: 1rem;
    width: 1rem;
    flex-shrink: 0;
  }

  .category-icon > :global(svg) {
    height: 1rem;
    width: 1rem;
  }

  .sidebar {
    display: none;
    width: 12rem;
    flex-shrink: 0;
  }

  @media (width >= 64rem) {
    .sidebar {
      display: block;
    }
  }

  .sidebar-title {
    margin-bottom: 0.5rem;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .category-list {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
  }

  .category-item {
    display: flex;
  }

  .category-row {
    display: flex;
    align-items: center;
  }

  .fold {
    display: flex;
    height: 1.75rem;
    width: 1.75rem;
    flex-shrink: 0;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .fold:hover {
      color: var(--color-ink-900);
      background-color: var(--color-ink-50);
    }
  }

  .chevron {
    height: 0.875rem;
    width: 0.875rem;
  }

  .subcategory-list {
    margin-inline-start: 0.75rem;
    margin-top: 0.125rem;
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    border-inline-start-style: solid;
    border-inline-start-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline-start: 0.25rem;
  }
</style>
