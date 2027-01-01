<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The music library (docs/spec/music-library.md, Library view): a modal list with search,
  // filters, styles on the left, previews and Open.
  import { onDestroy, onMount, untrack } from 'svelte'
  import type {
    LibraryCatalog,
    LibraryPiece,
    LibrarySearchData,
    LibraryStyle,
    LibraryTerms,
  } from './catalog'
  import { SHARDS, STYLE_GROUPS, isShardPiece, withSearchTags } from './catalog'
  import {
    OTHER_CLASSICAL,
    authorGroups,
    authorWords,
    facetCounts,
    filterPieces,
    resolveStyles,
    type Facet,
    type Selection,
  } from './facets'
  import { LibraryFiles } from './files'
  import type { ComposerNames } from './composers'
  import { loadComposerNames } from './load-composers'
  import { PreviewPlayer, type PreviewControl } from './preview.svelte'
  import { sortPieces, type LibrarySort } from './sort'
  import { buildSearchIndex, searchPieces } from './search'
  import { watchQueryPositions, type QueryPositions } from '@gladoffice/platform/search-lexicon'
  import { soundOutputText } from '@gladoffice/ui/sound-output'
  import { TAGS, isGameTag } from './tags'
  import {
    DEFAULT_VIEW,
    decodeLibraryView,
    encodeLibraryView,
    libraryValues,
    type LibraryView,
  } from './url'
  import {
    en,
    groupName,
    label,
    loadStrings,
    translate,
    styleName as shownStyle,
    type LibraryKey,
    type LibraryStrings,
  } from './strings'
  import type { Params } from '@gladoffice/i18n'
  import LibraryFilters, { type Listed } from './LibraryFilters.svelte'
  import LibraryList from './LibraryList.svelte'

  let {
    lang,
    files = new LibraryFiles(),
    player = new PreviewPlayer(),
    onOpen,
    onDownload,
    onClose,
    params = '',
    onParamsChange,
    base = '#/music-lib',
  }: {
    lang: string
    files?: LibraryFiles
    player?: PreviewControl
    /** a copy of the piece to open in the music editor */
    onOpen(piece: { id: string; name: string; text: string }): void | Promise<void>
    /** a piece's file to save, as the host saves an export; without it, no Download menu */
    onDownload?(file: { name: string; bytes: Uint8Array }): void | Promise<void>
    onClose(): void
    /** the view's address parameters (docs/spec/music-library.md, Links) */
    params?: string
    /** the view changed: its parameters, for the address */
    onParamsChange?(params: string): void
    /** the library's address, which the links add their parameters to */
    base?: string
  } = $props()

  const PAGE = 60

  let dialog = $state<HTMLDialogElement>()
  /** `catalog.json` as served, without the pieces' tags; joined with the shards' once needed */
  let plain = $state.raw<LibraryCatalog | null>(null)
  /** whether `plain` (and the search data and names that follow it) holds the shards' pieces */
  let joined = $state(false)
  let searchJoined = false
  /** the shards could not be read: the view goes on with the main library */
  let shardsFailed = $state(false)
  /** `search.json`: descriptions and tags (Served files) */
  let searchData = $state.raw<LibrarySearchData | null>(null)
  /** the catalogue, its pieces with their tags once `search.json` is in */
  const catalog = $derived(plain && searchData ? withSearchTags(plain, searchData) : plain)
  const descriptions = $derived(searchData?.descriptions ?? null)
  let failure = $state<string | null>(null)
  let strings = $state.raw<LibraryStrings>(en)
  let names = $state.raw<Record<string, [string, string]> | null>(null)
  let composers = $state.raw<ComposerNames | null>(null)
  /** a composer's Author filter value is its registry id */
  const composerById = $derived(
    new Map([...(composers?.values() ?? [])].map((shown) => [shown.composer.id, shown])),
  )
  /** search words and tag labels: English's, then the interface language's */
  let terms = $state.raw<(LibraryTerms | null)[]>([])
  // the address's view until the catalogue checks its values (docs/spec/music-library.md, Links)
  const initial = untrack(() => decodeLibraryView(params))
  let windowWidth = $state(window.innerWidth)
  let query = $state(initial.q)
  let selection = $state<Record<Exclude<Facet, 'style' | 'collection'>, string[]>>({
    mood: initial.mood,
    use: initial.use,
    tag: initial.tag,
    instrument: initial.instrument,
    place: initial.place,
    tempo: initial.tempo,
    length: initial.length,
    loop: initial.loop ? ['loop'] : [],
    author: initial.author,
  })
  /** The left column: a group, region or style id; null is All music. */
  let scope = $state<string | null>(initial.style)
  let sort = $state<LibrarySort>(initial.sort)
  let openFacet = $state<Listed | 'sort' | null>(null)
  let visible = $state(PAGE)
  let opening = $state<string | null>(null)
  let message = $state<string | null>(null)
  let list = $state<HTMLElement>()
  let sentinel = $state<HTMLElement>()

  const t = (key: LibraryKey, params?: Params) => translate(strings, key, params)
  const number = $derived(new Intl.NumberFormat(lang))

  function load(): void {
    failure = null
    files
      .catalog()
      .then((loaded) => (plain = loaded))
      .catch((error: unknown) => (failure = error instanceof Error ? error.message : String(error)))
  }

  onMount(() => {
    if (typeof dialog?.showModal === 'function') dialog.showModal()
    else dialog?.setAttribute('open', '')
    // the search takes the focus where typing is at hand; a phone's keyboard stays closed
    if (globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches)
      dialog?.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
    load()
  })
  onDestroy(() => player.dispose())

  // strings and the piece names of the interface language
  $effect(() => {
    const current = lang
    void loadStrings(current).then((loaded) => {
      if (current === lang) strings = loaded
    })
  })
  // (the shards' names join them once the shards are in; until then the names stay)
  let namesLang = ''
  $effect(() => {
    const current = lang
    const langs = plain?.nameLangs
    const shards = joined
    if (!langs || needShards) return
    if (namesLang !== current) names = null
    void files
      .names(current, langs, { shards })
      .then((file) => {
        if (current !== lang) return
        names = file?.pieces ?? null
        namesLang = current
      })
      .catch(() => undefined)
  })
  // composers' names in the interface language (English until they load)
  $effect(() => {
    const current = lang
    void loadComposerNames(current)
      .then((loaded) => {
        if (current === lang) composers = loaded
      })
      .catch(() => undefined)
  })
  // search words and tag labels (small; the Games filter shows the labels)
  $effect(() => {
    const current = lang
    void Promise.all([...new Set(['en', current])].map((code) => files.terms(code))).then(
      (loaded) => {
        if (current === lang) terms = loaded
      },
    )
  })
  // descriptions and tags load with the first search, the Games filter or a chosen tag
  $effect(() => {
    const shards = joined
    // the shards' search data comes with the main one once the shards are in
    if ((searchData && searchJoined === shards) || needShards) return
    if (!(query.trim() || openFacet === 'tag' || selection.tag.length)) return
    void files
      .search({ shards })
      .then((data) => {
        if (shards !== joined) return
        searchData = data
        searchJoined = shards
      })
      .catch(() => undefined)
  })

  /** a dictionary key's labels: English and the interface language's */
  const labels = (key: string): string[] => {
    if (!(key in en)) return []
    const english = en[key as LibraryKey]
    const own = strings[key as LibraryKey]
    return own && own !== english ? [english, own] : [english]
  }
  const nameOf = (piece: LibraryPiece) => names?.[piece.id]?.[0] ?? piece.name
  const styles = $derived(new Map((catalog?.styles ?? []).map((style) => [style.id, style])))
  const styleName = (style: LibraryStyle | undefined, qualified = true) =>
    style ? shownStyle(strings, style, qualified ? (catalog?.styles ?? []) : []) : ''
  const rowStyleName = (piece: LibraryPiece) => {
    const name = styleName(styles.get(piece.style), !scope || !!query.trim())
    // a video score outside its own entry names its collection (Collections, Video scores)
    return isShardPiece(piece) && scope !== piece.collection
      ? t('stylePath', { category: t(`collection_${piece.collection!}`), style: name })
      : name
  }
  const valueLabel = (facet: Exclude<Facet, 'style' | 'collection'>, value: string): string => {
    if (facet === 'loop') return t('loopsOnly')
    if (facet === 'author') {
      if (value === OTHER_CLASSICAL) return t('author_other-classical')
      // an address's group before the catalogue is in
      if (value === 'human') return t('author_group_classical')
      if (value === 'ai') return t('author_group_ai')
      return composerById.get(value)?.short ?? value
    }
    // a tag's label is the first word of its terms, the interface language's first
    if (facet === 'tag')
      return (
        [...terms].reverse().find((file) => file?.[`tag_${value}`])?.[`tag_${value}`]?.[0] ?? value
      )
    return label(strings, `${facet}_${value}`, value)
  }

  const index = $derived(
    catalog && query.trim()
      ? buildSearchIndex(catalog, {
          labels,
          ...(descriptions ? { descriptions } : {}),
          ...(names ? { names } : {}),
          composers,
          terms,
        })
      : null,
  )
  // a word of any language, through the lexicon (docs/spec/libraries.md, 9)
  let expanded = $state.raw<{ query: string; positions: QueryPositions } | null>(null)
  $effect(() => watchQueryPositions(query, lang, (found) => (expanded = found)))
  const positions = $derived(expanded?.query === query ? expanded.positions : undefined)
  const searched = $derived.by(() => {
    if (!catalog) return []
    if (!index) return catalog.pieces
    const byId = new Map(catalog.pieces.map((piece) => [piece.id, piece]))
    return searchPieces(index, query, positions).map((id) => byId.get(id)!)
  })
  /** the left column's choice when it is a collection served in a shard (Video scores) */
  const shardScope = $derived(scope && scope in SHARDS ? scope : null)
  // browsing (no search) leaves a shard's pieces to their own entry (Collections, Video scores)
  const browsed = $derived(index ? searched : searched.filter((piece) => !isShardPiece(piece)))
  const listed = $derived(shardScope ? searched : browsed)
  const chosen = $derived<Selection>({
    ...selection,
    ...(scope && catalog
      ? shardScope
        ? { collection: [shardScope] }
        : { style: resolveStyles(catalog, [scope]) }
      : {}),
  })
  const shown = $derived(
    catalog
      ? sortPieces(catalog, filterPieces(catalog, chosen, listed), sort, lang, names, composers)
      : [],
  )
  // the left column's counts follow the search and filters, not its own choice
  const unscoped = $derived<Selection>({ ...chosen, style: [], collection: [] })
  const styleCounts = $derived(
    catalog ? facetCounts(catalog, unscoped, 'style', browsed) : new Map(),
  )
  const sum = (ids: string[]) => ids.reduce((total, id) => total + (styleCounts.get(id) ?? 0), 0)
  const filtered = $derived(Object.values(selection).some((values) => values.length))
  /** the shards are needed: their entry is chosen, a search is typed or a filter chosen */
  const needShards = $derived(
    !!plain?.shards?.length &&
      !joined &&
      !shardsFailed &&
      (!!shardScope || !!query.trim() || filtered),
  )
  $effect(() => {
    if (!needShards) return
    void files
      .catalog({ shards: true })
      .then((loaded) => {
        plain = loaded
        joined = true
      })
      // without the shards the main library still searches and names its pieces
      .catch(() => (shardsFailed = true))
  })
  /** every piece of the library, the shards' too, before they load */
  const total = $derived(
    plain
      ? plain.pieces.filter((piece) => !isShardPiece(piece)).length +
          (plain.shards ?? []).reduce((n, shard) => n + shard.pieces, 0)
      : 0,
  )

  /** the left column's entries: All music, groups, regions inside World, styles */
  const nav = $derived.by(() => {
    if (!catalog) return []
    const entries: {
      id: string | null
      label: string
      path?: string
      level: number
      count: number
    }[] = [{ id: null, label: t('allMusic'), level: 0, count: sum([...styles.keys()]) }]
    for (const group of STYLE_GROUPS) {
      const inGroup = catalog.styles.filter((style) => style.group === group)
      if (!inGroup.length) continue
      entries.push({
        id: group,
        label: groupName(strings, group),
        level: 0,
        count: sum(inGroup.map((s) => s.id)),
      })
      let region: string | null = null
      for (const style of inGroup) {
        if (style.region && style.region !== region) {
          region = style.region
          const inRegion = inGroup.filter((s) => s.region === region).map((s) => s.id)
          entries.push({
            id: region,
            label: label(strings, `region_${region}`, region),
            level: 1,
            count: sum(inRegion),
          })
        }
        entries.push({
          id: style.id,
          label: styleName(style, false),
          path: styleName(style),
          level: style.region ? 2 : 1,
          count: styleCounts.get(style.id) ?? 0,
        })
      }
    }
    // the collections served in shards, after Classical masterpieces (Video scores)
    const shardCounts = facetCounts(catalog, unscoped, 'collection', searched)
    const after = entries.findIndex((entry, i) => i > 0 && !entry.level && entry.id !== 'classical')
    entries.splice(
      after < 0 ? entries.length : after,
      0,
      ...(catalog.shards ?? []).map((shard) => ({
        id: shard.collection as string,
        label: t(`collection_${shard.collection}`),
        level: 0,
        count: joined ? (shardCounts.get(shard.collection) ?? 0) : shard.pieces,
      })),
    )
    return entries
  })

  /** a listed facet's values, most pieces first; chosen ones stay at 0 */
  function facetValues(
    facet: Exclude<Facet, 'style' | 'collection'>,
  ): { value: string; count: number }[] {
    if (!catalog) return []
    const counts = facetCounts(catalog, chosen, facet, listed)
    // the Games filter lists game scenes and genres; other tags come from searches and links
    if (facet === 'tag')
      for (const value of counts.keys()) if (!isGameTag(value)) counts.delete(value)
    // the listed composers, Other classical composers, then the models (Author filter)
    const groups = authorGroups(catalog)
    const rank = (value: string) =>
      facet !== 'author' ? 0 : groups.composers.has(value) ? 0 : value === OTHER_CLASSICAL ? 1 : 2
    if (facet === 'author')
      for (const value of counts.keys())
        if (
          groups.composers.has(value) &&
          !groups.listed.includes(value) &&
          !selection.author.includes(value)
        )
          counts.delete(value)
    for (const value of selection[facet]) if (!counts.has(value)) counts.set(value, 0)
    const order = [...TAGS.keys()]
    return [...counts]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) =>
        facet === 'tag'
          ? order.indexOf(a.value) - order.indexOf(b.value)
          : rank(a.value) - rank(b.value) ||
            b.count - a.count ||
            valueLabel(facet, a.value).localeCompare(valueLabel(facet, b.value), lang),
      )
  }
  /** a group's values over the whole catalogue, not only the listed ones (Author groups) */
  const authorGroup = (word: 'human' | 'ai'): string[] =>
    catalog ? authorWords(catalog, word) : []
  /** chooses every one of `values`, or, when all are chosen, none of them */
  function toggleAll(facet: Exclude<Facet, 'style' | 'collection'>, values: string[]): void {
    const all = values.every((value) => selection[facet].includes(value))
    selection[facet] = all
      ? selection[facet].filter((value) => !values.includes(value))
      : [...new Set([...selection[facet], ...values])]
  }
  function toggle(facet: Exclude<Facet, 'style' | 'collection'>, value: string): void {
    const values = selection[facet]
    selection[facet] = values.includes(value)
      ? values.filter((entry) => entry !== value)
      : [...values, value]
  }
  function clearFilters(): void {
    for (const facet of Object.keys(selection) as (keyof typeof selection)[]) selection[facet] = []
  }

  // the view and its address (docs/spec/music-library.md, Links)
  const view = $derived<LibraryView>({
    q: query,
    style: scope,
    mood: selection.mood,
    use: selection.use,
    tag: selection.tag,
    instrument: selection.instrument,
    place: selection.place,
    author: selection.author,
    tempo: selection.tempo,
    length: selection.length,
    loop: selection.loop.length > 0,
    sort,
  })
  // an address's values are checked once the shards it needs are in
  const known = $derived(plain && !needShards ? libraryValues(plain) : undefined)
  const address = $derived(encodeLibraryView(view, known))
  function applyView(next: LibraryView): void {
    query = next.q
    scope = next.style
    for (const facet of [
      'mood',
      'use',
      'tag',
      'instrument',
      'place',
      'author',
      'tempo',
      'length',
    ] as const)
      selection[facet] = [...next[facet]]
    selection.loop = next.loop ? ['loop'] : []
    sort = next.sort
  }
  // a new address (an edited one, Back) restores its view; once the catalogue is in, the
  // address's unknown values drop out
  let restored: { params: string; known: ReturnType<typeof libraryValues> | undefined } = untrack(
    () => ({ params, known: undefined }),
  )
  /** the parameters the address has, as far as the view knows */
  let published = untrack(() => params)
  $effect(() => {
    const current = { params, known }
    if (current.params === restored.params && current.known === restored.known) return
    const before = restored
    restored = current
    if (current.params !== published) published = current.params
    const next = decodeLibraryView(current.params, current.known)
    untrack(() => {
      // compared value by value: the address writes `author=human` for the whole group, and
      // so for the group word itself before the catalogue is in
      const shown = encodeLibraryView(view)
      // only the catalogue arrived: a view changed since the address was read (a sort
      // chosen while it loaded) stays, and becomes the address
      if (
        current.params === before.params &&
        encodeLibraryView(decodeLibraryView(before.params, before.known)) !== shown
      )
        return
      if (encodeLibraryView(next) !== shown) applyView(next)
    })
  })
  // every change of the view becomes the address
  $effect(() => {
    const current = address
    if (!catalog || current === published) return
    published = current
    untrack(() => onParamsChange?.(current))
  })
  const href = (next: LibraryView): string => {
    const query = encodeLibraryView(next, known)
    return query ? `${base}?${query}` : base
  }
  /** the link to the library on one row value alone, keeping the sort */
  const valueView = (facet: 'style' | 'mood' | 'author', value: string): LibraryView => ({
    ...DEFAULT_VIEW,
    sort,
    ...(facet === 'style' ? { style: value } : { [facet]: [value] }),
  })
  /**
   * A link to a view: an unmodified primary click stays in the view; any other click
   * (a new tab, a new window) is the browser's.
   */
  function follow(event: MouseEvent, next: LibraryView): boolean {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return false
    event.preventDefault()
    applyView(next)
    return true
  }
  /** Space chooses a link as Enter does */
  function spaceClicks(event: KeyboardEvent): void {
    if (event.key !== ' ') return
    event.preventDefault()
    ;(event.currentTarget as HTMLElement).click()
  }

  // a new search, filter or style starts the list from the top
  $effect(() => {
    // the view's own choices, not the catalogue (its tags arriving keeps the place)
    void [query, scope, sort, ...Object.values(selection)]
    untrack(() => {
      visible = PAGE
      list?.scrollTo?.({ top: 0 })
    })
  })
  // more rows as the end of the list comes into view
  $effect(() => {
    const target = sentinel
    if (!target || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) visible += PAGE
      },
      { root: list ?? null, rootMargin: '400px' },
    )
    observer.observe(target)
    return () => observer.disconnect()
  })

  function preview(piece: LibraryPiece): void {
    message = null
    player.toggle(piece.id, () => files.piece(piece.id))
  }
  /** the pointer or the focus is on a row's ▶: get the piece ready, without sound */
  function prepare(piece: LibraryPiece): void {
    player.prepare(piece.id, () => files.piece(piece.id))
  }
  $effect(() => {
    const error = player.error
    const id = player.current
    untrack(() => {
      if (!error) return
      if (typeof error !== 'string')
        return void soundOutputText(error, lang).then((text) => {
          if (player.error === error) message = text
        })
      const piece = catalog?.pieces.find((entry) => entry.id === id)
      message = t('previewFailed', { name: piece ? nameOf(piece) : '', error })
    })
  })

  async function open(piece: LibraryPiece): Promise<void> {
    if (opening) return
    opening = piece.id
    message = null
    try {
      // with the interface language's words when the library has them (Lyrics)
      const text = await files.piece(piece.id, lang)
      await onOpen({ id: piece.id, name: piece.name, text })
    } catch (error) {
      message = t('openFailed', {
        name: nameOf(piece),
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      opening = null
    }
  }

  /** Download: the library file, or the piece as MusicXML (the pack's score, else exported) */
  async function download(piece: LibraryPiece, format: 'gladmusic' | 'mxl'): Promise<void> {
    message = null
    const name = nameOf(piece)
    try {
      const bytes =
        format === 'mxl'
          ? await files.musicXml(piece, lang)
          : new TextEncoder().encode(await files.piece(piece.id, lang))
      await onDownload?.({ name: `${name}.${format}`, bytes })
    } catch (error) {
      message = t('downloadFailed', {
        name,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  function facetKeydown(event: KeyboardEvent, facet: Listed | 'sort'): void {
    if (event.key !== 'Escape' || openFacet !== facet) return
    event.preventDefault()
    event.stopPropagation()
    closeFacet(facet)
  }
  function closeFacet(facet: Listed | 'sort'): void {
    openFacet = null
    dialog?.querySelector<HTMLElement>(`[data-facet-button="${facet}"]`)?.focus()
  }
  // Safari focuses no chip on a press, so the next Escape reaches no facet: the dialog's
  // cancel closes the open list instead of the view (docs/spec/music-library.md, Look)
  function cancel(event: Event): void {
    if (!openFacet) return
    event.preventDefault()
    closeFacet(openFacet)
  }
  function pointerdown(event: PointerEvent): void {
    if (openFacet && !(event.target as Element).closest?.('.ml-facet')) openFacet = null
  }
</script>

<svelte:window bind:innerWidth={windowWidth} />

<dialog
  class="gladoffice-dialog music-library"
  aria-labelledby="music-library-title"
  bind:this={dialog}
  onclose={() => {
    player.stop()
    onClose()
  }}
  onpointerdown={pointerdown}
  oncancel={cancel}
>
  <header class="gladoffice-dialog-header ml-header">
    <div class="ml-title">
      <h2 id="music-library-title" class="gladoffice-dialog-title">{t('libraryTitle')}</h2>
      {#if catalog}
        <span class="ml-count" aria-live="polite"
          >{t('pieceCount', {
            n: number.format(shown.length),
            total: number.format(total),
          })}</span
        >
      {/if}
    </div>
    <button
      data-close
      type="button"
      class="gladoffice-dialog-close"
      aria-label={t('close')}
      onclick={() => dialog?.close()}
    ></button>
  </header>

  <div class="ml-search" role="search">
    <svg viewBox="0 0 16 16" aria-hidden="true"
      ><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.5" /><path
        d="m10.5 10.5 3 3"
        stroke="currentColor"
        stroke-width="1.5"
      /></svg
    >
    <input
      type="search"
      enterkeyhint="search"
      aria-label={t('searchLabel')}
      placeholder={t(windowWidth <= 720 ? 'searchLabel' : 'searchPlaceholder')}
      bind:value={query}
    />
  </div>

  <LibraryFilters
    bind:openFacet
    {t}
    {number}
    {dialog}
    {sort}
    {view}
    {selection}
    {filtered}
    {href}
    {follow}
    {spaceClicks}
    {facetKeydown}
    {facetValues}
    {valueLabel}
    {toggle}
    {authorGroup}
    {toggleAll}
    {clearFilters}
  />

  {#if message}<p class="ml-message" role="alert">{message}</p>{/if}

  <div class="ml-body">
    {#if failure}
      <div class="ml-state">
        <p>{t('loadFailed', { error: failure })}</p>
        <button type="button" class="ml-text-button" onclick={load}>{t('retry')}</button>
      </div>
    {:else if !catalog}
      <p class="ml-state">{t('loading')}</p>
    {:else}
      <nav class="ml-styles" aria-label={t('styles')}>
        {#each nav as entry (entry.id ?? '')}
          <a
            class="ml-style level-{entry.level}"
            class:is-group={entry.level === 0}
            href={href({ ...view, style: entry.id })}
            aria-current={scope === entry.id ? 'page' : undefined}
            title={entry.path ?? entry.label}
            onclick={(event) => follow(event, { ...view, style: entry.id })}
            ><span class="ml-style-name"
              >{#if entry.path}<span class="ml-nav-label">{entry.label}</span><span
                  class="ml-nav-path">{entry.path}</span
                >{:else}{entry.label}{/if}</span
            ><span class="ml-n">{number.format(entry.count)}</span></a
          >
        {/each}
      </nav>
      <LibraryList
        bind:visible
        bind:list
        bind:sentinel
        page={PAGE}
        {t}
        {number}
        {catalog}
        {shown}
        {player}
        {opening}
        {composers}
        {styles}
        {nameOf}
        {styleName}
        {rowStyleName}
        {valueLabel}
        {href}
        {valueView}
        {follow}
        {prepare}
        {preview}
        {open}
        download={onDownload ? download : undefined}
      />
    {/if}
  </div>
</dialog>

<style>
  /* the frame (border, radius, shadow, backdrop, title bar) is the shared dialog frame,
     @gladoffice/ui/dialog-frame.css, which the shell loads; the library's own size and
     edge-to-edge body keep the padding inside its parts */
  .music-library {
    width: min(1600px, calc(100vw - 32px));
    max-width: none;
    height: min(1000px, calc(100dvh - 48px));
    max-height: none;
    padding: 0;
    overflow: hidden;
  }
  .music-library[open] {
    display: flex;
    flex-direction: column;
  }
  .music-library :global(svg) {
    width: 16px;
    height: 16px;
    flex: none;
  }
  /* the frame's close button keeps its own colour (dialog-frame.css) */
  button:not(:where(.gladoffice-dialog-close)),
  a {
    cursor: pointer;
    font: inherit;
    color: inherit;
  }
  a {
    text-decoration: none;
  }
  button:focus-visible,
  a:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--kind-music-accent);
    outline-offset: 1px;
  }
  .ml-header {
    padding: 20px 20px 0;
  }
  .ml-title {
    flex: 1;
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px 12px;
    min-width: 0;
  }
  /* the count follows the title, so the title takes only its own width */
  .ml-title h2 {
    flex: none;
  }
  .ml-count {
    color: var(--text-tertiary);
  }
  .ml-search {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 20px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text-tertiary);
  }
  .ml-search:focus-within {
    border-color: var(--kind-music-accent);
  }
  .ml-search input {
    flex: 1;
    min-width: 0;
    height: 38px;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 14px;
  }
  .ml-search input:focus-visible {
    outline: none;
  }
  .ml-n {
    color: var(--text-tertiary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .ml-text-button {
    padding: 6px 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--kind-music-accent);
    font-weight: 600;
  }
  .ml-text-button:hover {
    background: var(--hover);
  }
  .ml-message {
    margin: 10px 20px 0;
    padding: 8px 12px;
    border: 1px solid var(--danger-border);
    border-radius: 8px;
    background: var(--danger-bg);
    color: var(--text);
  }
  .ml-body {
    flex: 1;
    min-height: 0;
    display: flex;
    margin-top: 12px;
    border-top: 1px solid var(--border-subtle);
  }
  .ml-state {
    margin: 0;
    padding: 32px 20px;
    color: var(--text-secondary);
  }
  div.ml-state {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }
  .ml-styles {
    flex: none;
    width: 240px;
    overflow-y: auto;
    padding: 10px 8px 16px;
    border-inline-end: 1px solid var(--border-subtle);
  }
  .ml-style {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    padding: 5px 10px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--text-secondary);
    text-align: start;
  }
  .ml-style:hover {
    background: var(--hover);
    color: var(--text);
  }
  .ml-style.is-group {
    margin-top: 6px;
    color: var(--text);
    font-weight: 600;
  }
  .ml-style.level-1 {
    padding-inline-start: 18px;
  }
  .ml-style.level-2 {
    padding-inline-start: 28px;
  }
  .ml-style[aria-current='page'] {
    background: var(--kind-music-accent);
    color: var(--kind-music-on-accent);
  }
  .ml-style[aria-current='page'] .ml-n {
    color: inherit;
  }
  .ml-style-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ml-nav-path {
    display: none;
  }
  /* phones: the whole screen; the styles become a row of chips above the list */
  @media (max-width: 720px) {
    .music-library {
      width: 100vw;
      height: 100dvh;
      border: 0;
      border-radius: 0;
    }
    .ml-header {
      padding: 12px 16px 8px;
    }
    .ml-search {
      margin: 0 16px;
    }
    .ml-body {
      flex-direction: column;
    }
    .ml-styles {
      display: flex;
      gap: 6px;
      width: auto;
      overflow-x: auto;
      overflow-y: hidden;
      padding: 8px 16px;
      border-inline-end: 0;
      border-bottom: 1px solid var(--border-subtle);
    }
    .ml-style,
    .ml-style.level-1,
    .ml-style.level-2 {
      flex: none;
      width: auto;
      margin: 0;
      padding: 4px 10px;
      border: 1px solid var(--border);
      border-radius: 999px;
    }
    .ml-nav-label {
      display: none;
    }
    .ml-nav-path {
      display: inline;
    }
  }
</style>
