<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { TemplateLibrary } from '../components/config'
  import { host } from '../components/host.svelte'
  import { t } from '../i18n'
  import type { TemplateMeta } from '../types'
  import TemplateCard from './TemplateCard.svelte'

  /**
   * A titled row of template cards (the Home template strip). `pickShelf` chooses the
   * items; `onSeeAll` adds a "See all" link, `onCategory` a category link under each card.
   */
  let {
    title,
    items,
    library,
    onOpen,
    total,
    onSeeAll,
    onCategory,
    columns = 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4',
    badges,
    layout = 'grid',
    rowHeight = 168,
    chips = [],
  }: {
    title: string
    items: TemplateMeta[]
    library: TemplateLibrary
    onOpen: (meta: TemplateMeta) => void | Promise<void>
    /** how many templates "See all" leads to */
    total?: number
    onSeeAll?: () => void
    onCategory?: (category: string) => void
    /** facet ids whose badges the cards show (default: see facets.ts) */
    badges?: string[]
    /** `row`: one scrolling row of equal-height cards (Home); `grid`: wrapped columns */
    layout?: 'grid' | 'row'
    /** card height in the `row` layout */
    rowHeight?: number
    /** category ids shown as chips above the cards; a chip calls `onCategory` */
    chips?: string[]
    /** grid column classes: one of the presets in this file's examples */
    columns?:
      | 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
      | 'grid-cols-2 lg:grid-cols-4'
      | 'grid-cols-1 sm:grid-cols-3'
      | 'grid-cols-2 sm:grid-cols-4'
  } = $props()

  const headingId = $props.id()
  const categoryName = (id: string) => t(library.categoryLabel?.(id) ?? id)

  // The row scrolls by touch, trackpad or these buttons, which show only when
  // there is more to see in that direction.
  let row = $state<HTMLDivElement>()
  let canBack = $state(false)
  let canForward = $state(false)
  const measure = () => {
    if (!row) return
    const start = Math.abs(row.scrollLeft)
    canBack = start > 1
    canForward = start + row.clientWidth < row.scrollWidth - 1
  }
  $effect(() => {
    if (!row || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(row)
    return () => observer.disconnect()
  })
  const scrollRow = (direction: 1 | -1) => {
    if (!row) return
    // in a right-to-left page the row starts on the right
    const rtl = getComputedStyle(row).direction === 'rtl'
    row.scrollBy({ left: direction * (rtl ? -1 : 1) * row.clientWidth * 0.8, behavior: 'smooth' })
  }
</script>

{#snippet arrow(direction: 1 | -1, label: string)}
  <button
    type="button"
    aria-label={label}
    title={label}
    onclick={() => scrollRow(direction)}
    style:top="{rowHeight / 2 - 18}px"
    class="absolute z-10 hidden h-9 w-9 place-items-center rounded-full border border-ink-100 bg-surface text-ink-700 shadow-md transition-colors hover:text-brand-700 [@media(hover:hover)]:grid {direction ===
    1
      ? 'end-1'
      : 'start-1'}"
  >
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      class="rtl:-scale-x-100"><path d={direction === 1 ? 'm9 6 6 6-6 6' : 'm15 6-6 6 6 6'} /></svg
    >
  </button>
{/snippet}

{#if items.length}
  <div class="gladoffice-artboard" data-theme={host.theme} style="display: contents">
    <section aria-labelledby={headingId}>
      <div class="mb-3 flex items-baseline justify-between gap-4">
        <h2 id={headingId} class="text-xl font-bold text-ink-950">{title}</h2>
        {#if onSeeAll}
          <button
            type="button"
            onclick={onSeeAll}
            class="shrink-0 text-sm font-semibold text-brand-600 hover:text-brand-700"
          >
            {total ? t('See all {count}', { count: total }) : t('See all')} →
          </button>
        {/if}
      </div>
      {#if chips.length && onCategory}
        <div class="oab-scroll -mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-1">
          {#each chips as id (id)}
            <button
              type="button"
              onclick={() => onCategory?.(id)}
              class="shrink-0 rounded-full border border-ink-100 bg-surface px-3 py-1.5 text-xs font-semibold text-ink-700 transition-colors hover:border-brand-300 hover:text-brand-700"
              >{categoryName(id)}</button
            >
          {/each}
        </div>
      {/if}
      {#if layout === 'row'}
        <div class="relative">
          {#if canBack}{@render arrow(-1, t('Scroll back'))}{/if}
          <div
            data-strip-row
            bind:this={row}
            onscroll={measure}
            class="oab-scroll flex snap-x gap-4 overflow-x-auto scroll-smooth pb-2"
          >
            {#each items as meta (meta.id)}
              <div class="shrink-0 snap-start">
                <TemplateCard {meta} {library} {onOpen} {badges} height={rowHeight} />
              </div>
            {/each}
          </div>
          {#if canForward}{@render arrow(1, t('Scroll forward'))}{/if}
        </div>
      {:else}
        <div class="grid items-start gap-4 {columns}">
          {#each items as meta (meta.id)}
            <div>
              <TemplateCard {meta} {library} {onOpen} {badges} />
              {#if onCategory}
                <button
                  type="button"
                  onclick={() => onCategory?.(meta.category)}
                  class="mt-1 inline-block px-0.5 text-xs font-semibold text-brand-600 hover:underline"
                >
                  {t(library.categoryLabel?.(meta.category) ?? meta.category)} →
                </button>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </section>
  </div>
{/if}
