<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { ArrowLeft, ChevronDown, ChevronRight, Search, SlidersHorizontal, X } from 'lucide'
  import Icon from '../components/ui/Icon.svelte'
  import { host } from '../components/host.svelte'
  import { t } from '../i18n'
  import type { ArtboardDocument } from '../types'
  import { pageHeight } from '../utils/pages'
  import { filterCards, isFiltering, type StyleFilter } from './filter'
  import { roundPicture } from './pictures'
  import type { StylePreviewService } from './previews'
  import { buildStyleSearch } from './search'
  import { StyleLists, type SavedStyle } from './storage.svelte'
  import StyleCardView from './StyleCardView.svelte'
  import StylePreview from './StylePreview.svelte'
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
   * The style picker (docs/spec/editors.md, Style panel and picker): recommendations,
   * search, More like this, the category tree and facets, Not sure?, favourites, recently
   * used and the viewer's saved styles. In the editors each card shows `preview` (the
   * current page) in its style. Loaded on demand; the host decides what a choice does.
   */
  let {
    service,
    locale,
    docKind,
    current,
    preview,
    lists = new StyleLists(),
    onPick,
    onClose,
  }: {
    service: StylePickerService
    locale: string
    /** the document kind recommendations are for */
    docKind: string
    /** the document's style, marked and used for recommendations */
    current?: StyleChoice
    /** the page every card shows in its style (the editors) */
    preview?: { doc: ArtboardDocument; page: number }
    lists?: StyleLists
    onPick: (choice: StyleChoice) => void
    onClose: () => void
  } = $props()

  type Tab = 'recommended' | 'all' | 'favourites' | 'recent' | 'mine'
  const TABS: { id: Tab; label: string }[] = [
    { id: 'recommended', label: 'Recommended' },
    { id: 'all', label: 'All styles' },
    { id: 'favourites', label: 'Favorites' },
    { id: 'recent', label: 'Recently used' },
    { id: 'mine', label: 'My styles' },
  ]

  /** one card of a list: a catalogue style, or a saved one */
  interface Entry {
    key: string
    card: StyleCard
    choice: StyleChoice
    label: string
    saved?: SavedStyle
  }

  const headingId = $props.id()
  let browse = $state.raw<StyleBrowse | null>(null)
  let loadFailed = $state(false)
  let tab = $state<Tab>('recommended')
  let query = $state('')
  let filter = $state<StyleFilter>({})
  let expanded = $state<string | null>(null)
  let similarTo = $state.raw<StyleCard | null>(null)
  let filtersOpen = $state(false)
  let session = $state.raw<StyleSession | null>(null)
  let round = $state.raw<{ a: string; b: string } | null>(null)
  let roundNumber = $state(0)
  let sessionResult = $state.raw<string[] | null>(null)
  let hovered = $state.raw<{ card: StyleCard; choice: StyleChoice; box: DOMRect } | null>(null)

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

  const cards = $derived(browse?.listStyles(locale) ?? [])
  const byId = $derived(new Map(cards.map((c) => [c.id, c])))
  const tree = $derived(browse?.categoryTree(locale) ?? [])
  const defs = $derived(browse?.facetDefs(locale))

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

  // previews in the editors, from the host's worker
  let previews: StylePreviewService | undefined
  const previewService = () => (previews ??= service.previews?.())
  $effect(() => () => previews?.dispose())
  const cardPreview = $derived(
    preview && service.previews ? { ...preview, previews: untrack(previewService)! } : undefined,
  )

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
    if (tab === 'favourites') return entriesOf(lists.favourites)
    if (tab === 'recent') return entriesOf(lists.recent)
    if (tab === 'mine')
      return lists.mine.flatMap((saved) => {
        const card = byId.get(saved.id)
        return card
          ? [
              {
                key: saved.key,
                card,
                choice: { id: saved.id, items: saved.items, name: saved.name },
                label: saved.name,
                saved,
              },
            ]
          : []
      })
    return cards.map(entryOf)
  })

  const emptyText = $derived(
    mode === 'search' && !search && !searchFailed
      ? t('Searching…')
      : mode === 'tab' && tab === 'favourites'
        ? t('Star a style to keep it here.')
        : mode === 'tab' && tab === 'recent'
          ? t('Styles you choose appear here.')
          : mode === 'tab' && tab === 'mine'
            ? t('Fine-tune a style in the Style panel and save it as your own.')
            : t('No styles found'),
  )

  // ── the virtual grid
  let scroller = $state<HTMLDivElement>()
  let gridWidth = $state(0)
  let viewport = $state(0)
  let scrollTop = $state(0)
  const GAP = 12
  const previewAspect = $derived(
    preview
      ? Math.min(1.25, pageHeight(preview.doc, preview.doc.pages[preview.page]) / preview.doc.width)
      : 0,
  )
  const layout = $derived(
    gridLayout(gridWidth, entries.length, {
      minCard: preview ? 200 : 168,
      gap: GAP,
      cardHeight: (w) => {
        const inner = w - 14
        return 14 + (preview ? inner * previewAspect + 6 : 0) + inner / 3 + 38
      },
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
    // the engine needs the pictures a style has; it gets a neutral colour for each
    const lookup = (style: string, theme: 'still' | 'scene') =>
      byId.get(style)?.pictures.includes(`${style}--${theme}`) ? { mainHex: '#808080' } : null
    const next = browse.startSession(Math.floor(Math.random() * 0x7fffffff), lookup)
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
      if (hovered) hovered = null
      else onClose()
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

  /** where the enlarged preview goes: beside the card, inside the window */
  const HOVER_WIDTH = 360
  const hoverPlace = $derived.by(() => {
    if (!hovered || !preview) return null
    const box = hovered.box
    const height = HOVER_WIDTH * previewAspect + 40
    const right = box.right + 12 + HOVER_WIDTH <= window.innerWidth
    const left = right ? box.right + 12 : Math.max(8, box.left - 12 - HOVER_WIDTH)
    const top = Math.max(8, Math.min(box.top, window.innerHeight - height - 8))
    return { left, top }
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
          {preview ? t('Change style') : t('Choose a style')}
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
                      <button
                        type="button"
                        class="truncate rounded-lg px-1.5 py-1 text-left text-xs {filter.category ===
                        child.id
                          ? 'bg-brand-50 font-semibold text-brand-700'
                          : 'text-ink-600 hover:bg-ink-50'}"
                        aria-pressed={filter.category === child.id}
                        onclick={() => (filter = { ...filter, category: child.id })}
                        >{child.name}</button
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
                      <div class="relative min-w-0">
                        <StyleCardView
                          card={entry.card}
                          choice={entry.choice}
                          label={entry.label}
                          width={layout.cardWidth}
                          url={thumb}
                          preview={cardPreview}
                          favourite={lists.isFavourite(entry.card.id)}
                          current={!entry.saved && current?.id === entry.card.id}
                          onPick={pick}
                          onFavourite={(id) => lists.toggleFavourite(id)}
                          onSimilar={(card) => {
                            similarTo = card
                            query = ''
                            session = null
                          }}
                          onHover={preview
                            ? (card, box) =>
                                (hovered = card && box ? { card, choice: entry.choice, box } : null)
                            : undefined}
                        />
                        {#if entry.saved}
                          <button
                            type="button"
                            class="absolute top-2 right-2 rounded-md bg-surface/90 px-1.5 py-0.5 text-[10px] font-semibold text-ink-600 shadow-sm hover:text-danger"
                            onclick={() => lists.remove(entry.saved!.key)}>{t('Remove')}</button
                          >
                        {/if}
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
        </section>
      </div>
    </div>
  </div>

  {#if hovered && hoverPlace && cardPreview}
    <!-- the hovered card's page, larger -->
    <div
      class="pointer-events-none fixed z-[95] rounded-xl border border-ink-100 bg-surface p-2 shadow-2xl"
      style:left="{hoverPlace.left}px"
      style:top="{hoverPlace.top}px"
      style:width="{HOVER_WIDTH}px"
      data-style-hover
    >
      <StylePreview
        doc={cardPreview.doc}
        page={cardPreview.page}
        style={{
          id: hovered.choice.id,
          ...(hovered.choice.items ? { items: hovered.choice.items } : {}),
        }}
        previews={cardPreview.previews}
        width={HOVER_WIDTH - 16}
      />
      <p class="mt-1.5 truncate text-xs font-semibold text-ink-800">{hovered.card.name}</p>
    </div>
  {/if}
</div>
