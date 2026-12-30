<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  /** One entry of the category rail; `icon` is trusted SVG markup (decorative) */
  export interface GalleryCategory {
    id: string
    label: string
    count?: number
    icon?: string
    children?: { id: string; label: string; count?: number }[]
  }

  /** The frame's strings, translated by the host (the frame has no dictionary) */
  export interface GalleryFrameLabels {
    /** the rail's title */
    categories: string
    all: string
    /** the search box's placeholder */
    search: string
    /** the search box's Clear button */
    clear: string
    /** a parent's fold button: Hide {name} categories, or Show … while folded */
    fold?: (name: string, folded: boolean) => string
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { plainClick } from '../plain-click'

  /**
   * The gallery frame (docs/spec/gallery-frame.md, The frame): the category rail (from
   * 64rem of viewport width), the heading, the search box, the host's filter row and
   * active-filter chips, the categories as chips on phones (always when `compact`), the
   * status line, then the host's results (usually a GalleryGrid).
   *
   * - `categories`, `category`, `onChoose`: the rail; All (`undefined`) comes first.
   *   With `href` each category is a link and a plain click chooses it in place (any other
   *   click is the browser's); without it, a button.
   * - `allCount`, `count`: optional counts after All and each category, in `lang`'s number
   *   format.
   * - `query`, `onQuery`: the search text.
   * - `heading`: the h1 (the host passes the chosen category's name or its own title).
   * - `status`: the status line (the result count, or Searching…).
   * - `searchAttrs`, `clearAttrs`, `statusAttrs`: the host's attributes on the search input,
   *   its Clear button and the status line (an aria-label, a test id, a data attribute).
   * - `filterRow`, `filterChips`, `children`: the host's filter row, active-filter chips and
   *   results; `headingAside`, a control at the right of the heading on its row.
   */
  let {
    categories,
    category,
    onChoose,
    href,
    allCount,
    lang,
    query,
    onQuery,
    heading,
    labels,
    status,
    statusAttrs,
    searchAttrs,
    clearAttrs,
    compact = false,
    filterRow,
    filterChips,
    children,
    headingAside,
  }: {
    categories: GalleryCategory[]
    /** the chosen category; undefined is All */
    category: string | undefined
    /** a category was chosen */
    onChoose: (id: string | undefined) => void
    /** each category's address: categories become links */
    href?: (id: string | undefined) => string
    /** the count after All */
    allCount?: number
    /** the interface language: the counts take its number format (32,019) */
    lang?: string
    query: string
    onQuery: (query: string) => void
    heading: string
    labels: GalleryFrameLabels
    status: string
    /** attributes for the status line (a test id, a data attribute) */
    statusAttrs?: Record<string, string>
    /** attributes for the search input (an aria-label, a data attribute) */
    searchAttrs?: Record<string, string>
    /** attributes for the search's Clear button (a command id) */
    clearAttrs?: Record<string, string>
    /** a narrow place: no rail, the categories as chips at every width */
    compact?: boolean
    filterRow?: Snippet
    filterChips?: Snippet
    children?: Snippet
    /** the host's control at the right of the heading, on its row */
    headingAside?: Snippet
  } = $props()

  /** parents the user folded; every parent starts open */
  let folded = $state<Record<string, boolean>>({})

  function choose(event: MouseEvent, id: string | undefined) {
    if (href) {
      if (!plainClick(event)) return
      event.preventDefault()
    }
    onChoose(id)
  }
</script>

<!-- eslint-disable svelte/no-useless-mustaches -- {' '} keeps the space before the count, which Svelte trims at the start of an {#if} block -->
{#snippet entryContent(label: string, kind: 'link' | 'chip', count?: number, icon?: string)}
  {#if kind === 'link'}<span class="category-name">{label}</span>{#if icon}<span
        class="category-icon"
        aria-hidden="true">{@html trustedHtml(icon)}</span
      >{/if}{:else}{label}{/if}{#if count !== undefined}{' '}<span class="category-count"
      >{count.toLocaleString(lang)}</span
    >{/if}
{/snippet}
<!-- eslint-enable svelte/no-useless-mustaches -->

{#snippet entry(
  id: string | undefined,
  label: string,
  kind: 'link' | 'chip',
  count?: number,
  icon?: string,
)}
  {#if href}
    <a
      href={href(id)}
      onclick={(event) => choose(event, id)}
      aria-current={category === id ? 'page' : undefined}
      class={kind === 'link' ? 'category-link' : 'category-chip'}
      class:current={category === id}
    >
      {@render entryContent(label, kind, count, icon)}
    </a>
  {:else}
    <button
      type="button"
      onclick={(event) => choose(event, id)}
      aria-current={category === id ? 'page' : undefined}
      class={kind === 'link' ? 'category-link' : 'category-chip'}
      class:current={category === id}
    >
      {@render entryContent(label, kind, count, icon)}
    </button>
  {/if}
{/snippet}

<div class="gallery" data-gallery-frame>
  {#if !compact}
    <!-- category rail -->
    <aside class="sidebar">
      <p class="sidebar-title">
        {labels.categories}
      </p>
      <nav>
        <ul class="category-list">
          <li class="category-item">{@render entry(undefined, labels.all, 'link', allCount)}</li>
          {#each categories as parent (parent.id)}
            <li>
              <div class="category-row">
                {@render entry(parent.id, parent.label, 'link', parent.count, parent.icon)}
                {#if parent.children}
                  {@const fold = labels.fold?.(parent.label, !!folded[parent.id])}
                  <button
                    type="button"
                    class="fold"
                    aria-expanded={!folded[parent.id]}
                    aria-label={fold}
                    title={fold}
                    onclick={() => (folded[parent.id] = !folded[parent.id])}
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
                      <path d="M3.5 8h9" />{#if folded[parent.id]}<path d="M8 3.5v9" />{/if}
                    </svg>
                  </button>
                {/if}
              </div>
              {#if parent.children && !folded[parent.id]}
                <ul class="subcategory-list">
                  {#each parent.children as child (child.id)}
                    <li class="category-item">
                      {@render entry(child.id, child.label, 'link', child.count)}
                    </li>
                  {/each}
                </ul>
              {/if}
            </li>
          {/each}
        </ul>
      </nav>
    </aside>
  {/if}

  <main class="results">
    {#if headingAside}
      <!-- the host's control at the right of the heading (the shell library's mode) -->
      <div class="title-row">
        <h1 class="title">
          {heading}
        </h1>
        {@render headingAside()}
      </div>
    {:else}
      <h1 class="title">
        {heading}
      </h1>
    {/if}

    <div class="search-row">
      <div class="search">
        <svg
          viewBox="0 0 24 24"
          class="search-icon"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" stroke-linecap="round" />
        </svg>
        <input
          aria-label={labels.search}
          {...searchAttrs}
          value={query}
          oninput={(event) => onQuery(event.currentTarget.value)}
          placeholder={labels.search}
          class="search-input"
        />
        {#if query}
          <button
            {...clearAttrs}
            type="button"
            onclick={() => onQuery('')}
            class="search-clear"
            title={labels.clear}
          >
            ✕
          </button>
        {/if}
      </div>
    </div>

    {@render filterRow?.()}
    {@render filterChips?.()}

    <!-- small screens and narrow places: categories as chips -->
    <div class="category-chips" class:compact data-category-chips>
      {@render entry(undefined, labels.all, 'chip', allCount)}
      {#each categories as parent (parent.id)}
        {@render entry(parent.id, parent.label, 'chip', parent.count)}
        {#each parent.children ?? [] as child (child.id)}
          {@render entry(child.id, child.label, 'chip', child.count)}
        {/each}
      {/each}
    </div>

    <p {...statusAttrs} class="gallery-status">
      {status}
    </p>

    {@render children?.()}
  </main>
</div>

<style>
  /* Hosts without the artboard's reset (the image editor) get the reset the gallery has
     there; zero specificity, so every rule of the frame and its host still wins. The shared
     menu's rows are left out, as in the artboard reset: menu-select.css weighs nothing too
     and goes first in the head, so this would win the tie and draw them bare. */
  :global(:where([data-gallery-frame]) :where(ul, ol)) {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  :global(:where([data-gallery-frame]) :where(button:not(.menu-select-drop *), input)) {
    margin: 0;
    padding: 0;
    border: 0 solid;
    border-radius: 0;
    background-color: transparent;
    color: inherit;
    font: inherit;
  }

  /* the artboard chrome tokens inside .gladoffice-artboard, the shell's elsewhere */
  .gallery {
    --gallery-ink-50: var(--color-ink-50, var(--bg-hover-subtle));
    --gallery-ink-100: var(--color-ink-100, var(--bg-hover-strong));
    --gallery-ink-200: var(--color-ink-200, var(--border-strong));
    --gallery-ink-400: var(--color-ink-400, var(--text-tertiary));
    --gallery-ink-600: var(--color-ink-600, var(--text-secondary));
    --gallery-ink-700: var(--color-ink-700, var(--text));
    --gallery-ink-900: var(--color-ink-900, var(--text-primary));
    --gallery-ink-950: var(--color-ink-950, var(--text-primary));
    --gallery-brand-50: var(--color-brand-50, var(--accent-soft, var(--bg-hover-subtle)));
    --gallery-brand-400: var(--color-brand-400, var(--accent, var(--brand-wordmark)));
    --gallery-brand-600: var(--color-brand-600, var(--accent, var(--brand-wordmark)));
    --gallery-brand-700: var(--color-brand-700, var(--accent-dark, var(--brand-wordmark)));
    --gallery-on-brand: var(--color-on-brand, var(--color-btn-primary-text));
    display: flex;
    gap: 2rem;
  }

  .category-link:dir(rtl) {
    text-align: right;
  }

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
    /* left, not start: the template gallery's computed style stays as it was (visual-diff);
       right-to-left text aligns right below */
    text-align: left;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 500;
    color: var(--gallery-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .category-link.current {
    background-color: var(--gallery-brand-50);
    color: var(--gallery-brand-700);
  }

  @media (hover: hover) {
    .category-link:not(.current):hover {
      color: var(--gallery-ink-900);
      background-color: var(--gallery-ink-50);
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

  .category-count {
    flex-shrink: 0;
    white-space: nowrap;
    margin-inline-start: auto;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    color: var(--gallery-ink-400);
  }

  .category-chip .category-count {
    margin-inline-start: 0;
    color: inherit;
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
    color: var(--gallery-ink-400);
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
    color: var(--gallery-ink-400);
  }

  @media (hover: hover) {
    .fold:hover {
      color: var(--gallery-ink-900);
      background-color: var(--gallery-ink-50);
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
    border-color: var(--gallery-ink-100);
    padding-inline-start: 0.25rem;
  }

  .results {
    min-width: 0;
    flex: 1;
  }

  .title {
    font-size: 1.5rem;
    line-height: calc(2 / 1.5);
    font-weight: 800;
    letter-spacing: -0.025em;
    color: var(--gallery-ink-950);
  }

  .title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    /* the dialog's close button sits over this row's end (gallery-dialog.css) */
    padding-inline-end: var(--gallery-dialog-close-room, 0);
  }

  .search-row {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .search {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--gallery-ink-200);
    padding-inline: 0.75rem;
  }

  .search:focus-within {
    border-color: var(--gallery-brand-400);
  }

  .search-icon {
    height: 1rem;
    width: 1rem;
    flex-shrink: 0;
    color: var(--gallery-ink-400);
  }

  .search-input {
    width: 100%;
    min-width: 0;
    background-color: transparent;
    padding-block: 0.625rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    outline-style: none;
  }

  .search-input::placeholder {
    color: var(--gallery-ink-400);
  }

  .search-clear {
    cursor: pointer;
    color: var(--gallery-ink-400);
  }

  @media (hover: hover) {
    .search-clear:hover {
      color: var(--gallery-ink-700);
    }
  }

  .category-chips {
    margin-top: 0.75rem;
    display: flex;
    gap: 0.375rem;
    overflow-x: auto;
    padding-block-end: 0.25rem;
  }

  @media (width >= 64rem) {
    .category-chips:not(.compact) {
      display: none;
    }
  }

  .category-chip {
    flex-shrink: 0;
    cursor: pointer;
    border-radius: calc(infinity * 1px);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    background-color: var(--gallery-ink-100);
    color: var(--gallery-ink-700);
  }

  .category-chip.current {
    background-color: var(--gallery-brand-600);
    color: var(--gallery-on-brand);
  }

  .gallery-status {
    margin-top: 1rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--gallery-ink-400);
  }
</style>
