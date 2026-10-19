<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { TemplateLibrary } from '../components/config'
  import { host } from '../components/host.svelte'
  import { inView } from '@gladoffice/ui/in-view'
  import { locale, t } from '../i18n'
  import type { TemplateMeta } from '../types'
  import { rankByLanguage } from '../utils/lang'
  import {
    DEFAULT_TEMPLATE_VIEW,
    TEMPLATE_FACETS,
    filterByFacets,
    type TemplateView,
  } from './facets'
  import { loadCatalog, searchCatalog } from './catalogSearch'
  import TemplateCard from './TemplateCard.svelte'
  import StyleMenu from './StyleMenu.svelte'
  import { withSearchTerm } from './styles'

  /**
   * The full template gallery: category list, search, the host's choice of facet
   * filters (see facets.ts) and an endlessly growing grid of cards.
   */
  let {
    library,
    onOpen,
    category = $bindable(),
    query = $bindable(''),
    view = DEFAULT_TEMPLATE_VIEW,
    previewActions,
  }: {
    library: TemplateLibrary
    /** open the template as a new design (the host decides how) */
    onOpen: (meta: TemplateMeta) => void | Promise<void>
    /** category id to show; undefined shows every template */
    category?: string
    /** search text (bind it to keep it in the host's URL) */
    query?: string
    /** which facets filter the gallery and badge the cards */
    view?: TemplateView
    /** the host's controls in a card's preview */
    previewActions?: Snippet<[TemplateMeta]>
  } = $props()

  let index = $state.raw<TemplateMeta[]>([])
  const byId = $derived(new Map(index.map((tpl) => [tpl.id, tpl])))
  const categories = $derived(
    library.categories ?? [...new Set(library.index.map((tpl) => tpl.category))],
  )
  const categoryName = (id: string) => t(library.categoryLabel?.(id) ?? id)

  const PAGE = 48

  /** The facets this host shows, with their choices for the current catalogue */
  const filters = $derived(
    view.filters
      .map((id) => TEMPLATE_FACETS[id])
      .filter((facet) => !!facet?.filter)
      .map((facet) => ({
        id: facet!.id,
        filter: facet!.filter!,
        options: facet!.filter!.options(index, locale.current),
      }))
      .filter(({ filter, options }) => options.length >= (filter.minOptions ?? 2)),
  )
  // each facet starts at its "no filter" choice
  let choices = $state<Record<string, string>>({})
  const choice = (id: string) => choices[id] ?? TEMPLATE_FACETS[id]?.filter?.any ?? ''

  let loading = $state(true)
  let failed = $state(false)
  let retry = $state(0)
  $effect(() => {
    const scope = category ? [category] : undefined
    void retry
    let alive = true
    loading = true
    failed = false
    void loadCatalog(library, scope)
      .then((metas) => {
        if (!alive) return
        index = metas
        loading = false
      })
      .catch(() => {
        if (!alive) return
        failed = true
        loading = false
        index = []
      })
    return () => {
      alive = false
    }
  })

  // ranked ids for the query, once the search data and lexicon shards it needs are in
  let hits = $state.raw<string[] | null>(null)
  let pending = $state(false)
  $effect(() => {
    const q = query.trim()
    const scope = category ? [category] : undefined
    const lang = locale.current
    void retry
    hits = null
    if (!q) {
      pending = false
      return
    }
    let alive = true
    pending = true
    void searchCatalog(library, q, lang, scope)
      .then((ids) => {
        if (!alive) return
        hits = ids
        pending = false
      })
      .catch(() => {
        if (!alive) return
        failed = true
        pending = false
      })
    return () => {
      alive = false
    }
  })
  const searching = $derived(loading || pending)

  const results = $derived.by(() => {
    let list: TemplateMeta[] = index
    if (query.trim()) {
      // show nothing until the search is done
      if (!hits) return []
      list = hits.map((id) => byId.get(id)).filter((meta): meta is TemplateMeta => !!meta)
    }
    if (category) list = list.filter((meta) => meta.category === category)
    list = filterByFacets(list, Object.fromEntries(filters.map(({ id }) => [id, choice(id)])))
    // relevance order while searching; otherwise designs in the user's language first
    if (!query.trim() && choice('language') === 'mine') list = rankByLanguage(list, locale.current)
    return list
  })

  // a new result list starts again with its first page of cards
  let shown = $derived.by(() => {
    void results
    return PAGE
  })
</script>

{#snippet categoryButton(id: string | undefined, label: string)}
  <button
    type="button"
    onclick={() => (category = id)}
    aria-pressed={category === id}
    class="rounded-lg px-3 py-1.5 text-left text-sm font-medium transition-colors {category === id
      ? 'bg-brand-50 text-brand-700'
      : 'text-ink-600 hover:bg-ink-50 hover:text-ink-900'}"
  >
    {label}
  </button>
{/snippet}

{#snippet categoryChip(id: string | undefined, label: string)}
  <button
    type="button"
    onclick={() => (category = id)}
    aria-pressed={category === id}
    class="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold {category === id
      ? 'bg-brand-600 text-on-brand'
      : 'bg-ink-100 text-ink-600'}"
  >
    {label}
  </button>
{/snippet}

<div class="gladoffice-artboard" data-theme={host.theme} style="display: contents">
  <div class="flex gap-8">
    <!-- category sidebar -->
    <aside class="hidden w-48 shrink-0 lg:block">
      <p class="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-400">
        {t('Categories')}
      </p>
      <nav class="flex flex-col gap-0.5">
        {@render categoryButton(undefined, t('All templates'))}
        {#each categories as id (id)}
          {@render categoryButton(id, categoryName(id))}
        {/each}
      </nav>
    </aside>

    <main class="min-w-0 flex-1">
      <h1 class="text-2xl font-extrabold tracking-tight text-ink-950">
        {category ? categoryName(category) : t('All templates')}
      </h1>

      <!-- search + filters -->
      <div class="mt-4 flex flex-wrap items-center gap-2">
        <div
          class="flex min-w-60 flex-1 items-center gap-2 rounded-xl border border-ink-200 px-3 focus-within:border-brand-400"
        >
          <svg
            viewBox="0 0 24 24"
            class="h-4 w-4 shrink-0 text-ink-400"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" stroke-linecap="round" />
          </svg>
          <input
            bind:value={query}
            placeholder={t('Search by name, tag or style')}
            class="w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-ink-400"
          />
          {#if query}
            <button
              type="button"
              onclick={() => (query = '')}
              class="text-ink-400 hover:text-ink-700"
              title={t('Clear')}
            >
              ✕
            </button>
          {/if}
        </div>
        {#each filters.filter(({ filter }) => filter.control === 'segmented') as { id, filter, options } (id)}
          <div class="flex rounded-xl bg-ink-100 p-0.5" role="group" aria-label={t(filter.label)}>
            {#each options as option (option.value)}
              <button
                type="button"
                onclick={() => (choices[id] = option.value)}
                aria-pressed={choice(id) === option.value}
                class="rounded-lg px-3 py-2 text-xs font-semibold {choice(id) === option.value
                  ? 'bg-surface text-ink-900 shadow-sm'
                  : 'text-ink-500'}"
              >
                {option.raw ? option.label : t(option.label)}
              </button>
            {/each}
          </div>
        {/each}
      </div>

      <!-- other filters, in the host's order, then the style menu -->
      <div class="mt-2 flex flex-wrap items-center gap-2">
        {#each filters.filter(({ filter }) => filter.control !== 'segmented') as { id, filter, options } (id)}
          {#if filter.control === 'select'}
            <select
              value={choice(id)}
              onchange={(event) => (choices[id] = event.currentTarget.value)}
              aria-label={t(filter.label)}
              title={t(filter.label)}
              class="min-w-0 max-w-full rounded-xl border border-ink-200 bg-surface px-3 py-2 text-xs font-medium text-ink-700 outline-none focus:border-brand-400"
            >
              {#each options as option (option.value)}
                <option value={option.value}>{option.raw ? option.label : t(option.label)}</option>
              {/each}
            </select>
          {:else if filter.control === 'swatches'}
            <div
              class="flex items-center gap-1 rounded-xl border border-ink-200 px-2 py-1.5"
              role="group"
              aria-label={t(filter.label)}
            >
              {#each options as option (option.value)}
                <button
                  type="button"
                  title={t(option.label)}
                  aria-label={t(option.label)}
                  aria-pressed={choice(id) === option.value}
                  onclick={() =>
                    (choices[id] = choice(id) === option.value ? filter.any : option.value)}
                  class="h-5 w-5 rounded-full border transition-transform hover:scale-110 {choice(
                    id,
                  ) === option.value
                    ? 'scale-110 ring-2 ring-brand-500 ring-offset-1'
                    : 'border-ink-200'}"
                  style:background={option.swatch}
                ></button>
              {/each}
            </div>
          {:else if filter.control === 'toggle'}
            <label
              class="flex cursor-pointer items-center gap-2 rounded-xl border border-ink-200 px-3 py-2 text-xs font-medium text-ink-700"
            >
              <input
                type="checkbox"
                checked={choice(id) !== filter.any}
                onchange={(event) =>
                  (choices[id] = event.currentTarget.checked ? options[0]!.value : filter.any)}
                class="accent-brand-600"
              />
              {t(options[0]!.label)}
            </label>
          {/if}
        {/each}
        {#if library.loadStyleNames}
          <StyleMenu
            {index}
            load={library.loadStyleNames}
            onPick={(name) => (query = withSearchTerm(query, name))}
          />
        {/if}
      </div>

      <!-- small screens: categories as chips -->
      <div class="mt-3 flex gap-1.5 overflow-x-auto pb-1 lg:hidden">
        {@render categoryChip(undefined, t('All'))}
        {#each categories as id (id)}
          {@render categoryChip(id, categoryName(id))}
        {/each}
      </div>

      <p class="mt-4 text-xs font-medium text-ink-400" data-testid="template-count">
        {searching
          ? t('Searching…')
          : results.length === 1
            ? t('1 template')
            : t('{count} templates', { count: results.length })}
      </p>

      {#if failed}
        <div role="alert" class="mt-4 text-sm text-ink-600">
          <p>{t('Could not load template')}</p>
          <button
            type="button"
            class="mt-2 rounded-lg border border-ink-200 px-3 py-2"
            onclick={() => retry++}>{t('Search')}</button
          >
        </div>
      {:else if !searching}
        {#if results.length}
          <div class="mt-3 grid grid-cols-2 items-start gap-4 sm:grid-cols-3 xl:grid-cols-4">
            {#each results.slice(0, shown) as meta (meta.id)}
              <TemplateCard {meta} {library} {onOpen} badges={view.badges} {previewActions} />
            {/each}
          </div>
          {#if shown < results.length}
            <!-- grows the grid as the user scrolls: the DOM never holds thousands of cards -->
            <div
              {@attach inView(() => (shown += PAGE), { rootMargin: '800px', repeat: true })}
              class="h-10"
              aria-hidden="true"
            ></div>
          {/if}
        {:else}
          <div class="mt-16 text-center text-ink-400">
            <p class="text-lg font-semibold text-ink-600">{t('No templates found')}</p>
            <p class="mt-1 text-sm">{t('Try a different keyword or category.')}</p>
          </div>
        {/if}
      {/if}
    </main>
  </div>
</div>
