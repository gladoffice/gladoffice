<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts">
  import type { TemplateLibrary } from '../components/config'
  import { host } from '../components/host.svelte'
  import { inView } from '@gladoffice/ui/in-view'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { locale, t } from '../i18n'
  import type { TemplateMeta } from '../types'
  import { rankByLanguage } from '../utils/lang'
  import {
    DEFAULT_TEMPLATE_VIEW,
    TEMPLATE_FACETS,
    filterByFacets,
    type TemplateView,
  } from './facets'
  import {
    catalogCategories,
    categoryScope,
    categoryTree,
    lexiconLoader,
    loadCatalog,
    searchCatalog,
  } from './catalogSearch'
  import TemplateCard from './TemplateCard.svelte'
  import GallerySidebar from './GallerySidebar.svelte'
  import GalleryFilterRow from './GalleryFilterRow.svelte'
  import GalleryFilterChips from './GalleryFilterChips.svelte'
  import { sizeOptions, withSize } from './sizes'
  import { countIds, lookChoices, withLooks, withStyle, withTag } from './looks'
  import { authorChoices, isOldAuthor, withAuthors } from './models'
  import { countUses, useChoices, withUses } from './uses'
  import type { UseNames } from '../types'
  import { GALLERY_DEFAULTS, galleryHref, type GalleryFilters } from './galleryUrl'
  import { docKindFor } from '../utils/pages'
  import type { StylePickerService } from '../stylepicker/types'
  import type StylePickerView from '../stylepicker/StylePicker.svelte'

  /**
   * The full template gallery: category list, search, the host's choice of facet
   * filters (see facets.ts), the size, Style, Looks, Use and Tag filters and an endlessly growing
   * grid of cards. Templates are always shown as designed. Every filter is in `filters`, which
   * the host binds to keep them in its address (galleryUrl.ts).
   */
  let {
    library,
    onPreview,
    filters = $bindable(GALLERY_DEFAULTS),
    view = DEFAULT_TEMPLATE_VIEW,
    stylePicker,
  }: {
    library: TemplateLibrary
    /** show a template's preview (a card was chosen; the host decides how) */
    onPreview: (meta: TemplateMeta) => void
    /** the category, search text and every other filter (bind it to keep them in the address) */
    filters?: GalleryFilters
    /** which facets filter the gallery and badge the cards */
    view?: TemplateView
    /** the style picker's data: with it the gallery has a Style filter */
    stylePicker?: StylePickerService
  } = $props()

  let index = $state.raw<TemplateMeta[]>([])
  const byId = $derived(new Map(index.map((tpl) => [tpl.id, tpl])))
  /** the category list: categories and parents with their children (shell.md, Category groups) */
  const tree = $derived(categoryTree(library))
  const categoryName = (id: string) => {
    const name = tree.find((entry) => entry.id === id)?.name
    return name ? name() : t(library.categoryLabel?.(id) ?? id)
  }

  const PAGE = 48

  const category = $derived(filters.category)
  /** the categories the chosen entry keeps: a parent's children, or the one */
  const scope = $derived(category ? categoryScope(library, category) : undefined)
  const query = $derived(filters.query)
  const set = (patch: Partial<GalleryFilters>) => (filters = { ...filters, ...patch })

  /** The facets this host shows, with their choices for the current catalogue */
  const facetFilters = $derived(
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
  // each facet starts at its "no filter" choice; the language is in `filters`
  const FIELDS: Record<string, 'language'> = {
    language: 'language',
  }
  let choices = $state<Record<string, string>>({})
  /** a facet's choice; one its control does not offer (an address's unknown value) is none */
  const choice = (id: string) => {
    const any = TEMPLATE_FACETS[id]?.filter?.any ?? ''
    const value = (FIELDS[id] ? filters[FIELDS[id]] : choices[id]) ?? any
    const shown = facetFilters.find((facet) => facet.id === id)
    return !shown || shown.options.some((option) => option.value === value) ? value : any
  }
  const setChoice = (id: string, value: string) => {
    if (FIELDS[id]) set({ [FIELDS[id]]: value })
    else choices[id] = value
  }

  let loading = $state(true)
  let failed = $state(false)
  let retry = $state(0)
  $effect(() => {
    const categories = scope
    void retry
    let alive = true
    loading = true
    failed = false
    void loadCatalog(library, categories)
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
    const categories = scope
    const lang = locale.current
    void retry
    hits = null
    if (!q) {
      pending = false
      return
    }
    let alive = true
    pending = true
    void searchCatalog(library, q, lang, categories)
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

  /** the templates the query, category and facets keep, before the size, Style and Looks filters */
  const matched = $derived.by(() => {
    let list: TemplateMeta[] = index
    if (query.trim()) {
      // show nothing until the search is done
      if (!hits) return []
      list = hits.map((id) => byId.get(id)).filter((meta): meta is TemplateMeta => !!meta)
    }
    if (scope) list = list.filter((meta) => scope.includes(meta.category))
    // the language order applies from an address too, without a control
    const ids = new Set([...facetFilters.map(({ id }) => id), 'language'])
    list = filterByFacets(list, Object.fromEntries([...ids].map((id) => [id, choice(id)])))
    // relevance order while searching; otherwise designs in the user's language first
    if (!query.trim() && choice('language') === 'mine') list = rankByLanguage(list, locale.current)
    return list
  })

  // ── the size, Style, Looks, Use and Tag filters (docs/spec/shell.md, Home › Templates › Gallery
  // filters): none by default; a template matches the size, the style, any of the looks, the
  // tag and everything else
  const style = $derived(filters.style)
  const looks = $derived(filters.looks)
  const size = $derived(filters.size)
  /** the chosen style's name, from the picker or looked up for an address's style */
  let styleName = $state<{ id: string; name?: string }>()
  $effect(() => {
    const id = style
    const lang = locale.current
    if (!id || !stylePicker || styleName?.id === id) return
    let alive = true
    void stylePicker
      .browse(lang)
      .then((browse) => {
        const name = browse.listStyles().find((card) => card.id === id)?.name
        if (alive && name) styleName = { id, name }
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  })

  // a tag matches translated tags too, which the categories' search data carries
  let translatedTags = $state.raw<Record<string, string[] | undefined>>({})
  let tagsPending = $state(false)
  $effect(() => {
    const tag = filters.tag
    const load = library.loadSearchResources
    const categories = scope ?? catalogCategories(library)
    void retry
    if (!tag || !load) {
      tagsPending = false
      return
    }
    let alive = true
    tagsPending = true
    void Promise.all(categories.map((id) => load(id)))
      .then((parts) => {
        if (!alive) return
        const tags: Record<string, string[] | undefined> = {}
        for (const part of parts)
          for (const [id, extra] of Object.entries(part.extras ?? {})) tags[id] = extra.t
        translatedTags = tags
        tagsPending = false
      })
      .catch(() => {
        if (!alive) return
        failed = true
        tagsPending = false
      })
    return () => {
      alive = false
    }
  })
  const tagged = $derived(withTag(matched, filters.tag, translatedTags))

  // the use names load when the Use filter first opens or an address names a use, and again
  // for a new UI language; ids the vocabulary does not know are ignored
  let wantUseNames = $state(false)
  let names = $state.raw<UseNames | null>(null)
  let useNamesFailed = $state(false)
  $effect(() => {
    const load = library.loadUseNames
    if (!(wantUseNames || filters.uses.length) || !load) return
    const lang = locale.current
    let alive = true
    useNamesFailed = false
    load(lang).then(
      (loaded) => alive && (names = loaded),
      () => alive && (useNamesFailed = true),
    )
    return () => {
      alive = false
    }
  })
  const uses = $derived.by(() => {
    const known = names
    return known
      ? filters.uses.filter((id) => id in known.uses || id in known.groups)
      : filters.uses
  })
  const usesPending = $derived(
    !!filters.uses.length && !!library.loadUseNames && !names && !useNamesFailed,
  )
  const searching = $derived(loading || pending || tagsPending || usesPending)

  // the model filter: the authors in scope; an address's unknown author is ignored
  const scopeAuthors = $derived([
    ...new Set(index.map((meta) => meta.author).filter((a): a is string => !!a)),
  ])
  const authors = $derived(filters.authors.filter((author) => scopeAuthors.includes(author)))
  const oldAuthors = $derived(scopeAuthors.filter(isOldAuthor).sort())
  const newAuthors = $derived(scopeAuthors.filter((author) => !isOldAuthor(author)).sort())
  const chosenAre = (group: string[]) =>
    group.length > 0 && [...authors].sort().join('\n') === group.join('\n')
  const byUse = $derived(withUses(tagged, uses, names))
  const byModel = $derived(withAuthors(byUse, authors))

  const results = $derived(withSize(withLooks(withStyle(byModel, style), looks), size))
  // each filter's counts follow every other filter
  const styleCounts = $derived(countIds(withSize(withLooks(byModel, looks), size), 'styles'))
  const lookCounts = $derived(countIds(withSize(withStyle(byModel, style), size), 'looks'))
  const sizeChoices = $derived(sizeOptions(withLooks(withStyle(byModel, style), looks), size))
  const modelOptions = $derived(
    authorChoices(withSize(withLooks(withStyle(byUse, style), looks), size), authors),
  )
  const useOptions = $derived(
    names
      ? useChoices(
          countUses(
            withSize(withLooks(withStyle(withAuthors(tagged, authors), style), looks), size),
            names,
          ),
          names,
          locale.current,
          uses,
        )
      : null,
  )
  const hasStyles = $derived(index.some((meta) => meta.styles?.length))
  const hasLooks = $derived(index.some((meta) => meta.looks?.length))
  const hasUses = $derived(index.some((meta) => meta.uses?.length))

  // the look names load when the filter first opens, and again for a new UI language
  let wantLookNames = $state(false)
  let lookNames = $state.raw<Record<string, string> | null>(null)
  let lookNamesFailed = $state(false)
  $effect(() => {
    const load = library.loadLookNames
    if (!wantLookNames || !load) return
    const lang = locale.current
    let alive = true
    lookNamesFailed = false
    load(lang).then(
      (loaded) => alive && (lookNames = loaded),
      () => alive && (lookNamesFailed = true),
    )
    return () => {
      alive = false
    }
  })
  const lookOptions = $derived(
    lookNames ? lookChoices(lookCounts, lookNames, locale.current, looks) : null,
  )

  // the style picker in filter mode, loaded on demand
  let Picker = $state.raw<typeof StylePickerView | null>(null)
  let pickerOpen = $state(false)
  // the picker searches with the template search's lexicon too (editors.md, Style picker)
  const pickerLexicon = $derived(lexiconLoader(library, () => locale.current))
  async function openPicker() {
    try {
      Picker ??= (await import('../stylepicker/StylePicker.svelte')).default
      pickerOpen = true
    } catch {
      failed = true
    }
  }

  /** a category link: a plain click chooses it in place, any other is the browser's */
  function chooseCategory(event: MouseEvent, id: string | undefined) {
    if (!plainClick(event)) return
    event.preventDefault()
    set({ category: id })
  }

  // a new result list starts again with its first page of cards
  let shown = $derived.by(() => {
    void results
    return PAGE
  })
</script>

{#snippet categoryChip(id: string | undefined, label: string)}
  <a
    href={galleryHref({ ...filters, category: id })}
    onclick={(event) => chooseCategory(event, id)}
    aria-current={category === id ? 'page' : undefined}
    class="category-chip"
    class:current={category === id}
  >
    {label}
  </a>
{/snippet}

<div class="gladoffice-artboard" data-theme={host.theme} style="display: contents">
  <div class="gallery">
    <GallerySidebar {tree} {categoryName} {category} {filters} onChoose={chooseCategory} />

    <main class="results">
      <h1 class="title">
        {category ? categoryName(category) : t('Template library')}
      </h1>

      <!-- search + filters -->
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
            value={query}
            oninput={(event) => set({ query: event.currentTarget.value })}
            placeholder={t('Search by name, tag or style')}
            class="search-input"
            data-gallery-search
          />
          {#if query}
            <button
              type="button"
              onclick={() => set({ query: '' })}
              class="search-clear"
              data-command="gallery.Clear"
              title={t('Clear')}
            >
              ✕
            </button>
          {/if}
        </div>
      </div>

      <GalleryFilterRow
        {set}
        {sizeChoices}
        {size}
        {facetFilters}
        {choice}
        {setChoice}
        {scopeAuthors}
        {oldAuthors}
        {newAuthors}
        {chosenAre}
        {modelOptions}
        {authors}
        showStyle={!!stylePicker && hasStyles}
        {style}
        onStyle={openPicker}
        showLooks={!!library.loadLookNames && hasLooks}
        {lookOptions}
        {lookNamesFailed}
        {looks}
        onLooksOpen={() => (wantLookNames = true)}
        showUses={!!library.loadUseNames && !!(hasUses || uses.length)}
        {useOptions}
        {useNamesFailed}
        {uses}
        onUsesOpen={() => (wantUseNames = true)}
      />

      {#if style || looks.length || uses.length || filters.tag || authors.length}
        <GalleryFilterChips
          {filters}
          {set}
          {authors}
          {style}
          {styleName}
          {looks}
          {lookNames}
          {uses}
          {names}
        />
      {/if}

      <!-- small screens: categories as chips -->
      <div class="category-chips" data-category-chips>
        {@render categoryChip(undefined, t('All'))}
        {#each tree as entry (entry.id)}
          {@render categoryChip(entry.id, categoryName(entry.id))}
          {#each entry.children ?? [] as id (id)}
            {@render categoryChip(id, categoryName(id))}
          {/each}
        {/each}
      </div>

      <p class="template-count" data-testid="template-count">
        {searching
          ? t('Searching…')
          : results.length === 1
            ? t('1 template')
            : t('{count} templates', { count: results.length })}
      </p>

      {#if failed}
        <div role="alert" class="load-failed">
          <p>{t('Could not load template')}</p>
          <button type="button" class="retry" data-command="gallery.Retry" onclick={() => retry++}
            >{t('Retry')}</button
          >
        </div>
      {:else if !searching}
        {#if results.length}
          <div class="card-grid">
            {#each results.slice(0, shown) as meta (meta.id)}
              <TemplateCard {meta} {library} {onPreview} badges={view.badges} />
            {/each}
          </div>
          {#if shown < results.length}
            <!-- grows the grid as the user scrolls: the DOM never holds thousands of cards -->
            <div
              {@attach inView(() => (shown += PAGE), { rootMargin: '800px', repeat: true })}
              class="more"
              aria-hidden="true"
            ></div>
          {/if}
        {:else}
          <div class="no-results">
            <p class="no-results-title">{t('No templates found')}</p>
            <p class="no-results-hint">{t('Try a different keyword or category.')}</p>
          </div>
        {/if}
      {/if}
    </main>
  </div>
  {#if pickerOpen && Picker && stylePicker}
    <Picker
      service={stylePicker}
      locale={locale.current}
      docKind={docKindFor(scope?.[0] ?? '')}
      current={style
        ? { id: style, name: styleName?.id === style ? styleName.name : undefined }
        : undefined}
      counts={styleCounts}
      lexicon={pickerLexicon}
      onPick={(choice) => {
        styleName = choice
        set({ style: choice?.id })
        pickerOpen = false
      }}
      onClose={() => (pickerOpen = false)}
    />
  {/if}
</div>

<style>
  .category-chip {
    flex-shrink: 0;
    cursor: pointer;
    border-radius: calc(infinity * 1px);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    background-color: var(--color-ink-100);
    color: var(--color-ink-600);
  }

  .category-chip.current {
    background-color: var(--color-brand-600);
    color: var(--color-on-brand);
  }

  .gallery {
    display: flex;
    gap: 2rem;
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
    color: var(--color-ink-950);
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
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
  }

  .search:focus-within {
    border-color: var(--color-brand-400);
  }

  .search-icon {
    height: 1rem;
    width: 1rem;
    flex-shrink: 0;
    color: var(--color-ink-400);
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
    color: var(--color-ink-400);
  }

  .search-clear {
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .search-clear:hover {
      color: var(--color-ink-700);
    }
  }

  .category-chips {
    margin-top: 0.75rem;
    display: flex;
    gap: 0.375rem;
    overflow-x: auto;
    padding-bottom: 0.25rem;
  }

  @media (width >= 64rem) {
    .category-chips {
      display: none;
    }
  }

  .template-count {
    margin-top: 1rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-400);
  }

  .load-failed {
    margin-top: 1rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-600);
  }

  .retry {
    margin-top: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
  }

  .card-grid {
    margin-top: 0.75rem;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: flex-start;
    gap: 1rem;
  }

  @media (width >= 40rem) {
    .card-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (width >= 80rem) {
    .card-grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  .more {
    height: 2.5rem;
  }

  .no-results {
    margin-top: 4rem;
    text-align: center;
    color: var(--color-ink-400);
  }

  .no-results-title {
    font-size: 1.125rem;
    line-height: calc(1.75 / 1.125);
    font-weight: 600;
    color: var(--color-ink-600);
  }

  .no-results-hint {
    margin-top: 0.25rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
  }
</style>
