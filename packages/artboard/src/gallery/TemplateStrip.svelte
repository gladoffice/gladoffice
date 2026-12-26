<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { TemplateLibrary } from '../components/config'
  import { host } from '../components/host.svelte'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { t } from '../i18n'
  import type { TemplateMeta } from '../types'
  import TemplateCard from './TemplateCard.svelte'
  import { galleryHref } from './galleryUrl'
  import { ROW_HEIGHT } from '../utils/card-ratio'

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
    rowHeight = ROW_HEIGHT,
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
    /**
     * category ids shown as chips above the cards (or a category group's, named like the
     * group); a chip calls `onCategory`
     */
    chips?: string[]
    /** the host's controls in the title row, before "See all" (the shell's search box) */
    headingTools?: Snippet
    /** Controls beside the section title (Home layout). */
    titleTools?: Snippet
  } = $props()

  const headingId = $props.id()
  /** a chip's name: its category's, or a category group's (Home's Video chip) */
  const categoryName = (id: string) =>
    library.categoryGroups?.find((group) => group.id === id)?.name?.() ??
    t(library.categoryLabel?.(id) ?? id)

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
    // measured in the next frame, as Home's other observers (shell.md, Heading first)
    const observer = new ResizeObserver(() => requestAnimationFrame(measure))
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
    class="scroll-arrow {direction === 1 ? 'end' : 'start'}"
  >
    <!-- Home's arrows poke out on hover (the shell's icon-motion.css; shell.md, Icon hover motion) -->
    <svg
      data-icon-motion={direction === 1 ? 'arrow-right' : 'arrow-left'}
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      class="flip"><path d={direction === 1 ? 'm9 6 6 6-6 6' : 'm15 6-6 6 6 6'} /></svg
    >
  </button>
{/snippet}

{#if items.length}
  <div class="gladoffice-artboard" data-theme={host.theme} style="display: contents">
    <section aria-labelledby={headingId}>
      <div class="strip-head">
        <div class="strip-title">
          <h2 id={headingId} class="title">{title}</h2>
          {@render titleTools?.()}
        </div>
        <div class="strip-tools">
          {@render headingTools?.()}
          {#if onSeeAll}
            <a
              href={galleryHref()}
              data-see-all
              onclick={(event) => follow(event, onSeeAll)}
              class="see-all"
            >
              {total !== undefined && styles !== undefined
                ? t(
                    'See all {templates, plural, one {# template} other {# templates}} ({styles, plural, one {# style} other {# styles}})',
                    { templates: total, styles },
                  )
                : t('See all')}
              <svg
                data-icon-motion="arrow-right"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
                class="flip"><path d="M5 12h14m-7-7 7 7-7 7" /></svg
              >
            </a>
          {/if}
        </div>
      </div>
      {#if chips.length && onCategory}
        <div class="artboard-scroll chips">
          {#each chips as id (id)}
            <a
              href={galleryHref({ category: id })}
              onclick={(event) => follow(event, () => onCategory?.(id))}
              class="chip">{categoryName(id)}</a
            >
          {/each}
        </div>
      {/if}
      <div class="strip-body">
        {#if canBack}{@render arrow(-1, t('Scroll back'))}{/if}
        <div data-strip-row bind:this={row} onscroll={measure} class="artboard-scroll strip-row">
          {#each items as meta (meta.id)}
            <div class="strip-item">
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
  .scroll-arrow {
    position: absolute;
    z-index: 10;
    display: none;
    height: 2.25rem;
    width: 2.25rem;
    place-items: center;
    border-radius: calc(infinity * 1px);
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    color: var(--color-ink-700);
    box-shadow:
      0 4px 6px -1px var(--ab-black-10),
      0 2px 4px -2px var(--ab-black-10);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .scroll-arrow {
      display: grid;
    }

    .scroll-arrow:hover {
      color: var(--color-brand-700);
    }
  }

  .end {
    inset-inline-end: 0.25rem;
  }

  .start {
    inset-inline-start: 0.25rem;
  }

  .flip:where(:global(:dir(rtl)), :global([dir='rtl']), :global([dir='rtl'] *)) {
    scale: -100% 1;
  }

  .strip-head {
    margin-bottom: 0.75rem;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    column-gap: 1rem;
    row-gap: 0.5rem;
  }

  .strip-title {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .title {
    font-size: 1.25rem;
    line-height: 1.4;
    font-weight: 700;
    color: var(--color-ink-950);
  }

  .strip-tools {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 1rem;
  }

  /* the host's search takes a row of its own on a phone (docs/spec/shell.md, Home, Layout) */
  @media (max-width: 650px) {
    .strip-tools {
      flex-wrap: wrap;
      width: 100%;
      row-gap: 0.5rem;
    }

    /* two lines' room, as Home keeps the strip's place before its language's text can be
       measured, and long languages wrap */
    .see-all {
      min-height: 2.5rem;
    }
  }

  .see-all {
    display: inline-flex;
    max-width: 100%;
    flex-shrink: 0;
    cursor: pointer;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 600;
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .see-all:hover {
      color: var(--color-brand-700);
    }
  }

  .chips {
    margin-inline: -0.25rem;
    margin-bottom: 0.75rem;
    display: flex;
    gap: 0.5rem;
    overflow-x: auto;
    padding-inline: 0.25rem;
    padding-bottom: 0.25rem;
  }

  .chip {
    flex-shrink: 0;
    cursor: pointer;
    border-radius: calc(infinity * 1px);
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .chip:hover {
      border-color: var(--color-brand-300);
      color: var(--color-brand-700);
    }
  }

  .strip-body {
    position: relative;
  }

  .strip-row {
    display: flex;
    scroll-snap-type: x proximity;
    gap: 1rem;
    overflow-x: auto;
    scroll-behavior: smooth;
    padding-bottom: 0.5rem;
  }

  .strip-item {
    flex-shrink: 0;
    scroll-snap-align: start;
  }
</style>
