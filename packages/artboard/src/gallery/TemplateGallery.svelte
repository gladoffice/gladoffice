<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { TemplateLibrary } from '../components/config'
  import { host } from '../components/host.svelte'
  import { inView } from '../components/inView'
  import { locale, t } from '../i18n'
  import type { TemplateMeta } from '../types'
  import type { TemplateSearch } from '../search/templateSearch'
  import { chroma, hue, luminance } from '../utils/color'
  import { catalogLanguages, languageName, rankByLanguage } from '../utils/lang'
  import { getCatalogSearch, prefetchCatalogSearch } from './catalogSearch'
  import TemplateCard from './TemplateCard.svelte'

  /**
   * The full template gallery: category list, search, orientation / language / color /
   * photo / author filters and an endlessly growing grid of cards.
   */
  let {
    library,
    onOpen,
    category = $bindable(),
    query = $bindable(''),
  }: {
    library: TemplateLibrary
    /** open the template as a new design (the host decides how) */
    onOpen: (meta: TemplateMeta) => void | Promise<void>
    /** category id to show; undefined shows every template */
    category?: string
    /** search text (bind it to keep it in the host's URL) */
    query?: string
  } = $props()

  type Orientation = 'all' | 'portrait' | 'landscape' | 'square'

  const ORIENTATION_LABELS: Record<Orientation, string> = {
    all: 'All',
    portrait: 'Portrait',
    landscape: 'Landscape',
    square: 'Square',
  }

  const index = $derived(library.index)
  const byId = $derived(new Map(index.map((tpl) => [tpl.id, tpl])))
  const categories = $derived(library.categories ?? [...new Set(index.map((tpl) => tpl.category))])
  const categoryName = (id: string) => t(library.categoryLabel?.(id) ?? id)

  /** Distinct template authors, most recent first */
  const authors = $derived(
    Array.from(new Set(index.map((tpl) => tpl.author).filter((a): a is string => !!a))).sort(
      (a, b) => b.localeCompare(a),
    ),
  )

  const languages = $derived(catalogLanguages(index))

  const isHue = (c: string, from: number, to: number) => {
    if (chroma(c) < 0.2) return false
    const h = hue(c)
    return from < to ? h >= from && h < to : h >= from || h < to
  }

  /** Color families for the palette filter (swatches show template colors, not chrome) */
  const COLOR_FILTERS: {
    id: string
    label: string
    swatch: string
    test: (c: string) => boolean
  }[] = [
    { id: 'red', label: 'Red', swatch: '#e5383b', test: (c) => isHue(c, 345, 15) },
    { id: 'orange', label: 'Orange', swatch: '#f77f00', test: (c) => isHue(c, 15, 42) },
    { id: 'yellow', label: 'Yellow', swatch: '#fcbf49', test: (c) => isHue(c, 42, 68) },
    { id: 'green', label: 'Green', swatch: '#2a9d8f', test: (c) => isHue(c, 68, 165) },
    { id: 'teal', label: 'Teal', swatch: '#00b4d8', test: (c) => isHue(c, 165, 200) },
    { id: 'blue', label: 'Blue', swatch: '#3a86ff', test: (c) => isHue(c, 200, 250) },
    { id: 'purple', label: 'Purple', swatch: '#8338ec', test: (c) => isHue(c, 250, 290) },
    { id: 'pink', label: 'Pink', swatch: '#ff5d8f', test: (c) => isHue(c, 290, 345) },
    {
      id: 'black',
      label: 'Black',
      swatch: '#111318',
      test: (c) => luminance(c) < 0.16 && chroma(c) < 0.2,
    },
    {
      id: 'white',
      label: 'White',
      swatch: '#ffffff',
      test: (c) => luminance(c) > 0.9 && chroma(c) < 0.12,
    },
  ]

  const PAGE = 48

  function orientationOf(meta: TemplateMeta): Orientation {
    const r = meta.width / meta.height
    if (r > 1.05) return 'landscape'
    if (r < 0.95) return 'portrait'
    return 'square'
  }

  let orientation = $state<Orientation>('all')
  let author = $state('all')
  let lang = $state('mine')
  let color = $state<string | null>(null)
  let noPhotos = $state(false)

  // the multilingual index (several MB) loads only once the user searches
  let engine = $state.raw<TemplateSearch | null>(null)
  const wantsSearch = $derived(!!query.trim())
  $effect(() => {
    if (!wantsSearch) return
    let alive = true
    void getCatalogSearch(library).then((e) => {
      if (alive) engine = e
    })
    return () => {
      alive = false
    }
  })
  const searching = $derived(wantsSearch && !engine)

  const results = $derived.by(() => {
    let list: TemplateMeta[] = index
    if (query.trim()) {
      // show nothing until the search engine is ready
      if (!engine) return []
      list = engine
        .search(query)
        .map((id) => byId.get(id))
        .filter((meta): meta is TemplateMeta => !!meta)
    }
    if (category) list = list.filter((meta) => meta.category === category)
    if (orientation !== 'all') list = list.filter((meta) => orientationOf(meta) === orientation)
    if (author !== 'all') list = list.filter((meta) => meta.author === author)
    if (lang !== 'mine' && lang !== 'all') list = list.filter((meta) => meta.lang === lang)
    if (color) {
      const f = COLOR_FILTERS.find((c) => c.id === color)!
      list = list.filter((meta) => meta.palette.some(f.test))
    }
    if (noPhotos) list = list.filter((meta) => !meta.photos)
    // relevance order while searching; otherwise designs in the user's language first
    if (!query.trim() && lang === 'mine') list = rankByLanguage(list, locale.current)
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
      ? 'bg-brand-600 text-white'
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
            onfocus={() => prefetchCatalogSearch(library)}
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
        <div class="flex rounded-xl bg-ink-100 p-0.5">
          {#each ['all', 'portrait', 'landscape', 'square'] as const as o (o)}
            <button
              type="button"
              onclick={() => (orientation = o)}
              aria-pressed={orientation === o}
              class="rounded-lg px-3 py-2 text-xs font-semibold {orientation === o
                ? 'bg-surface text-ink-900 shadow-sm'
                : 'text-ink-500'}"
            >
              {t(ORIENTATION_LABELS[o])}
            </button>
          {/each}
        </div>
      </div>

      <!-- secondary filters -->
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <select
          bind:value={lang}
          aria-label={t('Language of the design')}
          class="rounded-xl border border-ink-200 bg-surface px-3 py-2 text-xs font-medium text-ink-700 outline-none focus:border-brand-400"
        >
          <option value="mine">{t('My language first')}</option>
          <option value="all">{t('All languages')}</option>
          {#each languages as { code, count } (code)}
            <option value={code}>{languageName(code, locale.current)} ({count})</option>
          {/each}
        </select>

        <div
          class="flex items-center gap-1 rounded-xl border border-ink-200 px-2 py-1.5"
          role="group"
          aria-label={t('Color')}
        >
          {#each COLOR_FILTERS as c (c.id)}
            <button
              type="button"
              title={t(c.label)}
              aria-label={t(c.label)}
              aria-pressed={color === c.id}
              onclick={() => (color = color === c.id ? null : c.id)}
              class="h-5 w-5 rounded-full border transition-transform hover:scale-110 {color ===
              c.id
                ? 'scale-110 ring-2 ring-brand-500 ring-offset-1'
                : 'border-ink-200'}"
              style:background={c.swatch}
            ></button>
          {/each}
        </div>

        <label
          class="flex cursor-pointer items-center gap-2 rounded-xl border border-ink-200 px-3 py-2 text-xs font-medium text-ink-700"
        >
          <input type="checkbox" bind:checked={noPhotos} class="accent-brand-600" />
          {t('No photos needed')}
        </label>

        {#if authors.length > 1}
          <select
            bind:value={author}
            aria-label={t('Made with')}
            title={t('Made with')}
            class="ml-auto rounded-xl border border-ink-200 bg-surface px-3 py-2 text-xs text-ink-500 outline-none focus:border-brand-400"
          >
            <option value="all">{t('Made with: any model')}</option>
            {#each authors as a (a)}
              <option value={a}>{a}</option>
            {/each}
          </select>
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

      {#if !searching}
        {#if results.length}
          <div class="mt-3 grid grid-cols-2 items-start gap-4 sm:grid-cols-3 xl:grid-cols-4">
            {#each results.slice(0, shown) as meta (meta.id)}
              <TemplateCard {meta} {library} {onOpen} />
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
