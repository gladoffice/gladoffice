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
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import TemplateCard from './TemplateCard.svelte'
  import ChoiceFilter from './ChoiceFilter.svelte'
  import SizeFilter from './SizeFilter.svelte'
  import { sizeOptions, withSize } from './sizes'
  import { countIds, lookChoices, withLooks, withStyle, withTag } from './looks'
  import { authorChoices, isOldAuthor, withAuthors } from './models'
  import { countUses, searchUseChoices, useChoices, withUses } from './uses'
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
  /** parents the user folded; every parent starts open */
  let folded = $state<Record<string, boolean>>({})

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

{#snippet categoryButton(id: string | undefined, label: string, icon?: string)}
  <a
    href={galleryHref({ ...filters, category: id })}
    onclick={(event) => chooseCategory(event, id)}
    aria-current={category === id ? 'page' : undefined}
    class="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-left text-sm font-medium transition-colors {category ===
    id
      ? 'bg-brand-50 text-brand-700'
      : 'text-ink-600 hover:bg-ink-50 hover:text-ink-900'}"
  >
    <span class="min-w-0">{label}</span>{#if icon}<span
        class="inline-flex h-4 w-4 shrink-0 [&>svg]:h-4 [&>svg]:w-4"
        aria-hidden="true">{@html trustedHtml(icon)}</span
      >{/if}
  </a>
{/snippet}

{#snippet categoryChip(id: string | undefined, label: string)}
  <a
    href={galleryHref({ ...filters, category: id })}
    onclick={(event) => chooseCategory(event, id)}
    aria-current={category === id ? 'page' : undefined}
    class="shrink-0 cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold {category === id
      ? 'bg-brand-600 text-on-brand'
      : 'bg-ink-100 text-ink-600'}"
  >
    {label}
  </a>
{/snippet}

<div class="gladoffice-artboard" data-theme={host.theme} style="display: contents">
  <div class="flex gap-8">
    <!-- category sidebar -->
    <aside class="hidden w-48 shrink-0 lg:block">
      <p class="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-400">
        {t('Categories')}
      </p>
      <nav>
        <ul class="flex flex-col gap-0.5">
          <li class="flex">{@render categoryButton(undefined, t('All'))}</li>
          {#each tree as entry (entry.id)}
            {@const name = categoryName(entry.id)}
            <li>
              <div class="flex items-center">
                {@render categoryButton(entry.id, name, entry.icon)}
                {#if entry.children}
                  <button
                    type="button"
                    class="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-ink-400 hover:bg-ink-50 hover:text-ink-900"
                    aria-expanded={!folded[entry.id]}
                    aria-label={t(
                      folded[entry.id] ? 'Show {name} categories' : 'Hide {name} categories',
                      {
                        name,
                      },
                    )}
                    title={t(
                      folded[entry.id] ? 'Show {name} categories' : 'Hide {name} categories',
                      {
                        name,
                      },
                    )}
                    onclick={() => (folded[entry.id] = !folded[entry.id])}
                  >
                    <svg
                      viewBox="0 0 16 16"
                      class="h-3.5 w-3.5"
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.8"
                      stroke-linecap="round"
                    >
                      <path d="M3.5 8h9" />{#if folded[entry.id]}<path d="M8 3.5v9" />{/if}
                    </svg>
                  </button>
                {/if}
              </div>
              {#if entry.children && !folded[entry.id]}
                <ul class="ms-3 mt-0.5 flex flex-col gap-0.5 border-s border-ink-100 ps-1">
                  {#each entry.children as id (id)}
                    <li class="flex">{@render categoryButton(id, categoryName(id))}</li>
                  {/each}
                </ul>
              {/if}
            </li>
          {/each}
        </ul>
      </nav>
    </aside>

    <main class="min-w-0 flex-1">
      <h1 class="text-2xl font-extrabold tracking-tight text-ink-950">
        {category ? categoryName(category) : t('Template library')}
      </h1>

      <!-- search + filters -->
      <div class="mt-4 flex flex-wrap items-center gap-2">
        <div
          class="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-ink-200 px-3 focus-within:border-brand-400"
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
            value={query}
            oninput={(event) => set({ query: event.currentTarget.value })}
            placeholder={t('Search by name, tag or style')}
            class="min-w-0 w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-ink-400"
          />
          {#if query}
            <button
              type="button"
              onclick={() => set({ query: '' })}
              class="text-ink-400 hover:text-ink-700"
              title={t('Clear')}
            >
              ✕
            </button>
          {/if}
        </div>
      </div>

      <!-- the size, the host's facets in its order, then Made with, Style, Looks and Use -->
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <SizeFilter
          options={sizeChoices}
          bind:value={() => size, (value) => set({ size: value })}
        />
        {#each facetFilters as { id, filter, options } (id)}
          {#if filter.control === 'select'}
            <select
              value={choice(id)}
              onchange={(event) => setChoice(id, event.currentTarget.value)}
              aria-label={t(filter.label)}
              title={t(filter.label)}
              class="min-w-0 max-w-full rounded-xl border border-ink-200 bg-surface px-3 py-2 text-xs font-medium text-ink-700 outline-none focus:border-brand-400"
            >
              {#each options as option (option.value)}
                <option value={option.value}>{option.raw ? option.label : t(option.label)}</option>
              {/each}
            </select>
          {:else if filter.control === 'toggle'}
            <label
              class="flex cursor-pointer items-center gap-2 rounded-xl border border-ink-200 px-3 py-2 text-xs font-medium text-ink-700"
            >
              <input
                type="checkbox"
                checked={choice(id) !== filter.any}
                onchange={(event) =>
                  setChoice(id, event.currentTarget.checked ? options[0]!.value : filter.any)}
                class="accent-brand-600"
              />
              {t(options[0]!.label)}
            </label>
          {/if}
        {/each}
        {#if scopeAuthors.length > 1}
          {#snippet modelGroups()}
            <div class="mb-2 flex gap-1.5">
              {#each [[t('All old'), oldAuthors], [t('All new'), newAuthors]] as const as [label, group] (label)}
                <button
                  type="button"
                  disabled={!group.length}
                  aria-pressed={chosenAre(group)}
                  onclick={() => set({ authors: [...group] })}
                  class="flex-1 rounded-lg border px-2 py-1 text-xs font-semibold {chosenAre(group)
                    ? 'border-brand-400 bg-brand-50 text-brand-700'
                    : 'border-ink-200 text-ink-700 hover:bg-ink-50'}">{label}</button
                >
              {/each}
            </div>
          {/snippet}
          <ChoiceFilter
            label={t('Made with')}
            name="model"
            item="model"
            texts={{ search: t('Search models'), empty: t('No models found') }}
            choices={modelOptions}
            bind:selected={() => authors, (selected) => set({ authors: selected })}
            header={modelGroups}
          />
        {/if}
        {#if stylePicker && hasStyles}
          <button
            type="button"
            onclick={openPicker}
            aria-haspopup="dialog"
            class="flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium {style
              ? 'border-brand-400 text-brand-700'
              : 'border-ink-200 text-ink-700 hover:bg-ink-50'}"
            data-style-filter
          >
            {t('Style|design style')}
            <svg
              viewBox="0 0 24 24"
              class="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              aria-hidden="true"><path d="m6 9 6 6 6-6" stroke-linecap="round" /></svg
            >
          </button>
        {/if}
        {#if library.loadLookNames && hasLooks}
          <ChoiceFilter
            label={t('Looks')}
            name="looks"
            item="look"
            texts={{
              search: t('Search looks'),
              loading: t('Loading looks…'),
              failed: t('Could not load looks'),
              empty: t('No looks found'),
            }}
            choices={lookOptions}
            failed={lookNamesFailed}
            bind:selected={() => looks, (selected) => set({ looks: selected })}
            onOpen={() => (wantLookNames = true)}
          />
        {/if}
        {#if library.loadUseNames && (hasUses || uses.length)}
          <ChoiceFilter
            label={t('Use|what a template is for')}
            name="uses"
            item="use"
            texts={{
              search: t('Search uses'),
              loading: t('Loading uses…'),
              failed: t('Could not load uses'),
              empty: t('No uses found'),
            }}
            choices={useOptions}
            failed={useNamesFailed}
            search={searchUseChoices}
            bind:selected={() => uses, (selected) => set({ uses: selected })}
            onOpen={() => (wantUseNames = true)}
          />
        {/if}
      </div>

      {#if style || looks.length || uses.length || filters.tag || authors.length}
        <!-- the chosen tag, models, style and looks, each removable -->
        <div class="mt-2 flex flex-wrap items-center gap-1.5" data-filter-chips>
          {#snippet chip(label: string, clear: () => void, kind: string)}
            <span
              class="flex max-w-full items-center gap-1 rounded-full bg-brand-50 py-1 pr-1 pl-3 text-xs font-medium text-brand-700"
              data-filter-chip={kind}
            >
              <span class="truncate">{label}</span>
              <button
                type="button"
                onclick={clear}
                aria-label={t('Remove {name}', { name: label })}
                class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full hover:bg-brand-100"
                >✕</button
              >
            </span>
          {/snippet}
          {#if filters.tag}
            {@render chip(filters.tag, () => set({ tag: undefined }), 'tag')}
          {/if}
          {#each authors as author (author)}
            {@render chip(
              author,
              () => set({ authors: authors.filter((x) => x !== author) }),
              'model',
            )}
          {/each}
          {#if style}
            {@render chip(
              (styleName?.id === style && styleName.name) || style,
              () => set({ style: undefined }),
              'style',
            )}
          {/if}
          {#each looks as id (id)}
            {@render chip(
              lookNames?.[id] ?? id,
              () => set({ looks: looks.filter((x) => x !== id) }),
              'look',
            )}
          {/each}
          {#each uses as id (id)}
            {@render chip(
              names?.groups[id] ?? names?.uses[id]?.[0] ?? id,
              () => set({ uses: uses.filter((x) => x !== id) }),
              'use',
            )}
          {/each}
        </div>
      {/if}

      <!-- small screens: categories as chips -->
      <div class="mt-3 flex gap-1.5 overflow-x-auto pb-1 lg:hidden">
        {@render categoryChip(undefined, t('All'))}
        {#each tree as entry (entry.id)}
          {@render categoryChip(entry.id, categoryName(entry.id))}
          {#each entry.children ?? [] as id (id)}
            {@render categoryChip(id, categoryName(id))}
          {/each}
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
              <TemplateCard {meta} {library} {onPreview} badges={view.badges} />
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
