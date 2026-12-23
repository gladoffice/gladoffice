<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import { escapeIsInner } from '@gladoffice/ui/popover-dismiss'
  import { host } from '../components/host.svelte'
  import { t } from '../i18n'
  import { filterCards, isFiltering, type StyleFilter } from './filter'
  import { buildStyleSearch } from './search'
  import { queryExpansion, type Lexicon } from '../search/expand'
  import { StyleLists } from './storage.svelte'
  import StyleCardView from './StyleCardView.svelte'
  import StyleFilters from './StyleFilters.svelte'
  import StyleListBar, { type Tab } from './StyleListBar.svelte'
  import StylePickerHeader from './StylePickerHeader.svelte'
  import StyleRound from './StyleRound.svelte'
  import {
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
      // Escape in a filter's open list closes the list first (the next one the picker)
      if (e.key !== 'Escape' || isComposing(e) || escapeIsInner(e)) return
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
      onkeydown={(e) => wrapTab(e.currentTarget, e)}
      data-style-picker
      class="artboard-pop picker"
    >
      <StylePickerHeader
        {headingId}
        bind:query
        bind:filtersOpen
        ready={!!browse}
        onSearchInput={() => {
          similarTo = null
          session = null
        }}
        onNotSure={startSession}
        {onClose}
      />

      <div class="body">
        <StyleFilters {tree} {defs} bind:filter {filtering} open={filtersOpen} />

        <section class="lists">
          <StyleListBar
            {mode}
            anyStyle={!current}
            onAny={pickAny}
            similarName={similarTo?.name}
            onBackSimilar={() => (similarTo = null)}
            onCloseSession={closeSession}
            sessionDone={!!sessionResult}
            count={entries.length}
            {tab}
            onTab={setTab}
          />

          {#if loadFailed}
            <p role="alert" class="load-error">
              {t('The styles could not be loaded.')}
            </p>
          {:else if !browse}
            <p class="loading">{t('Loading styles…')}</p>
          {:else if mode === 'session' && round}
            <StyleRound {round} {roundNumber} {thumb} onChoose={choose} />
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

  .lists {
    display: flex;
    min-height: 0;
    min-width: 0;
    flex: 1;
    flex-direction: column;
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
    .start-again:hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
