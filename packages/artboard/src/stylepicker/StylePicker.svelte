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
  import OverlayHost from '../components/OverlayHost.svelte'
  import { errorToast, toast } from '../components/overlays.svelte'
  import Icon from '../components/ui/Icon.svelte'
  import { host } from '../components/host.svelte'
  import { t } from '../i18n'
  import { categoryId, filterCards, isFiltering, type StyleFilter } from './filter'
  import { roundPicture } from './pictures'
  import { buildStyleSearch } from './search'
  import { StyleLists } from './storage.svelte'
  import StyleCardView from './StyleCardView.svelte'
  import StyleLightbox from './StyleLightbox.svelte'
  import {
    type StyleAxis,
    type StyleBrowse,
    type StyleCard,
    type StyleChoice,
    type StylePickerService,
    type StylePromptKind,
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
    promptKind,
    current,
    lists = new StyleLists(),
    counts,
    onPick,
    onClose,
  }: {
    service: StylePickerService
    locale: string
    /** the document kind recommendations are for */
    docKind: string
    /** the gallery category mapped to the prompt format, when it has one */
    promptKind?: StylePromptKind
    /** the chosen style, marked and used for recommendations */
    current?: StyleChoice
    lists?: StyleLists
    /**
     * style id → its number of templates: only those styles are listed, each with its
     * count, All styles by count
     */
    counts: Map<string, number>
    /** a style, or undefined: Any style */
    onPick: (choice: StyleChoice | undefined) => void
    onClose: () => void
  } = $props()

  let copying = $state(false)
  async function copyPrompt(style: string) {
    copying = true
    try {
      let text: string
      try {
        text = await service.prompt(style, {
          lang: locale,
          purpose: 'user',
          ...(promptKind ? { kind: promptKind } : {}),
        })
      } catch (error) {
        errorToast(t('The prompt could not be loaded. Try again.'), error)
        return
      }
      try {
        await navigator.clipboard.writeText(text)
        toast(t('Copied — paste it anywhere'))
      } catch {
        toast(t('Could not copy. Allow clipboard access and try again.'))
      }
    } finally {
      copying = false
    }
  }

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
  /** the lightbox: a card's pictures from one of them */
  let zoom = $state.raw<{ entry: Entry; index: number } | null>(null)

  // ── descriptions (stylepick.md 7.2): the card last under the pointer or focus, at first the
  // chosen style; the last text stays while the next loads, so the grid does not jump
  const descriptionId = `${headingId}-description`
  let hovered = $state<string | null>(null)
  const describedId = $derived(hovered ?? current?.id ?? null)
  let description = $state.raw<{ id: string; text: string } | null>(null)
  $effect(() => {
    const id = describedId
    const lang = locale
    const load = service.description
    if (!id || !load) return void (description = null)
    let alive = true
    load.call(service, id, lang).then(
      (text) => alive && (description = text ? { id, text } : null),
      () => alive && (description = null),
    )
    return () => {
      alive = false
    }
  })
  let zoomText = $state<string | undefined>(undefined)
  $effect(() => {
    const id = zoom?.entry.card.id
    const lang = locale
    zoomText = undefined
    if (!id || !service.description) return
    let alive = true
    service.description(id, lang).then(
      (text) => alive && (zoomText = text),
      () => {},
    )
    return () => {
      alive = false
    }
  })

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
  const count = (id: string) => counts.get(id) ?? 0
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
  $effect(() => {
    if (!query.trim()) return
    const lang = locale
    if (search && searchLocale === lang) return
    untrack(() => {
      searchFailed = false
      searchLocale = lang
      service.searchDocs(lang).then(
        (docs) => {
          if (searchLocale === lang) search = buildStyleSearch(docs)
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
      cardHeight: (w) => 14 + (w - 14) / 3 + 56,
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
      // the lightbox closes itself first
      if (e.key !== 'Escape' || zoom) return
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
  <label class="flex flex-col gap-1 text-[11px] font-semibold text-ink-500">
    {label}
    <select
      class="rounded-lg border border-ink-200 bg-surface px-2 py-1.5 text-xs font-medium text-ink-800 outline-none focus:border-brand-400"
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
    class="fixed inset-0 z-[90] flex items-stretch justify-center bg-scrim/40 sm:items-center sm:p-4"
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
      class="artboard-pop flex h-full w-full max-w-[1120px] flex-col overflow-hidden bg-surface text-ink-900 shadow-2xl outline-none sm:h-[86vh] sm:rounded-2xl"
    >
      <!-- header: title, search, Not sure?, close -->
      <div class="flex flex-wrap items-center gap-2 border-b border-ink-100 px-4 py-3">
        <h2 id={headingId} class="mr-2 text-base font-bold text-ink-900">
          {t('Choose a style')}
        </h2>
        <div
          class="order-last flex min-w-0 basis-full items-center gap-2 rounded-xl border border-ink-200 px-3 focus-within:border-brand-400 sm:order-none sm:basis-auto sm:flex-1"
        >
          <Icon icon={Search} size={15} class="shrink-0 text-ink-400" />
          <input
            type="search"
            bind:value={query}
            oninput={() => {
              similarTo = null
              session = null
            }}
            placeholder={t('Search styles')}
            aria-label={t('Search styles')}
            class="w-full min-w-0 bg-transparent py-2 text-sm outline-none placeholder:text-ink-400"
            style:outline="none"
          />
        </div>
        <div class="ml-auto flex items-center gap-1 sm:ml-0">
          <button
            type="button"
            class="rounded-lg px-3 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-100 lg:hidden"
            aria-expanded={filtersOpen}
            onclick={() => (filtersOpen = !filtersOpen)}
          >
            <span class="flex items-center gap-1.5"
              ><Icon icon={SlidersHorizontal} size={14} />{t('Filters')}</span
            >
          </button>
          <button
            type="button"
            class="rounded-lg bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-100"
            onclick={startSession}
            disabled={!browse}
            data-not-sure
          >
            {t('Not sure?')}
          </button>
          <button
            type="button"
            onclick={onClose}
            class="flex h-8 w-8 items-center justify-center rounded-lg text-ink-400 hover:bg-ink-100 hover:text-ink-700"
            aria-label={t('Close')}
          >
            <Icon icon={X} size={16} />
          </button>
        </div>
      </div>

      <div class="flex min-h-0 flex-1 flex-col lg:flex-row">
        <!-- the category tree and facets -->
        <aside
          class="artboard-scroll shrink-0 overflow-y-auto border-ink-100 px-4 py-3 lg:block lg:w-60 lg:border-r {filtersOpen
            ? 'block max-h-[45%] border-b'
            : 'hidden'}"
          aria-label={t('Filters')}
        >
          <p class="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-400">
            {t('Categories')}
          </p>
          <nav class="flex flex-col gap-0.5" data-style-categories>
            <button
              type="button"
              class="rounded-lg px-2 py-1.5 text-left text-xs font-medium {!filter.category
                ? 'bg-brand-50 text-brand-700'
                : 'text-ink-600 hover:bg-ink-50'}"
              aria-pressed={!filter.category}
              onclick={() => (filter = { ...filter, category: undefined })}
              >{t('All styles')}</button
            >
            {#each tree as group (group.id)}
              <div>
                <div class="flex items-center">
                  <button
                    type="button"
                    class="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-400 hover:bg-ink-50"
                    aria-label={expanded === group.id ? t('Collapse') : t('Expand')}
                    aria-expanded={expanded === group.id}
                    onclick={() => (expanded = expanded === group.id ? null : group.id)}
                  >
                    <Icon icon={expanded === group.id ? ChevronDown : ChevronRight} size={13} />
                  </button>
                  <button
                    type="button"
                    class="min-w-0 flex-1 truncate rounded-lg px-1.5 py-1.5 text-left text-xs font-medium {filter.category ===
                    group.id
                      ? 'bg-brand-50 text-brand-700'
                      : 'text-ink-700 hover:bg-ink-50'}"
                    aria-pressed={filter.category === group.id}
                    onclick={() => {
                      filter = { ...filter, category: group.id }
                      expanded = group.id
                    }}>{group.name}</button
                  >
                </div>
                {#if expanded === group.id}
                  <div class="ml-6 flex flex-col gap-0.5">
                    {#each group.children ?? [] as child (child.id)}
                      {@const id = categoryId(group.id, child.id)}
                      <button
                        type="button"
                        class="truncate rounded-lg px-1.5 py-1 text-left text-xs {filter.category ===
                        id
                          ? 'bg-brand-50 font-semibold text-brand-700'
                          : 'text-ink-600 hover:bg-ink-50'}"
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
            <div class="mt-4 flex flex-col gap-2.5" data-style-facets>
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
              <p class="mt-1 text-[11px] font-bold uppercase tracking-wider text-ink-400">
                {t('Mood')}
              </p>
              {#each defs.axes as axis (axis.id)}
                {@const value = filter.temperament?.[axis.id] ?? 0}
                <label class="flex flex-col gap-0.5" data-axis={axis.id}>
                  <span class="sr-only">{axis.name}</span>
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
                    class="w-full accent-brand-600"
                  />
                  <span class="flex justify-between text-[10px] text-ink-500">
                    <span class={value < 0 ? 'font-semibold text-ink-800' : ''}>{axis.low}</span>
                    <span class={value > 0 ? 'font-semibold text-ink-800' : ''}>{axis.high}</span>
                  </span>
                </label>
              {/each}
              {#if filtering}
                <button
                  type="button"
                  class="mt-1 self-start rounded-lg border border-ink-200 px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50"
                  onclick={() => (filter = {})}>{t('Clear filters')}</button
                >
              {/if}
            </div>
          {/if}
        </aside>

        <!-- the lists -->
        <section class="flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            class="flex min-h-11 items-center gap-1 overflow-x-auto px-4 pt-2 pb-1 artboard-scroll"
          >
            {#if mode !== 'similar' && mode !== 'session'}
              <!-- Any style: no style filter -->
              <button
                type="button"
                class="flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold whitespace-nowrap {!current
                  ? 'border-brand-500 bg-brand-50 text-brand-700'
                  : 'border-ink-200 text-ink-700 hover:bg-ink-50'}"
                aria-pressed={!current}
                onclick={pickAny}
                data-any-style
              >
                <Icon icon={RotateCcw} size={13} />{t('Any style')}
              </button>
              <span class="mx-1 h-5 w-px shrink-0 bg-ink-200" aria-hidden="true"></span>
            {/if}
            {#if mode === 'similar'}
              <button
                type="button"
                class="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-100"
                onclick={() => (similarTo = null)}
                ><Icon icon={ArrowLeft} size={14} />{t('Back')}</button
              >
              <p class="truncate text-sm font-semibold text-ink-800">
                {t('More like {name}', { name: similarTo!.name })}
              </p>
            {:else if mode === 'session'}
              <button
                type="button"
                class="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-100"
                onclick={closeSession}><Icon icon={ArrowLeft} size={14} />{t('Back')}</button
              >
              <p class="truncate text-sm font-semibold text-ink-800">
                {sessionResult ? t('Styles for you') : t('Which do you like more?')}
              </p>
            {:else if mode === 'search' || mode === 'filtered'}
              <p class="px-1 text-xs font-medium text-ink-500" data-style-count>
                {entries.length === 1
                  ? t('1 style')
                  : t('{count} styles', { count: entries.length })}
              </p>
            {:else}
              <div role="tablist" class="flex gap-1" aria-label={t('Styles')}>
                {#each TABS as item (item.id)}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === item.id}
                    class="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap {tab ===
                    item.id
                      ? 'bg-ink-900 text-surface'
                      : 'bg-ink-100 text-ink-600 hover:bg-ink-200'}"
                    onclick={() => setTab(item.id)}>{t(item.label)}</button
                  >
                {/each}
              </div>
            {/if}
          </div>

          {#if loadFailed}
            <p role="alert" class="p-6 text-sm text-ink-600">
              {t('The styles could not be loaded.')}
            </p>
          {:else if !browse}
            <p class="p-6 text-sm text-ink-400">{t('Loading styles…')}</p>
          {:else if mode === 'session' && round}
            <!-- Not sure?: one round, two pictures -->
            <div
              class="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-4"
              data-style-round
            >
              <p class="text-xs font-semibold text-ink-500">
                {t('Round {n}', { n: roundNumber })}
              </p>
              <div class="grid w-full max-w-3xl grid-cols-1 gap-4 sm:grid-cols-2">
                {#each ['a', 'b'] as const as side (side)}
                  <button
                    type="button"
                    class="overflow-hidden rounded-xl border border-ink-100 bg-ink-50 transition-transform hover:scale-[1.01] hover:shadow-lg focus-visible:outline-2 focus-visible:outline-brand-500"
                    aria-label={side === 'a' ? t('The first picture') : t('The second picture')}
                    onclick={() => choose(side)}
                    data-round-side={side}
                  >
                    <span class="block" style:aspect-ratio="3 / 2">
                      <img
                        crossorigin="anonymous"
                        src={thumb(roundPicture(round[side]))}
                        alt=""
                        class="block h-full w-full"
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
              class="artboard-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-4"
            >
              {#if mode === 'session' && sessionResult}
                <button
                  type="button"
                  class="mb-3 rounded-lg border border-ink-200 px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50"
                  onclick={startSession}>{t('Start again')}</button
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
                    class="grid"
                    style:grid-template-columns="repeat({layout.columns}, minmax(0, 1fr))"
                    style:grid-auto-rows="{layout.rowHeight - GAP}px"
                    style:gap="{GAP}px"
                  >
                    {#each visible as entry (entry.key)}
                      <div
                        role="presentation"
                        class="relative min-w-0"
                        onpointerenter={() => (hovered = entry.card.id)}
                        onfocusin={() => (hovered = entry.card.id)}
                      >
                        <StyleCardView
                          card={entry.card}
                          choice={entry.choice}
                          label={entry.label}
                          url={thumb}
                          favourite={lists.isFavourite(entry.card.id)}
                          current={isCurrent(entry)}
                          count={count(entry.card.id)}
                          onPick={pick}
                          describedBy={description?.id === entry.card.id
                            ? descriptionId
                            : undefined}
                          {copying}
                          onCopy={() => copyPrompt(entry.card.id)}
                          onFavourite={() => lists.toggleFavourite(entry.card.id)}
                          onZoom={(index) => (zoom = { entry, index })}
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
                <p class="py-12 text-center text-sm text-ink-400" data-style-empty>{emptyText}</p>
              {/if}
            </div>
          {/if}
          <!-- the description of the card last under the pointer or focus -->
          <div
            id={descriptionId}
            aria-live="polite"
            data-style-description-region
            class="shrink-0 {description && browse ? 'border-t border-ink-100 px-4 py-2.5' : ''}"
          >
            {#if description && browse}
              <div data-style-description={description.id}>
                <p class="truncate text-xs font-semibold text-ink-800">
                  {byId.get(description.id)?.name ?? ''}
                </p>
                <p class="mt-0.5 line-clamp-3 text-xs leading-relaxed text-ink-600">
                  {description.text}
                </p>
              </div>
            {/if}
          </div>
        </section>
      </div>
    </div>
  </div>

  {#each zoom ? [zoom] : [] as open (open)}
    {@const entry = open.entry}
    <StyleLightbox
      name={entry.label}
      pictures={entry.card.pictures}
      start={open.index}
      description={zoomText}
      url={(name) => service.pictureUrl(name)}
      onChoose={() => {
        zoom = null
        pick(entry.choice)
      }}
      {copying}
      onCopy={() => copyPrompt(entry.card.id)}
      onClose={() => (zoom = null)}
    />
  {/each}
  <OverlayHost />
</div>
