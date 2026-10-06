<script lang="ts">
  import { untrack } from 'svelte'
  import {
    catalogLanguages,
    chroma,
    hue,
    inView,
    languageName,
    locale,
    luminance,
    rankByLanguage,
    t,
    type TemplateMeta,
    type TemplateSearch,
  } from '@artboard/editor'
  import { TEMPLATE_CATEGORIES, TEMPLATE_INDEX, categoryLabel } from '@artboard/templates'
  import SiteFooter from '../components/SiteFooter.svelte'
  import SiteNav from '../components/SiteNav.svelte'
  import TemplateCard from '../components/TemplateCard.svelte'
  import { getCatalogSearch, prefetchCatalogSearch } from '../lib/catalogSearch'
  import { navigate, route } from '../lib/router.svelte'

  let { category }: { category?: string } = $props()

  type Orientation = 'all' | 'portrait' | 'landscape' | 'square'

  const ORIENTATION_LABELS: Record<Orientation, string> = {
    all: 'All',
    portrait: 'Portrait',
    landscape: 'Landscape',
    square: 'Square',
  }

  const byId = new Map(TEMPLATE_INDEX.map((tpl) => [tpl.id, tpl]))

  /** Distinct template authors (Claude models), most recent first */
  const AUTHORS = Array.from(
    new Set(TEMPLATE_INDEX.map((tpl) => tpl.author).filter((a): a is string => !!a)),
  ).sort((a, b) => b.localeCompare(a))

  const LANGUAGES = catalogLanguages(TEMPLATE_INDEX)

  const isHue = (c: string, from: number, to: number) => {
    if (chroma(c) < 0.2) return false
    const h = hue(c)
    return from < to ? h >= from && h < to : h >= from || h < to
  }

  /** Color families for the palette filter */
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

  /** the search, kept in the URL so it can be shared (typing overrides it until written back) */
  let query = $derived(route.query.get('q') ?? '')
  let orientation = $state<Orientation>('all')
  let author = $state('all')
  let lang = $state('mine')
  let color = $state<string | null>(null)
  let noPhotos = $state(false)

  $effect(() => {
    const q = query
    untrack(() => {
      const params = new URLSearchParams(route.query)
      if ((params.get('q') ?? '') === q) return
      if (q) params.set('q', q)
      else params.delete('q')
      const search = params.toString()
      navigate(`${route.path}${search ? `?${search}` : ''}`, { replace: true })
    })
  })

  // the multilingual index (several MB) loads only once the visitor searches
  let engine = $state.raw<TemplateSearch | null>(null)
  const wantsSearch = $derived(!!query.trim())
  $effect(() => {
    if (!wantsSearch) return
    let alive = true
    getCatalogSearch().then((e) => {
      if (alive) engine = e
    })
    return () => {
      alive = false
    }
  })
  const searching = $derived(wantsSearch && !engine)

  const results = $derived.by(() => {
    let list: TemplateMeta[] = TEMPLATE_INDEX
    if (query.trim()) {
      // the multilingual index loads on first search; show nothing until it is ready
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
    // relevance order while searching; otherwise designs in your language first
    if (!query.trim() && lang === 'mine') list = rankByLanguage(list, locale.current)
    return list
  })

  // a new result list starts again with its first page of cards
  let shown = $derived.by(() => {
    void results
    return PAGE
  })

  const activeCategory = $derived(TEMPLATE_CATEGORIES.find((c) => c.id === category))
</script>

{#snippet categoryLink(to: string, active: boolean, label: string)}
  <a
    href="#{to}"
    class="rounded-lg px-3 py-1.5 text-sm font-medium transition-colors {active
      ? 'bg-brand-50 text-brand-700'
      : 'text-ink-600 hover:bg-ink-50 hover:text-ink-900'}"
  >
    {label}
  </a>
{/snippet}

{#snippet chipLink(to: string, active: boolean, label: string)}
  <a
    href="#{to}"
    class="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold {active
      ? 'bg-brand-600 text-white'
      : 'bg-ink-100 text-ink-600'}"
  >
    {label}
  </a>
{/snippet}

<div class="min-h-screen bg-white">
  <SiteNav />
  <div class="mx-auto flex max-w-6xl gap-8 px-4 pt-8">
    <!-- category sidebar -->
    <aside class="hidden w-48 shrink-0 lg:block">
      <p class="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-400">
        {t('Categories')}
      </p>
      <nav class="flex flex-col gap-0.5">
        {@render categoryLink('/templates', !category, t('All templates'))}
        {#each TEMPLATE_CATEGORIES as c (c.id)}
          {@render categoryLink(
            `/templates/${c.id}`,
            category === c.id,
            categoryLabel(c.id, locale.current),
          )}
        {/each}
      </nav>
    </aside>

    <main class="min-w-0 flex-1">
      <h1 class="text-2xl font-extrabold tracking-tight text-ink-950">
        {activeCategory
          ? `${t('Templates')} · ${categoryLabel(activeCategory.id, locale.current)}`
          : t('All templates')}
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
            onfocus={prefetchCatalogSearch}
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
              class="rounded-lg px-3 py-2 text-xs font-semibold {orientation === o
                ? 'bg-white text-ink-900 shadow-sm'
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
          class="rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs font-medium text-ink-700 outline-none focus:border-brand-400"
        >
          <option value="mine">{t('My language first')}</option>
          <option value="all">{t('All languages')}</option>
          {#each LANGUAGES as { code, count } (code)}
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
              class="h-5 w-5 rounded-full border transition-transform hover:scale-110 {color === c.id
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

        {#if AUTHORS.length > 1}
          <select
            bind:value={author}
            aria-label={t('Made with')}
            title={t('Made with')}
            class="ml-auto rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs text-ink-500 outline-none focus:border-brand-400"
          >
            <option value="all">{t('Made with: any model')}</option>
            {#each AUTHORS as a (a)}
              <option value={a}>{a}</option>
            {/each}
          </select>
        {/if}
      </div>

      <!-- mobile categories -->
      <div class="mt-3 flex gap-1.5 overflow-x-auto pb-1 lg:hidden">
        {@render chipLink('/templates', !category, t('All'))}
        {#each TEMPLATE_CATEGORIES as c (c.id)}
          {@render chipLink(
            `/templates/${c.id}`,
            category === c.id,
            categoryLabel(c.id, locale.current),
          )}
        {/each}
      </div>

      <p class="mt-4 text-xs font-medium text-ink-400">
        {searching
          ? t('Searching…')
          : `${results.length} ${results.length === 1 ? t('template') : t('templates')}`}
      </p>

      {#if !searching}
        {#if results.length}
          <div class="mt-3 grid grid-cols-2 items-start gap-4 sm:grid-cols-3 xl:grid-cols-4">
            {#each results.slice(0, shown) as meta (meta.id)}
              <TemplateCard {meta} />
            {/each}
          </div>
          {#if shown < results.length}
            <!-- grows the grid as the user scrolls — the DOM never holds thousands of cards -->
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
  <SiteFooter />
</div>
