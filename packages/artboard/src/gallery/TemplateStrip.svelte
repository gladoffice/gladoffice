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
    /** grid column classes: one of the presets in this file's examples */
    columns?:
      | 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
      | 'grid-cols-2 lg:grid-cols-4'
      | 'grid-cols-1 sm:grid-cols-3'
      | 'grid-cols-2 sm:grid-cols-4'
  } = $props()

  const headingId = $props.id()
</script>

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
    </section>
  </div>
{/if}
