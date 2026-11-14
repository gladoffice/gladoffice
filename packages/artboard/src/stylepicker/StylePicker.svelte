<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import {
    ArrowLeft,
    ChevronDown,
    ChevronRight,
    RotateCcw,
    Search,
    SlidersHorizontal,
    X,
  } from 'lucide'
  import Icon from '../components/ui/Icon.svelte'
  import { host } from '../components/host.svelte'
  import { t } from '../i18n'
  import { categoryId, filterCards, isFiltering, type StyleFilter } from './filter'
  import { roundPicture } from './pictures'
  import { buildStyleSearch } from './search'
  import { queryExpansion, type Lexicon } from '../search/expand'
  import { StyleLists } from './storage.svelte'
  import StyleCardView from './StyleCardView.svelte'
  import {
    type StyleAxis,
    type StyleBrowse,
    type StyleCard,
    type StyleChoice,
    type StylePickerService,
    type StyleSession,
  } from './types'
  import { gridLayout, visibleRows } from './virtual'

  /**
   * The style picker (docs/spec/editors.md, Style picker), the template gallery's Style
   * filter: Any style, recommendations, search, More styles like this, the category tree and
   * facets, Not sure?, favourites and recently used, over every style (`counts` orders them).
   * Loaded on demand; `onPick(undefined)` is Any style.
   */
  let {
    service,
    locale,
    docKind,
    current,
    lists = new StyleLists(),
    counts,
    lexicon,
    onPick,
    onClose,
  }: {
    service: StylePickerService
    locale: string
    /** the document kind recommendations are for */
    docKind: string
    /** the chosen style, marked and used for recommendations */
    current?: StyleChoice
    lists?: StyleLists
    /**
     * style id → its number of templates: each card shows its count, All styles by count.
     * Without it (the AI dock's Style button) the cards show no count.
     */
    counts?: Map<string, number>
    /**
     * the lexicon tables a query needs that were not handed over yet (the gallery's,
     * `lexiconLoader`): search also finds a style by a synonym of the query's words
     */
    lexicon?: (query: string) => Promise<Lexicon[]>
    /** a style, or undefined: Any style */
    onPick: (choice: StyleChoice | undefined) => void
    onClose: () => void
  } = $props()

  type Tab = 'recommended' | 'all' | 'favourites' | 'recent'
  const TABS: { id: Tab; label: string }[] = [
    { id: 'recommended', label: 'Recommended' },
    { id: 'all', label: 'All styles' },
    { id: 'favourites', label: 'Favorites' },
    { id: 'recent', label: 'Recently used' },
  ]

  /** one card of a list */
  interface Entry {
    key: string
    card: StyleCard
    choice: StyleChoice
    label: string
  }

  const headingId = $props.id()
  let browse = $state.raw<StyleBrowse | null>(null)
  let loadFailed = $state(false)
  let tab = $state<Tab>('all')
  let query = $state('')
  let filter = $state<StyleFilter>({})
  let expanded = $state<string | null>(null)
  let similarTo = $state.raw<StyleCard | null>(null)
  let filtersOpen = $state(false)
  let session = $state.raw<StyleSession | null>(null)
  let round = $state.raw<{ a: string; b: string } | null>(null)
  let roundNumber = $state(0)
  let sessionResult = $state.raw<string[] | null>(null)

  // favourites changed in another tab (the style site too) show here
  $effect(() => lists.watch())

  $effect(() => {
    const lang = locale
    let alive = true
    loadFailed = false
    service.browse(lang).then(
      (data) => alive && (browse = data),
      () => alive && (loadFailed = true),
    )
    return () => {
      alive = false
    }
  })

  // every style: the ones with templates first, most templates first, then the rest in
  // the catalogue's order (a stable sort keeps it)
  const count = (id: string) => counts?.get(id) ?? 0
  const cards = $derived(
    (browse?.listStyles() ?? []).slice().sort((a, b) => count(b.id) - count(a.id)),
  )
  const byId = $derived(new Map(cards.map((c) => [c.id, c])))
  const tree = $derived(browse?.categoryTree() ?? [])
  const defs = $derived(browse?.facetDefs())

  // search: the index is built on the first keystroke, from the locale's search chunk
  let search = $state.raw<((q: string) => string[]) | null>(null)
  let searchFailed = $state(false)
  let searchLocale = ''
  // the synonyms grow as queries bring their lexicon tables; `synonyms` redraws the hits
  const expansion = queryExpansion()
  let synonyms = $state(0)
  $effect(() => {
    const q = query.trim()
    if (!q || !lexicon) return
    lexicon(q).then(
      (tables) => {
        if (!tables.length) return
        for (const table of tables) expansion.extend(table)
        synonyms++
      },
      () => {}, // no synonyms: the search still answers as typed
    )
  })
  $effect(() => {
    if (!query.trim()) return
    const lang = locale
    if (search && searchLocale === lang) return
    untrack(() => {
      searchFailed = false
      searchLocale = lang
      service.searchDocs(lang).then(
        (docs) => {
          if (searchLocale === lang) search = buildStyleSearch(docs, expansion)
        },
        () => (searchFailed = true),
      )
    })
  })

  const entryOf = (card: StyleCard): Entry => ({
    key: card.id,
    card,
    choice: { id: card.id, name: card.name },
    label: card.name,
  })
  const entriesOf = (ids: string[]) =>
    ids.flatMap((id) => {
      const card = byId.get(id)
      return card ? [entryOf(card)] : []
    })

  const filtering = $derived(isFiltering(filter))
  const mode = $derived(
    session
      ? 'session'
      : similarTo
        ? 'similar'
        : query.trim()
          ? 'search'
          : filtering
            ? 'filtered'
            : 'tab',
  )

  const entries = $derived.by((): Entry[] => {
    if (!browse) return []
    if (mode === 'session') return sessionResult ? entriesOf(sessionResult) : []
    if (mode === 'similar') return entriesOf(browse.similar(similarTo!.id, 24))
    if (mode === 'search') {
      if (!search) return []
      void synonyms
      const hits = entriesOf(search(query)).map((e) => e.card)
      return filterCards(hits, filter).map(entryOf)
    }
    if (mode === 'filtered') return filterCards(cards, filter).map(entryOf)
    if (tab === 'recommended') return entriesOf(browse.recommend({ docKind, current, n: 18 }))
    if (tab === 'recent') return entriesOf(lists.recent)
    if (tab === 'favourites') return entriesOf(lists.favourites)
    return cards.map(entryOf)
  })

  const emptyText = $derived(
    mode === 'search' && !search && !searchFailed
      ? t('Searching…')
      : mode === 'tab' && tab === 'favourites'
        ? t('Star a style to keep it here.')
        : mode === 'tab' && tab === 'recent'
          ? t('Styles you choose appear here.')
          : t('No styles found'),
  )

  // ── the virtual grid
  let scroller = $state<HTMLDivElement>()
  let gridWidth = $state(0)
  let viewport = $state(0)
  let scrollTop = $state(0)
  const GAP = 12
  const layout = $derived(
    gridLayout(gridWidth, entries.length, {
      minCard: 168,
      gap: GAP,
      // the pictures, the name and the row of controls (StyleCardView)
      cardHeight: (w) => 14 + (w - 14) / 3 + 48,
    }),
  )
  const range = $derived(visibleRows(scrollTop, viewport, layout.rowHeight, layout.rows))
  const visible = $derived(entries.slice(range.start * layout.columns, range.end * layout.columns))
  // a new list starts at its top
  $effect(() => {
    void entries
    untrack(() => scroller?.scrollTo({ top: 0 }))
  })

  function pick(choice: StyleChoice) {
    lists.used(choice.id)
    onPick(choice)
  }

  /** Any style: no style filter */
  const pickAny = () => onPick(undefined)

  /** whether a card is the chosen style */
  const isCurrent = (entry: Entry) => current?.id === entry.card.id

  function setTab(next: Tab) {
    tab = next
    similarTo = null
    session = null
    query = ''
    filter = {}
  }

  function setAxis(axis: StyleAxis, value: number) {
    filter = { ...filter, temperament: { ...filter.temperament, [axis]: value } }
  }

  function startSession() {
    if (!browse) return
    similarTo = null
    query = ''
    filter = {}
    sessionResult = null
    const next = browse.startSession(Math.floor(Math.random() * 0x7fffffff))
    session = next
    roundNumber = 1
    round = next.done() ? null : next.round()
    if (!round) sessionResult = next.result(12)
  }

  function choose(side: 'a' | 'b') {
    if (!session) return
    session.choose(side)
    if (session.done()) {
      round = null
      sessionResult = session.result(12)
    } else {
      roundNumber++
      round = session.round()
    }
  }

  function closeSession() {
    session = null
    round = null
    sessionResult = null
  }

  const thumb = (name: string) => service.pictureUrl(name, { thumb: true })

  // Escape closes; the search box takes focus when the picker opens
  let panel = $state<HTMLDivElement>()
  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  $effect(() => {
    if (!panel) return
    const opener = document.activeElement as HTMLElement | null
    panel.querySelector<HTMLInputElement>('input[type="search"]')?.focus({ preventScroll: true })
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  })
</script>

{#snippet facetSelect(
  label: string,
  value: string | undefined,
  options: { id: string; name: string }[],
  set: (v: string | undefined) => void,
)}
  <label class="facet">
    {label}
    <select
      class="facet-select"
      value={value ?? ''}
      onchange={(e) => set(e.currentTarget.value || undefined)}
    >
      <option value="">{t('Any')}</option>
      {#each options as option (option.id)}
        <option value={option.id}>{option.name}</option>
      {/each}
    </select>
  </label>
{/snippet}

<div class="gladoffice-artboard" data-theme={host.theme} style="display: contents">
  <div
    role="presentation"
    class="scrim"
    onpointerdown={(e) => {
      if (e.target === e.currentTarget) onClose()
    }}
  >
    <div
      bind:this={panel}
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      tabindex="-1"
      data-style-picker
      class="artboard-pop picker"
    >
      <!-- header: title, search, Not sure?, close -->
      <div class="header">
        <h2 id={headingId} class="title">
          {t('Choose a style')}
        </h2>
        <div class="search">
          <Icon icon={Search} size={15} class="search-icon" />
          <input
            type="search"
            bind:value={query}
            oninput={() => {
              similarTo = null
              session = null
            }}
            placeholder={t('Search styles')}
            aria-label={t('Search styles')}
            class="search-input"
            style:outline="none"
          />
        </div>
        <div class="header-actions">
          <button
            type="button"
            class="filters-toggle"
            aria-expanded={filtersOpen}
            onclick={() => (filtersOpen = !filtersOpen)}
          >
            <span class="filters-label"
              ><Icon icon={SlidersHorizontal} size={14} />{t('Filters')}</span
            >
          </button>
          <button
            type="button"
            class="not-sure"
            onclick={startSession}
            disabled={!browse}
            data-not-sure
          >
            {t('Not sure?')}
          </button>
          <button type="button" onclick={onClose} class="close" aria-label={t('Close')}>
            <Icon icon={X} size={16} />
          </button>
        </div>
      </div>

      <div class="body">
        <!-- the category tree and facets -->
        <aside class="artboard-scroll filters" class:open={filtersOpen} aria-label={t('Filters')}>
          <p class="filters-heading">
            {t('Categories')}
          </p>
          <nav class="categories" data-style-categories>
            <button
              type="button"
              class="all-styles"
              class:chosen={!filter.category}
              aria-pressed={!filter.category}
              onclick={() => (filter = { ...filter, category: undefined })}
              >{t('All styles')}</button
            >
            {#each tree as group (group.id)}
              <div>
                <div class="category-row">
                  <button
                    type="button"
                    class="expand"
                    aria-label={expanded === group.id ? t('Collapse') : t('Expand')}
                    aria-expanded={expanded === group.id}
                    onclick={() => (expanded = expanded === group.id ? null : group.id)}
                  >
                    <Icon icon={expanded === group.id ? ChevronDown : ChevronRight} size={13} />
                  </button>
                  <button
                    type="button"
                    class="category"
                    class:chosen={filter.category === group.id}
                    aria-pressed={filter.category === group.id}
                    onclick={() => {
                      filter = { ...filter, category: group.id }
                      expanded = group.id
                    }}>{group.name}</button
                  >
                </div>
                {#if expanded === group.id}
                  <div class="subcategories" data-style-subcategories>
                    {#each group.children ?? [] as child (child.id)}
                      {@const id = categoryId(group.id, child.id)}
                      <button
                        type="button"
                        class="subcategory"
                        class:chosen={filter.category === id}
                        aria-pressed={filter.category === id}
                        onclick={() => (filter = { ...filter, category: id })}>{child.name}</button
                      >
                    {/each}
                  </div>
                {/if}
              </div>
            {/each}
          </nav>

          {#if defs}
            <div class="style-facets" data-style-facets>
              {@render facetSelect(
                t('Era'),
                filter.era,
                defs.era,
                (v) => (filter = { ...filter, era: v }),
              )}
              {@render facetSelect(
                t('Region'),
                filter.region?.id,
                defs.regions,
                (v) => (filter = { ...filter, region: defs.regions.find((r) => r.id === v) }),
              )}
              {@render facetSelect(
                t('Use'),
                filter.use,
                defs.uses,
                (v) => (filter = { ...filter, use: v }),
              )}
              {@render facetSelect(
                t('Complexity'),
                filter.complexity === undefined ? undefined : String(filter.complexity),
                Array.from({ length: defs.complexity[1] - defs.complexity[0] + 1 }, (_, i) => {
                  const n = defs.complexity[0] + i
                  return { id: String(n), name: t('Up to {n}', { n }) }
                }),
                (v) => (filter = { ...filter, complexity: v ? Number(v) : undefined }),
              )}
              <p class="facets-heading">
                {t('Mood')}
              </p>
              {#each defs.axes as axis (axis.id)}
                {@const value = filter.temperament?.[axis.id] ?? 0}
                <label class="axis" data-axis={axis.id}>
                  <span class="visually-hidden">{axis.name}</span>
                  <input
                    type="range"
                    min="-2"
                    max="2"
                    step="1"
                    {value}
                    aria-valuetext={value === 0
                      ? t('Any')
                      : `${value < 0 ? axis.low : axis.high} ${Math.abs(value)}`}
                    oninput={(e) => setAxis(axis.id, Number(e.currentTarget.value))}
                    class="axis-range"
                  />
                  <span class="axis-ends">
                    <span class:lean={value < 0}>{axis.low}</span>
                    <span class:lean={value > 0}>{axis.high}</span>
                  </span>
                </label>
              {/each}
              {#if filtering}
                <button type="button" class="clear-filters" onclick={() => (filter = {})}
                  >{t('Clear filters')}</button
                >
              {/if}
            </div>
          {/if}
        </aside>

        <!-- the lists -->
        <section class="lists">
          <div class="list-bar artboard-scroll">
            {#if mode !== 'similar' && mode !== 'session'}
              <!-- Any style: no style filter -->
              <button
                type="button"
                class="any-style"
                class:on={!current}
                aria-pressed={!current}
                onclick={pickAny}
                data-any-style
              >
                <Icon icon={RotateCcw} size={13} />{t('Any style')}
              </button>
              <span class="divider" aria-hidden="true"></span>
            {/if}
            {#if mode === 'similar'}
              <button type="button" class="back" onclick={() => (similarTo = null)}
                ><Icon icon={ArrowLeft} size={14} />{t('Back')}</button
              >
              <p class="list-title">
                {t('More like {name}', { name: similarTo!.name })}
              </p>
            {:else if mode === 'session'}
              <button type="button" class="back" onclick={closeSession}
                ><Icon icon={ArrowLeft} size={14} />{t('Back')}</button
              >
              <p class="list-title">
                {sessionResult ? t('Styles for you') : t('Which do you like more?')}
              </p>
            {:else if mode === 'search' || mode === 'filtered'}
              <p class="style-count" data-style-count>
                {entries.length === 1
                  ? t('1 style')
                  : t('{count} styles', { count: entries.length })}
              </p>
            {:else}
              <div role="tablist" class="tablist" aria-label={t('Styles')}>
                {#each TABS as item (item.id)}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === item.id}
                    class="tab"
                    class:on={tab === item.id}
                    onclick={() => setTab(item.id)}>{t(item.label)}</button
                  >
                {/each}
              </div>
            {/if}
          </div>

          {#if loadFailed}
            <p role="alert" class="load-error">
              {t('The styles could not be loaded.')}
            </p>
          {:else if !browse}
            <p class="loading">{t('Loading styles…')}</p>
          {:else if mode === 'session' && round}
            <!-- Not sure?: one round, two pictures -->
            <div class="style-round" data-style-round>
              <p class="round-number">
                {t('Round {n}', { n: roundNumber })}
              </p>
              <div class="round-sides">
                {#each ['a', 'b'] as const as side (side)}
                  <button
                    type="button"
                    class="round-side"
                    aria-label={side === 'a' ? t('The first image') : t('The second image')}
                    onclick={() => choose(side)}
                    data-round-side={side}
                  >
                    <span class="round-frame" style:aspect-ratio="3 / 2">
                      <img
                        crossorigin="anonymous"
                        src={thumb(roundPicture(round[side]))}
                        alt=""
                        class="round-picture"
                        style:object-fit="contain"
                      />
                    </span>
                  </button>
                {/each}
              </div>
            </div>
          {:else}
            <div
              bind:this={scroller}
              bind:clientWidth={gridWidth}
              bind:clientHeight={viewport}
              onscroll={(e) => (scrollTop = e.currentTarget.scrollTop)}
              class="artboard-scroll grid-scroll"
            >
              {#if mode === 'session' && sessionResult}
                <button type="button" class="start-again" onclick={startSession}
                  >{t('Start again')}</button
                >
              {/if}
              {#if entries.length}
                <div
                  role="list"
                  data-style-grid
                  data-total={entries.length}
                  style:padding-top="{range.start * layout.rowHeight}px"
                  style:padding-bottom="{Math.max(0, layout.rows - range.end) * layout.rowHeight}px"
                >
                  <div
                    class="style-grid"
                    style:grid-template-columns="repeat({layout.columns}, minmax(0, 1fr))"
                    style:grid-auto-rows="{layout.rowHeight - GAP}px"
                    style:gap="{GAP}px"
                  >
                    {#each visible as entry (entry.key)}
                      <div role="presentation" class="grid-cell">
                        <StyleCardView
                          card={entry.card}
                          choice={entry.choice}
                          label={entry.label}
                          url={thumb}
                          favourite={lists.isFavourite(entry.card.id)}
                          current={isCurrent(entry)}
                          count={counts ? count(entry.card.id) : undefined}
                          href={service.stylePage?.(entry.card.id, locale)}
                          onPick={pick}
                          onFavourite={() => lists.toggleFavourite(entry.card.id)}
                          onSimilar={(card) => {
                            similarTo = card
                            query = ''
                            session = null
                          }}
                        />
                      </div>
                    {/each}
                  </div>
                  <!-- each row's gap below it is in rowHeight -->
                  {#if visible.length}<div style:height="{GAP}px" aria-hidden="true"></div>{/if}
                </div>
              {:else}
                <p class="style-empty" data-style-empty>{emptyText}</p>
              {/if}
            </div>
          {/if}
        </section>
      </div>
    </div>
  </div>
</div>

<style>
  .facet {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .facet-select {
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-800);
    outline-style: none;
  }

  .facet-select:focus {
    border-color: var(--color-brand-400);
  }

  .scrim {
    position: fixed;
    inset: 0;
    z-index: 90;
    display: flex;
    align-items: stretch;
    justify-content: center;
    background-color: color-mix(in oklab, var(--color-scrim) 40%, transparent);
  }

  .picker {
    display: flex;
    height: 100%;
    width: 100%;
    max-width: 1120px;
    flex-direction: column;
    overflow: hidden;
    background-color: var(--color-surface);
    color: var(--color-ink-900);
    box-shadow: 0 25px 50px -12px var(--ab-black-25);
    outline-style: none;
  }

  @media (width >= 40rem) {
    .scrim {
      align-items: center;
      padding: 1rem;
    }

    .picker {
      height: 86vh;
      border-radius: 1rem;
    }
  }

  /* header: title, search, Filters, Not sure?, close */
  .header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 1rem;
    padding-block: 0.75rem;
  }

  .title {
    margin-right: 0.5rem;
    font-size: 1rem;
    line-height: 1.5;
    font-weight: 700;
    color: var(--color-ink-900);
  }

  .search {
    order: 9999;
    display: flex;
    min-width: 0;
    flex-basis: 100%;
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

  @media (width >= 40rem) {
    .search {
      order: 0;
      flex-basis: auto;
      flex: 1;
    }
  }

  .search :global(.search-icon) {
    flex-shrink: 0;
    color: var(--color-ink-400);
  }

  .search-input {
    width: 100%;
    min-width: 0;
    background-color: transparent;
    padding-block: 0.5rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    outline-style: none;
  }

  .search-input::placeholder {
    color: var(--color-ink-400);
  }

  .header-actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  @media (width >= 40rem) {
    .header-actions {
      margin-left: 0;
    }
  }

  .filters-toggle {
    border-radius: 0.5rem;
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (width >= 64rem) {
    .filters-toggle {
      display: none;
    }
  }

  .filters-label {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .not-sure {
    border-radius: 0.5rem;
    background-color: var(--color-brand-50);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-brand-700);
  }

  .close {
    display: flex;
    height: 2rem;
    width: 2rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .filters-toggle:hover {
      background-color: var(--color-ink-100);
    }

    .not-sure:hover {
      background-color: var(--color-brand-100);
    }

    .close:hover {
      color: var(--color-ink-700);
      background-color: var(--color-ink-100);
    }
  }

  .body {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
  }

  @media (width >= 64rem) {
    .body {
      flex-direction: row;
    }
  }

  /* the category tree and facets: a drawer below lg, a column from lg up */
  .filters {
    display: none;
    flex-shrink: 0;
    overflow-y: auto;
    border-color: var(--color-ink-100);
    padding-inline: 1rem;
    padding-block: 0.75rem;
  }

  .filters.open {
    display: block;
    max-height: 45%;
    border-bottom-style: solid;
    border-bottom-width: 1px;
  }

  @media (width >= 64rem) {
    .filters {
      display: block;
      width: 15rem;
      border-right-style: solid;
      border-right-width: 1px;
    }
  }

  .filters-heading,
  .facets-heading {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .filters-heading {
    margin-bottom: 0.375rem;
  }

  .facets-heading {
    margin-top: 0.25rem;
  }

  .categories,
  .axis {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
  }

  .all-styles,
  .category,
  .subcategory {
    border-radius: 0.5rem;
    text-align: left;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .all-styles {
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-weight: 500;
    color: var(--color-ink-600);
  }

  .category-row {
    display: flex;
    align-items: center;
  }

  .expand {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 0.25rem;
    color: var(--color-ink-400);
  }

  .category {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-inline: 0.375rem;
    padding-block: 0.375rem;
    font-weight: 500;
    color: var(--color-ink-700);
  }

  .subcategories {
    margin-left: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
  }

  .subcategory {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    color: var(--color-ink-600);
  }

  .chosen {
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  .subcategory.chosen {
    font-weight: 600;
  }

  @media (hover: hover) {
    .expand:hover,
    .all-styles:not(.chosen):hover,
    .category:not(.chosen):hover,
    .subcategory:not(.chosen):hover {
      background-color: var(--color-ink-50);
    }
  }

  .style-facets {
    margin-top: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border-width: 0;
  }

  .axis-range {
    width: 100%;
    accent-color: var(--color-brand-600);
  }

  .axis-ends {
    display: flex;
    justify-content: space-between;
    font-size: 10px;
    color: var(--color-ink-500);
  }

  .lean {
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .clear-filters {
    margin-top: 0.25rem;
    align-self: flex-start;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  /* the lists */
  .lists {
    display: flex;
    min-height: 0;
    min-width: 0;
    flex: 1;
    flex-direction: column;
  }

  .list-bar {
    display: flex;
    min-height: 2.75rem;
    align-items: center;
    gap: 0.25rem;
    overflow-x: auto;
    padding-inline: 1rem;
    padding-top: 0.5rem;
    padding-bottom: 0.25rem;
  }

  .any-style {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
    border-radius: calc(infinity * 1px);
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    white-space: nowrap;
    color: var(--color-ink-700);
  }

  .any-style.on {
    border-color: var(--color-brand-500);
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  .divider {
    margin-inline: 0.25rem;
    height: 1.25rem;
    width: 1px;
    flex-shrink: 0;
    background-color: var(--color-ink-200);
  }

  .back {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  .list-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .style-count {
    padding-inline: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-500);
  }

  .tablist {
    display: flex;
    gap: 0.25rem;
  }

  .tab {
    flex-shrink: 0;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-100);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    white-space: nowrap;
    color: var(--color-ink-600);
  }

  .tab.on {
    background-color: var(--color-ink-900);
    color: var(--color-surface);
  }

  .load-error,
  .loading {
    padding: 1.5rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-600);
  }

  .loading {
    color: var(--color-ink-400);
  }

  /* Not sure?: one round, two pictures */
  .style-round {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    padding: 1rem;
  }

  .round-number {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .round-sides {
    display: grid;
    width: 100%;
    max-width: 48rem;
    grid-template-columns: repeat(1, minmax(0, 1fr));
    gap: 1rem;
  }

  @media (width >= 40rem) {
    .round-sides {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .round-side {
    overflow: hidden;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-ink-50);
    transition-property: transform, translate, scale, rotate;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .round-side:where(:focus-visible) {
    outline-style: solid;
    outline-width: 2px;
    outline-color: var(--color-brand-500);
  }

  .round-frame,
  .round-picture {
    display: block;
  }

  .round-picture {
    height: 100%;
    width: 100%;
  }

  .grid-scroll {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    padding-inline: 1rem;
    padding-bottom: 1rem;
  }

  .start-again {
    margin-bottom: 0.75rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  .style-grid {
    display: grid;
  }

  .grid-cell {
    position: relative;
    min-width: 0;
  }

  .style-empty {
    padding-block: 3rem;
    text-align: center;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .clear-filters:hover,
    .any-style:not(.on):hover,
    .start-again:hover {
      background-color: var(--color-ink-50);
    }

    .back:hover {
      background-color: var(--color-ink-100);
    }

    .tab:not(.on):hover {
      background-color: var(--color-ink-200);
    }

    .round-side:hover {
      scale: 1.01;
      box-shadow:
        0 10px 15px -3px var(--ab-black-10),
        0 4px 6px -4px var(--ab-black-10);
    }
  }
</style>
