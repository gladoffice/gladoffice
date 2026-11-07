<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { TemplateLibrary } from '../components/config'
  import { host } from '../components/host.svelte'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { t } from '../i18n'
  import type { TemplateMeta } from '../types'
  import TemplateCard from './TemplateCard.svelte'
  import { galleryHref } from './galleryUrl'

  /**
   * A titled, scrolling row of equal-height template cards (the Home template strip).
   * `onSeeAll` adds a "See all" link; `chips` are category links above the cards. They are
   * links to the gallery's addresses: a plain click calls back, any other is the browser's.
   */
  let {
    title,
    items,
    library,
    onPreview,
    total,
    styles,
    onSeeAll,
    onCategory,
    badges,
    rowHeight = 168,
    chips = [],
    headingTools,
    titleTools,
  }: {
    title: string
    items: TemplateMeta[]
    library: TemplateLibrary
    /** show a template's preview (a card was chosen) */
    onPreview: (meta: TemplateMeta) => void
    /** how many templates "See all" leads to */
    total?: number
    /** how many styles the style picker offers, named beside `total` */
    styles?: number
    onSeeAll?: () => void
    onCategory?: (category: string) => void
    /** facet ids whose badges the cards show (default: see facets.ts) */
    badges?: string[]
    /** the cards' height */
    rowHeight?: number
    /** category ids shown as chips above the cards; a chip calls `onCategory` */
    chips?: string[]
    /** the host's controls in the title row, before "See all" (the shell's search box) */
    headingTools?: Snippet
    /** Controls beside the section title (Home layout). */
    titleTools?: Snippet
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
    // other cards change what there is to scroll to, in a row of the same size
    void items
    if (!row || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(row)
    return () => observer.disconnect()
  })
  /** a link's plain click is the host's; a modified one opens its address in a new tab */
  const follow = (event: MouseEvent, action: () => void) => {
    if (!plainClick(event)) return
    event.preventDefault()
    action()
  }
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
      <div class="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div class="flex items-center gap-2">
          <h2 id={headingId} class="text-xl font-bold text-ink-950">{title}</h2>
          {@render titleTools?.()}
        </div>
        <div class="strip-tools flex min-w-0 items-center gap-4">
          {@render headingTools?.()}
          {#if onSeeAll}
            <a
              href={galleryHref()}
              data-see-all
              onclick={(event) => follow(event, onSeeAll)}
              class="inline-flex max-w-full shrink-0 cursor-pointer items-center gap-1.5 text-sm font-semibold text-brand-600 hover:text-brand-700"
            >
              {total !== undefined && styles !== undefined
                ? t(
                    'See all {templates, plural, one {# template} other {# templates}} ({styles, plural, one {# style} other {# styles}})',
                    { templates: total, styles },
                  )
                : t('See all')}
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
                class="rtl:-scale-x-100"><path d="M5 12h14m-7-7 7 7-7 7" /></svg
              >
            </a>
          {/if}
        </div>
      </div>
      {#if chips.length && onCategory}
        <div class="artboard-scroll -mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-1">
          {#each chips as id (id)}
            <a
              href={galleryHref({ category: id })}
              onclick={(event) => follow(event, () => onCategory?.(id))}
              class="shrink-0 cursor-pointer rounded-full border border-ink-100 bg-surface px-3 py-1.5 text-xs font-semibold text-ink-700 transition-colors hover:border-brand-300 hover:text-brand-700"
              >{categoryName(id)}</a
            >
          {/each}
        </div>
      {/if}
      <div class="relative">
        {#if canBack}{@render arrow(-1, t('Scroll back'))}{/if}
        <div
          data-strip-row
          bind:this={row}
          onscroll={measure}
          class="artboard-scroll flex snap-x gap-4 overflow-x-auto scroll-smooth pb-2"
        >
          {#each items as meta (meta.id)}
            <div class="shrink-0 snap-start">
              <TemplateCard {meta} {library} {onPreview} {badges} height={rowHeight} />
            </div>
          {/each}
        </div>
        {#if canForward}{@render arrow(1, t('Scroll forward'))}{/if}
      </div>
    </section>
  </div>
{/if}

<style>
  @media (max-width: 340px) {
    .strip-tools {
      flex-wrap: wrap;
    }
  }
</style>
