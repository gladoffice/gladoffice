<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. Modified by GladOffice. -->
<script lang="ts">
  import type { TemplateLibrary } from '../components/config'
  import { host } from '../components/host.svelte'
  import GalleryFrame from '@gladoffice/ui/svelte/GalleryFrame.svelte'
  import GalleryGrid from '@gladoffice/ui/svelte/GalleryGrid.svelte'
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
  import GalleryFilterRow from './GalleryFilterRow.svelte'
  import GalleryFilterChips from './GalleryFilterChips.svelte'
  import { shownSize, sizeOptions, withSize } from './sizes'
  import {
    countIds,
    groupLookChoices,
    lookChoices,
    flyThroughLookNames,
    withLooks,
    withStyle,
    withTag,
  } from './looks'
  import { authorChoices, chosenForEffort, hasEffort, modelOf, withAuthors } from './models'
  import { countUses, useChoices, withUses } from './uses'
  import type { UseNames } from '../types'
  import { GALLERY_DEFAULTS, galleryHref, type GalleryFilters } from './galleryUrl'
  import { asksForIntroduction, introductionFirst } from './introduction'
  import { isVideoCategory } from '@gladoffice/platform/video-categories'
  import { docKindFor } from '../utils/pages'
  import type { StylePickerService } from '../stylepicker/types'
  import type StylePickerView from '../stylepicker/StylePicker.svelte'

  /**
   * The full template gallery: category list, search, the host's choice of facet
   * filters (see facets.ts), the size, Style, Looks, Motion, Use and Tag filters and an endlessly growing
   * grid of cards. Templates are always shown as designed. Every filter is in `filters`, which
   * the host binds to keep them in its address (galleryUrl.ts).
   */
  let {
    library,
    onPreview,
    filters = $bindable(GALLERY_DEFAULTS),
    view = DEFAULT_TEMPLATE_VIEW,
    stylePicker,
    here,
    links = true,
    arrange,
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
    /** in an editor: the open document's size, for the size filter's This size */
    here?: { width: number; height: number }
    /** the category rail's entries are links to the gallery's addresses (not in an editor) */
    links?: boolean
    /** the order of the All view without a query (an editor's Design library interleaves) */
    arrange?: (list: TemplateMeta[]) => TemplateMeta[]
  } = $props()

  let index = $state.raw<TemplateMeta[]>([])
  const byId = $derived(new Map(index.map((tpl) => [tpl.id, tpl])))
  /** the category list: categories and parents with their children (shell.md, Category groups) */
  const tree = $derived(categoryTree(library))
  const categoryName = (id: string) => {
    const name = tree.find((entry) => entry.id === id)?.name
    return name ? name() : t(library.categoryLabel?.(id) ?? id)
  }
  /** the frame's rail and chips: parents with their children, the editor icons */
  const frameCategories = $derived(
    tree.map((entry) => ({
      id: entry.id,
      label: categoryName(entry.id),
      icon: entry.icon,
      children: entry.children?.map((id) => ({ id, label: categoryName(id) })),
    })),
  )
  const frameLabels = $derived({
    categories: t('Categories'),
    all: t('All'),
    search: t('Search by name, tag or style'),
    clear: t('Clear'),
    fold: (name: string, folded: boolean) =>
      t(folded ? 'Show {name} categories' : 'Hide {name} categories', { name }),
  })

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
  /** the query asks for the introduction film (introduction.ts) */
  let introduction = $state(false)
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
    // a query typed over reads no index (catalogSearch.ts)
    const replaced = new AbortController()
    pending = true
    void Promise.all([
      searchCatalog(library, q, lang, categories, replaced.signal),
      asksForIntroduction(library, q, lang, categories),
    ])
      .then(([ids, asked]) => {
        if (!alive) return
        introduction = asked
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
      replaced.abort()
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
    const films = filters.motions.length > 0 || !!scope?.every(isVideoCategory)
    return (query.trim() ? introduction : films) ? introductionFirst(list) : list
  })

  // ── the size, Style, Looks, Motion, Use and Tag filters (docs/spec/shell.md, Home › Templates ›
  // Gallery filters): none by default; a template matches the size, the style, any of the looks,
  // any of the motions, the tag and everything else
  const style = $derived(filters.style)
  const looks = $derived(filters.looks)
  const motions = $derived(filters.motions)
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

  // a tag matches translated tags too: the library's tags files, else its search data
  let translatedTags = $state.raw<Record<string, string[] | undefined>>({})
  let tagsPending = $state(false)
  $effect(() => {
    const tag = filters.tag
    const text = library.loadSearchResources
    const load =
      library.loadTranslatedTags ??
      (text &&
        ((id: string) =>
          text(id).then((part) =>
            Object.fromEntries(Object.entries(part.extras ?? {}).map(([k, e]) => [k, e.t])),
          )))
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
        translatedTags = Object.assign({}, ...parts)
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
  const anyMotion = $derived(withTag(matched, filters.tag, translatedTags))
  const tagged = $derived(withLooks(anyMotion, motions, 'motions'))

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

  // the model filter: the authors in scope, each model once or split by effort
  // (docs/spec/author-names.md); an address's unknown author is ignored
  const scopeAuthors = $derived([
    ...new Set(index.map((meta) => meta.author).filter((a): a is string => !!a)),
  ])
  const scopeIds = $derived(new Set([...scopeAuthors, ...scopeAuthors.map(modelOf)]))
  const authors = $derived(filters.authors.filter((author) => scopeIds.has(author)))
  // the effort button; an address that names an author with its effort opens with it pressed
  let effortPressed = $state<boolean | undefined>(undefined)
  const byEffort = $derived(effortPressed ?? authors.some(hasEffort))
  function setByEffort(on: boolean) {
    effortPressed = on
    set({ authors: chosenForEffort(index, authors, on) })
  }
  const byUse = $derived(withUses(tagged, uses, names))
  const byModel = $derived(withAuthors(byUse, authors))
  // This size with no template of the document's shape shows every size
  const size = $derived(shownSize(withLooks(withStyle(byModel, style), looks), filters.size))

  const results = $derived.by(() => {
    const list = withSize(withLooks(withStyle(byModel, style), looks), size)
    return arrange && !query.trim() && !category ? arrange(list) : list
  })
  // each filter's counts follow every other filter
  const styleCounts = $derived(countIds(withSize(withLooks(byModel, looks), size), 'styles'))
  const lookCounts = $derived(countIds(withSize(withStyle(byModel, style), size), 'looks'))
  const motionCounts = $derived(
    countIds(
      withSize(
        withLooks(withStyle(withAuthors(withUses(anyMotion, uses, names), authors), style), looks),
        size,
      ),
      'motions',
    ),
  )
  const sizeChoices = $derived(sizeOptions(withLooks(withStyle(byModel, style), looks), size, here))
  const modelOptions = $derived(
    authorChoices(withSize(withLooks(withStyle(byUse, style), looks), size), authors, byEffort),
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
  const hasMotions = $derived(index.some((meta) => meta.motions?.length))
  const hasUses = $derived(index.some((meta) => meta.uses?.length))

  // the names of the looks and the motions, one file, load when either filter first opens or an
  // address names a motion, and again for a new UI language
  let wantLookNames = $state(false)
  let lookNames = $state.raw<Record<string, string> | null>(null)
  let lookNamesFailed = $state(false)
  $effect(() => {
    const load = library.loadLookNames
    if (!(wantLookNames || motions.length) || !load) return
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
  // the fly-through kinds' looks are named by the interface, not the look files (fly-through/looks.ts)
  const allLookNames = $derived(lookNames && { ...lookNames, ...flyThroughLookNames() })
  const lookOptions = $derived(
    allLookNames
      ? groupLookChoices(lookChoices(lookCounts, allLookNames, locale.current, looks))
      : null,
  )

  const motionOptions = $derived(
    lookNames ? lookChoices(motionCounts, lookNames, locale.current, motions) : null,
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

  // a new result list starts again with its first page of cards
  let shown = $derived.by(() => {
    void results
    return PAGE
  })
</script>

<div class="gladoffice-artboard" data-theme={host.theme} style="display: contents">
  <GalleryFrame
    categories={frameCategories}
    {category}
    onChoose={(id) => set({ category: id })}
    href={links ? (id) => galleryHref({ ...filters, category: id }) : undefined}
    {query}
    onQuery={(text) => set({ query: text })}
    heading={category ? categoryName(category) : t('Template library')}
    labels={frameLabels}
    status={searching
      ? t('Searching…')
      : results.length === 1
        ? t('1 template')
        : t('{count} templates', { count: results.length })}
    statusAttrs={{ 'data-testid': 'template-count' }}
    searchAttrs={{ 'data-gallery-search': '' }}
    clearAttrs={{ 'data-command': 'gallery.Clear' }}
  >
    {#snippet filterRow()}
      <GalleryFilterRow
        {set}
        {sizeChoices}
        {size}
        {facetFilters}
        {choice}
        {setChoice}
        {scopeAuthors}
        {modelOptions}
        {authors}
        {byEffort}
        {setByEffort}
        showStyle={!!stylePicker && hasStyles}
        {style}
        onStyle={openPicker}
        showLooks={!!library.loadLookNames && hasLooks}
        {lookOptions}
        {lookNamesFailed}
        {looks}
        onLooksOpen={() => (wantLookNames = true)}
        showMotions={!!library.loadLookNames && !!(hasMotions || motions.length)}
        {motionOptions}
        {motions}
        showUses={!!library.loadUseNames && !!(hasUses || uses.length)}
        {useOptions}
        {useNamesFailed}
        {uses}
        onUsesOpen={() => (wantUseNames = true)}
      />
    {/snippet}
    {#snippet filterChips()}
      {#if style || looks.length || motions.length || uses.length || filters.tag || authors.length}
        <GalleryFilterChips
          {filters}
          {set}
          {authors}
          {style}
          {styleName}
          {looks}
          lookNames={allLookNames}
          {motions}
          {uses}
          {names}
        />
      {/if}
    {/snippet}

    {#if failed}
      <div role="alert" class="load-failed">
        <p>{t('Could not load template')}</p>
        <button type="button" class="retry" data-command="gallery.Retry" onclick={() => retry++}
          >{t('Retry')}</button
        >
      </div>
    {:else if !searching}
      {#if results.length}
        <GalleryGrid hasMore={shown < results.length} more={() => (shown += PAGE)}>
          {#each results.slice(0, shown) as meta (meta.id)}
            <TemplateCard {meta} {library} {onPreview} badges={view.badges} />
          {/each}
        </GalleryGrid>
      {:else}
        <div class="no-results">
          <p class="no-results-title">{t('No templates found')}</p>
          <p class="no-results-hint">{t('Try a different keyword or category.')}</p>
        </div>
      {/if}
    {/if}
  </GalleryFrame>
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
