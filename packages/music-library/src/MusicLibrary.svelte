<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The music library (docs/spec/music-library.md, Library view): a modal list with search,
  // filters, styles on the left, previews and Open.
  import { onDestroy, onMount, untrack } from 'svelte'
  import type { LibraryCatalog, LibraryPiece, LibraryStyle } from './catalog'
  import { STYLE_GROUPS } from './catalog'
  import {
    LENGTH_BANDS,
    TEMPO_BANDS,
    facetCounts,
    filterPieces,
    formatLength,
    resolveStyles,
    type Facet,
    type Selection,
  } from './facets'
  import { LibraryFiles } from './files'
  import { composerName, type ComposerNames } from './composers'
  import { loadComposerNames } from './load-composers'
  import { PreviewPlayer, type PreviewControl } from './preview.svelte'
  import { LIBRARY_SORTS, sortPieces, type LibrarySort } from './sort'
  import { buildSearchIndex, searchPieces } from './search'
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

  let {
    lang,
    files = new LibraryFiles(),
    player = new PreviewPlayer(),
    onOpen,
    onClose,
    params = '',
    onParamsChange,
    base = '#/music-library',
  }: {
    lang: string
    files?: LibraryFiles
    player?: PreviewControl
    /** a copy of the piece to open in the music editor */
    onOpen(piece: { id: string; name: string; text: string }): void | Promise<void>
    onClose(): void
    /** the view's address parameters (docs/spec/music-library.md, Links) */
    params?: string
    /** the view changed: its parameters, for the address */
    onParamsChange?(params: string): void
    /** the library's address, which the links add their parameters to */
    base?: string
  } = $props()

  const PAGE = 60
  /** facets chosen from a list in a popover; tempo, length and loops are inline chips */
  const LISTED = ['mood', 'use', 'instrument', 'place', 'author'] as const
  type Listed = (typeof LISTED)[number]

  let dialog = $state<HTMLDialogElement>()
  let catalog = $state.raw<LibraryCatalog | null>(null)
  let failure = $state<string | null>(null)
  let strings = $state.raw<LibraryStrings>(en)
  let names = $state.raw<Record<string, [string, string]> | null>(null)
  let descriptions = $state.raw<Record<string, string> | null>(null)
  let composers = $state.raw<ComposerNames | null>(null)
  // the address's view until the catalogue checks its values (docs/spec/music-library.md, Links)
  const initial = untrack(() => decodeLibraryView(params))
  let query = $state(initial.q)
  let selection = $state<Record<Exclude<Facet, 'style' | 'collection'>, string[]>>({
    mood: initial.mood,
    use: initial.use,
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
      .then((loaded) => (catalog = loaded))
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
  $effect(() => {
    const current = lang
    const langs = catalog?.nameLangs
    if (!langs) return
    names = null
    void files
      .names(current, langs)
      .then((file) => {
        if (current === lang) names = file?.pieces ?? null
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
  // descriptions load with the first search
  $effect(() => {
    if (!query.trim() || descriptions) return
    void files
      .search()
      .then((data) => (descriptions = data.descriptions))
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
  const rowStyleName = (piece: LibraryPiece) =>
    styleName(styles.get(piece.style), !scope || !!query.trim())
  const valueLabel = (facet: Exclude<Facet, 'style' | 'collection'>, value: string): string => {
    if (facet === 'loop') return t('loopsOnly')
    if (facet === 'author') return value === 'not-ai' ? t('author_not-ai') : value
    return label(strings, `${facet}_${value}`, value)
  }

  const index = $derived(
    catalog && query.trim()
      ? buildSearchIndex(catalog, {
          labels,
          ...(descriptions ? { descriptions } : {}),
          ...(names ? { names } : {}),
          composers,
        })
      : null,
  )
  const searched = $derived.by(() => {
    if (!catalog) return []
    if (!index) return catalog.pieces
    const byId = new Map(catalog.pieces.map((piece) => [piece.id, piece]))
    return searchPieces(index, query).map((id) => byId.get(id)!)
  })
  const chosen = $derived<Selection>({
    ...selection,
    ...(scope && catalog ? { style: resolveStyles(catalog, [scope]) } : {}),
  })
  const shown = $derived(
    catalog
      ? sortPieces(catalog, filterPieces(catalog, chosen, searched), sort, lang, names, composers)
      : [],
  )
  // the left column's counts follow the search and filters, not its own choice
  const unscoped = $derived<Selection>({ ...chosen, style: [], collection: [] })
  const styleCounts = $derived(
    catalog ? facetCounts(catalog, unscoped, 'style', searched) : new Map(),
  )
  const sum = (ids: string[]) => ids.reduce((total, id) => total + (styleCounts.get(id) ?? 0), 0)
  const filtered = $derived(Object.values(selection).some((values) => values.length))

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
    return entries
  })

  /** a listed facet's values, most pieces first; chosen ones stay at 0 */
  function facetValues(
    facet: Exclude<Facet, 'style' | 'collection'>,
  ): { value: string; count: number }[] {
    if (!catalog) return []
    const counts = facetCounts(catalog, chosen, facet, searched)
    for (const value of selection[facet]) if (!counts.has(value)) counts.set(value, 0)
    return [...counts]
      .map(([value, count]) => ({ value, count }))
      .sort(
        (a, b) =>
          b.count - a.count || valueLabel(facet, a.value).localeCompare(valueLabel(facet, b.value)),
      )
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
    instrument: selection.instrument,
    place: selection.place,
    author: selection.author,
    tempo: selection.tempo,
    length: selection.length,
    loop: selection.loop.length > 0,
    sort,
  })
  const address = $derived(encodeLibraryView(view))
  const known = $derived(catalog ? libraryValues(catalog) : undefined)
  function applyView(next: LibraryView): void {
    query = next.q
    scope = next.style
    for (const facet of [
      'mood',
      'use',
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
      // only the catalogue arrived: a view changed since the address was read (a sort
      // chosen while it loaded) stays, and becomes the address
      if (
        current.params === before.params &&
        encodeLibraryView(decodeLibraryView(before.params, before.known)) !== address
      )
        return
      if (encodeLibraryView(next) !== address) applyView(next)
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
    const query = encodeLibraryView(next)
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
    void [query, chosen, sort]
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
      const piece = catalog?.pieces.find((entry) => entry.id === id)
      message = t('previewFailed', { name: piece ? nameOf(piece) : '', error })
    })
  })

  async function open(piece: LibraryPiece): Promise<void> {
    if (opening) return
    opening = piece.id
    message = null
    try {
      const text = await files.piece(piece.id)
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

  function facetKeydown(event: KeyboardEvent, facet: Listed | 'sort'): void {
    if (event.key !== 'Escape' || openFacet !== facet) return
    event.preventDefault()
    event.stopPropagation()
    openFacet = null
    dialog?.querySelector<HTMLElement>(`[data-facet-button="${facet}"]`)?.focus()
  }
  function pointerdown(event: PointerEvent): void {
    if (openFacet && !(event.target as Element).closest?.('.ml-facet')) openFacet = null
  }
</script>

{#snippet playIcon(state: 'play' | 'stop' | 'loading')}
  {#if state === 'loading'}
    <svg class="ml-spinner" viewBox="0 0 16 16" aria-hidden="true"
      ><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2" /></svg
    >
  {:else if state === 'stop'}
    <svg viewBox="0 0 16 16" aria-hidden="true"
      ><rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor" /></svg
    >
  {:else}
    <svg viewBox="0 0 16 16" aria-hidden="true"
      ><path d="M5 3.5v9l7-4.5z" fill="currentColor" /></svg
    >
  {/if}
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<dialog
  class="music-library"
  aria-labelledby="music-library-title"
  bind:this={dialog}
  onclose={() => {
    player.stop()
    onClose()
  }}
  onpointerdown={pointerdown}
>
  <header class="ml-header">
    <div class="ml-title">
      <h2 id="music-library-title">{t('libraryTitle')}</h2>
      {#if catalog}
        <span class="ml-count" aria-live="polite"
          >{t('pieceCount', {
            n: number.format(shown.length),
            total: number.format(catalog.pieces.length),
          })}</span
        >
      {/if}
    </div>
    <button
      type="button"
      class="ml-icon-button"
      aria-label={t('close')}
      title={t('close')}
      onclick={() => dialog?.close()}
      ><svg viewBox="0 0 16 16" aria-hidden="true"
        ><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" fill="none" /></svg
      ></button
    >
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
      placeholder={t('searchPlaceholder')}
      bind:value={query}
    />
  </div>

  <div class="ml-filters" role="group" aria-label={t('filters')}>
    <div class="ml-facet" onkeydown={(event) => facetKeydown(event, 'sort')} role="presentation">
      <button
        type="button"
        class="ml-chip ml-facet-button"
        data-facet-button="sort"
        aria-expanded={openFacet === 'sort'}
        aria-haspopup="true"
        onclick={() => (openFacet = openFacet === 'sort' ? null : 'sort')}
        >{t('sortBy')}: {t(`sort_${sort}`)}<svg
          class="ml-caret"
          viewBox="0 0 16 16"
          aria-hidden="true"
          ><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" /></svg
        ></button
      >
      {#if openFacet === 'sort'}
        <div class="ml-popover" role="group" aria-label={t('sortBy')}>
          <div class="ml-popover-chips">
            {#each LIBRARY_SORTS as value (value)}
              <a
                class="ml-chip"
                href={href({ ...view, sort: value })}
                aria-current={sort === value ? 'page' : undefined}
                onkeydown={spaceClicks}
                onclick={(event) => {
                  if (!follow(event, { ...view, sort: value })) return
                  openFacet = null
                  dialog?.querySelector<HTMLElement>('[data-facet-button="sort"]')?.focus()
                }}>{t(`sort_${value}`)}</a
              >
            {/each}
          </div>
        </div>
      {/if}
    </div>
    {#each LISTED as facet (facet)}
      {@const count = selection[facet].length}
      <div class="ml-facet" onkeydown={(event) => facetKeydown(event, facet)} role="presentation">
        <button
          type="button"
          class="ml-chip ml-facet-button"
          data-facet-button={facet}
          aria-expanded={openFacet === facet}
          aria-haspopup="true"
          aria-pressed={count > 0}
          onclick={() => (openFacet = openFacet === facet ? null : facet)}
          >{t(`facet_${facet}`)}{#if count}<span class="ml-badge">{number.format(count)}</span
            >{/if}<svg class="ml-caret" viewBox="0 0 16 16" aria-hidden="true"
            ><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" /></svg
          ></button
        >
        {#if openFacet === facet}
          <div class="ml-popover" role="group" aria-label={t(`facet_${facet}`)}>
            <div class="ml-popover-chips">
              {#each facetValues(facet) as { value, count: n } (value)}
                <button
                  type="button"
                  class="ml-chip"
                  aria-pressed={selection[facet].includes(value)}
                  onclick={() => toggle(facet, value)}
                  >{valueLabel(facet, value)} <span class="ml-n">{number.format(n)}</span></button
                >
              {/each}
            </div>
            <div class="ml-popover-actions">
              <button
                type="button"
                class="ml-text-button"
                onclick={() => {
                  openFacet = null
                  dialog?.querySelector<HTMLElement>(`[data-facet-button="${facet}"]`)?.focus()
                }}>{t('done')}</button
              >
            </div>
          </div>
        {/if}
      </div>
    {/each}
    <span class="ml-divider" aria-hidden="true"></span>
    {#each TEMPO_BANDS as value (value)}
      <button
        type="button"
        class="ml-chip"
        aria-pressed={selection.tempo.includes(value)}
        onclick={() => toggle('tempo', value)}>{t(`tempo_${value}`)}</button
      >
    {/each}
    <span class="ml-divider" aria-hidden="true"></span>
    {#each LENGTH_BANDS as value (value)}
      <button
        type="button"
        class="ml-chip"
        aria-pressed={selection.length.includes(value)}
        onclick={() => toggle('length', value)}>{t(`length_${value}`)}</button
      >
    {/each}
    <span class="ml-divider" aria-hidden="true"></span>
    <button
      type="button"
      class="ml-chip"
      aria-pressed={selection.loop.includes('loop')}
      onclick={() => toggle('loop', 'loop')}>{t('loopsOnly')}</button
    >
  </div>

  {#if filtered}
    <div class="ml-chosen">
      {#each LISTED as facet (facet)}
        {#each selection[facet] as value (value)}
          <button
            type="button"
            class="ml-chip ml-chosen-chip"
            aria-label={t('removeFilter', { name: valueLabel(facet, value) })}
            onclick={() => toggle(facet, value)}
            >{valueLabel(facet, value)}<svg viewBox="0 0 16 16" aria-hidden="true"
              ><path d="m5 5 6 6M11 5l-6 6" stroke="currentColor" stroke-width="1.5" /></svg
            ></button
          >
        {/each}
      {/each}
      <button type="button" class="ml-text-button" onclick={clearFilters}
        >{t('clearFilters')}</button
      >
    </div>
  {/if}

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
            title={entry.path}
            onclick={(event) => follow(event, { ...view, style: entry.id })}
            ><span class="ml-style-name"
              >{#if entry.path}<span class="ml-nav-label">{entry.label}</span><span
                  class="ml-nav-path">{entry.path}</span
                >{:else}{entry.label}{/if}</span
            ><span class="ml-n">{number.format(entry.count)}</span></a
          >
        {/each}
      </nav>
      <section class="ml-list" aria-label={t('libraryTitle')} bind:this={list}>
        <div class="ml-row ml-head" aria-hidden="true">
          <span></span><span>{t('columnName')}</span><span class="ml-col-style"
            >{t('columnStyle')}</span
          ><span class="ml-col-moods">{t('columnMood')}</span><span class="ml-col-num"
            >{t('columnLength')}</span
          ><span class="ml-col-num">{t('columnTempo')}</span><span class="ml-col-author"
            >{t('columnAuthor')}</span
          ><span></span>
        </div>
        {#if !shown.length}
          <p class="ml-state">{t('noResults')}</p>
        {:else}
          <ul class="ml-rows">
            {#each shown.slice(0, visible) as piece (piece.id)}
              {@const name = nameOf(piece)}
              {@const styleText = rowStyleName(piece)}
              {@const author = catalog.authors[piece.author] ?? ''}
              {@const composer = composerName(author, composers)}
              {@const active = player.current === piece.id}
              {@const state = active
                ? player.status === 'loading'
                  ? 'loading'
                  : player.status === 'playing'
                    ? 'stop'
                    : 'play'
                : 'play'}
              <li class="ml-row" class:is-playing={active && player.status !== 'idle'}>
                <button
                  type="button"
                  class="ml-play"
                  aria-label={state === 'play'
                    ? t('play', { name })
                    : state === 'loading'
                      ? t('preparing', { name })
                      : t('stop', { name })}
                  title={state === 'play'
                    ? t('play', { name })
                    : state === 'loading'
                      ? t('preparing', { name })
                      : t('stop', { name })}
                  onpointerenter={() => prepare(piece)}
                  onfocus={() => prepare(piece)}
                  onclick={() => preview(piece)}>{@render playIcon(state)}</button
                >
                <span class="ml-name"
                  ><span class="ml-name-text" title={name}>{name}</span>{#if piece.loop}<span
                      class="ml-loop"
                      title={t('loopTitle')}>{t('loopBadge')}</span
                    >{/if}</span
                >
                <a
                  class="ml-col-style"
                  class:ml-style-path={styleText !== styleName(styles.get(piece.style), false)}
                  href={href(valueView('style', piece.style))}
                  title={styleName(styles.get(piece.style))}
                  onclick={(event) => follow(event, valueView('style', piece.style))}>{styleText}</a
                >
                <span class="ml-phone-meta" title={styleName(styles.get(piece.style))}
                  >{styleText} · {formatLength(piece.seconds)} · {t('bpmValue', {
                    n: number.format(piece.bpm),
                  })}</span
                >
                <span class="ml-col-moods"
                  >{#each piece.moods.slice(0, 3) as mood (mood)}<a
                      class="ml-tag"
                      href={href(valueView('mood', mood))}
                      onclick={(event) => follow(event, valueView('mood', mood))}
                      >{valueLabel('mood', mood)}</a
                    >{/each}</span
                >
                <span class="ml-col-num">{formatLength(piece.seconds)}</span>
                <span class="ml-col-num" title={t('bpmValue', { n: number.format(piece.bpm) })}
                  >{number.format(piece.bpm)}</span
                >
                {#if piece.collection}
                  <!-- a composer is not a filter value -->
                  <!-- the short name where space is tight; the full one on hover and for readers -->
                  <span class="ml-col-author" title={composer}
                    ><span aria-hidden="true"
                      >{composerName(author, composers, { short: true })}</span
                    ><span class="ml-sr">{composer}</span></span
                  >
                {:else}
                  <a
                    class="ml-col-author"
                    href={href(valueView('author', author))}
                    title={author}
                    onclick={(event) => follow(event, valueView('author', author))}>{author}</a
                  >
                {/if}
                <button
                  type="button"
                  class="ml-open"
                  title={t('openTitle', { name })}
                  aria-label={t('openTitle', { name })}
                  disabled={opening === piece.id}
                  onclick={() => void open(piece)}>{t('open')}</button
                >
              </li>
            {/each}
          </ul>
          {#if visible < shown.length}
            <div class="ml-more" bind:this={sentinel}>
              <button type="button" class="ml-text-button" onclick={() => (visible += PAGE)}
                >{t('showMore')}</button
              >
            </div>
          {/if}
        {/if}
      </section>
    {/if}
  </div>
</dialog>

<style>
  .music-library {
    width: min(1600px, calc(100vw - 32px));
    max-width: none;
    height: min(1000px, calc(100dvh - 48px));
    max-height: none;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
    overflow: hidden;
    font-size: 13px;
  }
  .music-library[open] {
    display: flex;
    flex-direction: column;
  }
  .music-library::backdrop {
    background: var(--color-bg-overlay);
  }
  .music-library :global(svg) {
    width: 16px;
    height: 16px;
    flex: none;
  }
  button,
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
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 16px 20px 10px;
  }
  .ml-title {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px 12px;
    min-width: 0;
  }
  h2 {
    margin: 0;
    font-size: 19px;
    font-weight: 650;
  }
  .ml-count {
    color: var(--text-tertiary);
  }
  .ml-icon-button {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent;
  }
  .ml-icon-button:hover {
    background: var(--hover);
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
  .ml-filters,
  .ml-chosen {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 10px 20px 0;
  }
  .ml-divider {
    width: 1px;
    height: 20px;
    margin: 0 4px;
    background: var(--border);
  }
  .ml-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 30px;
    padding: 4px 10px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface);
    color: var(--text-secondary);
    white-space: nowrap;
  }
  .ml-chip:hover {
    background: var(--hover);
    color: var(--text);
  }
  .ml-chip[aria-pressed='true'],
  .ml-chip[aria-current='page'],
  .ml-chosen-chip {
    border-color: var(--kind-music-accent);
    background: var(--kind-music-accent);
    color: var(--kind-music-on-accent);
  }
  .ml-chip[aria-pressed='true'] .ml-n,
  .ml-chip[aria-current='page'] .ml-n {
    color: inherit;
  }
  .ml-chip[aria-pressed='true'] .ml-badge {
    background: var(--kind-music-on-accent);
    color: var(--kind-music-accent);
  }
  .ml-chosen-chip svg {
    width: 12px;
    height: 12px;
  }
  .ml-badge {
    min-width: 18px;
    padding: 0 5px;
    border-radius: 999px;
    background: var(--kind-music-accent);
    color: var(--kind-music-on-accent);
    font-size: 11px;
    text-align: center;
  }
  .ml-caret {
    width: 12px;
    height: 12px;
  }
  .ml-n {
    color: var(--text-tertiary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .ml-facet {
    position: relative;
  }
  .ml-popover {
    position: absolute;
    top: calc(100% + 6px);
    inset-inline-start: 0;
    z-index: 5;
    width: min(420px, calc(100vw - 48px));
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .ml-popover-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    max-height: 280px;
    overflow-y: auto;
  }
  .ml-popover-actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 10px;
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
  .ml-list {
    --ml-columns: 36px minmax(130px, 2fr) minmax(100px, 1.3fr) minmax(60px, 1.6fr) 52px 48px 130px
      64px;
    flex: 1;
    min-width: 0;
    overflow-y: auto;
  }
  .ml-rows {
    margin: 0;
    padding: 0 0 16px;
    list-style: none;
  }
  .ml-row {
    display: grid;
    grid-template-columns: var(--ml-columns);
    align-items: center;
    gap: 12px;
    padding: 6px 16px;
    border-bottom: 1px solid var(--border-subtle);
  }
  .ml-row:not(.ml-head):hover,
  .ml-row.is-playing {
    background: var(--surface-subtle);
  }
  .ml-head {
    position: sticky;
    top: 0;
    z-index: 1;
    padding-block: 8px;
    background: var(--surface);
    color: var(--text-tertiary);
    font-size: 12px;
  }
  .ml-play {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 50%;
    background: var(--surface);
    color: var(--kind-music-accent);
  }
  .ml-play:hover,
  .is-playing .ml-play {
    border-color: var(--kind-music-accent);
    background: var(--kind-music-accent);
    color: var(--kind-music-on-accent);
  }
  .ml-play svg {
    width: 14px;
    height: 14px;
  }
  .ml-spinner circle {
    stroke-dasharray: 26 12;
    transform-origin: center;
    animation: ml-spin 0.9s linear infinite;
  }
  @keyframes ml-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .ml-spinner circle {
      animation-duration: 2.4s;
    }
  }
  .ml-name {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-weight: 600;
  }
  .ml-name-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* read by screen readers, not shown */
  .ml-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .ml-loop {
    flex: none;
    padding: 1px 6px;
    border: 1px solid var(--kind-music-accent);
    border-radius: 999px;
    color: var(--kind-music-accent);
    font-size: 11px;
    font-weight: 600;
  }
  .ml-col-style,
  .ml-col-author {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
  }
  a.ml-col-style:hover,
  a.ml-col-author:hover {
    color: var(--text);
    text-decoration: underline;
  }
  .ml-col-moods {
    display: flex;
    gap: 4px;
    min-width: 0;
    overflow: hidden;
  }
  .ml-col-style.ml-style-path {
    white-space: normal;
    overflow-wrap: anywhere;
    font-size: 12px;
    line-height: 1.35;
  }
  .ml-tag {
    flex: none;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border-subtle);
    color: var(--text-secondary);
    font-size: 12px;
  }
  a.ml-tag:hover {
    background: var(--hover);
    color: var(--text);
  }
  .ml-col-num {
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
    text-align: end;
  }
  .ml-open {
    padding: 5px 14px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    font-weight: 600;
  }
  .ml-open:hover:not(:disabled) {
    border-color: var(--kind-music-accent);
    background: var(--hover);
  }
  .ml-phone-meta {
    display: none;
  }
  .ml-more {
    display: flex;
    justify-content: center;
    padding: 8px 0 20px;
  }

  @media (max-width: 1040px) {
    .ml-list {
      --ml-columns: 36px minmax(140px, 2fr) minmax(110px, 1.3fr) 52px 48px 64px;
    }
    .ml-col-moods,
    .ml-col-author {
      display: none;
    }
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
    .ml-filters,
    .ml-chosen {
      padding: 8px 16px 0;
      flex-wrap: nowrap;
      overflow-x: auto;
    }
    .ml-facet {
      position: static;
    }
    .ml-popover {
      position: fixed;
      top: auto;
      bottom: 0;
      inset-inline: 0;
      width: auto;
      border-radius: 14px 14px 0 0;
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
    .ml-head {
      display: none;
    }
    .ml-row {
      grid-template-columns: 36px minmax(0, 1fr) auto;
      grid-template-areas:
        'play name open'
        'play meta open';
      row-gap: 2px;
      padding: 8px 16px;
    }
    .ml-play {
      grid-area: play;
    }
    .ml-name {
      grid-area: name;
    }
    .ml-open {
      grid-area: open;
    }
    .ml-phone-meta {
      grid-area: meta;
      display: block;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--text-secondary);
      font-size: 12px;
    }
    .ml-col-style,
    .ml-col-num {
      display: none;
    }
  }
</style>
