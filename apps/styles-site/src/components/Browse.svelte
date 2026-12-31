<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Home's browser (docs/spec/styles-site.md, Browsing the styles): search, the picker's
  // filters and pages over `browse-<lang>.json`, the view in the address. It is drawn on the
  // server in its final layout, with the page's static list (`children`) as its results, so the
  // first paint is the page's final layout; once its index has loaded it draws the results of
  // any other view itself. A family and a
  // sub-category have a page of their own: a view of another one (or none, from such a page)
  // opens that page instead of changing this one (Family page, Sub-category page).
  import { onMount, tick, untrack, type Snippet } from 'svelte'
  import type { OccasionLinks, OccasionStrings } from '../lib/occasion.svelte'
  import OccasionMenu from './OccasionMenu.svelte'
  import { onStyleFavourites, readStyleFavourites } from '@gladoffice/ui/style-favourites'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import {
    chooseOpen,
    favouriteRows,
    filterRows,
    isOpen,
    known,
    readOpen,
    toggleOpen,
    writeOpen,
    pageOf,
    pagerNumbers,
    pictureAt,
    rowPicture,
    subcategories,
    swatchOf,
    type BrowseDefs,
    type OpenChoices,
    type Row,
  } from '../lib/browse'
  import { fold, matches, queryExpansion, type Entry } from '../lib/search-core'
  import type { Expansion } from '@gladoffice/artboard/search/expand'
  import {
    AXES,
    browseUrl,
    favouritesPath,
    isFiltering,
    langRoot,
    pageKey,
    readBrowse,
    type Axis,
    type BrowseState,
  } from '../lib/urls'

  interface Props {
    lang: string
    defs: BrowseDefs
    /** `browse-<lang>.json`, `search-<lang>.json` and `synonyms-<lang>.json` */
    index: string
    search: string
    synonyms: string
    pictureSites: string[]
    /**
     * the family or sub-category this page is (`<family>`, `<family>/<sub>`), `favourites` for
     * the Favourites page, or '' for Home
     */
    subPage: string
    /** Home's or the family's page this is (1 on a sub-category's page) */
    page: number
    /** each `<family>/<sub>`'s count of styles: the sidebar before the index has loaded */
    tally: Record<string, number>
    /** the page's static list and pager: the results while the view is this page's own */
    children?: Snippet
    /** the page's heading, over the results column (Layout) */
    heading?: Snippet
    /** the occasion status and menu beside the search box (Today's style, The occasion menu) */
    occasionStrings: OccasionStrings
    occasionLinks: OccasionLinks
    strings: Record<
      | 'searchLabel'
      | 'searchPlaceholder'
      | 'all'
      | 'families'
      | 'filters'
      | 'subcategories'
      | 'showSubcategories'
      | 'hideSubcategories'
      | 'results_one'
      | 'results_other'
      | 'pages'
      | 'previousPage'
      | 'nextPage'
      | 'pageNumber'
      | 'any'
      | 'era'
      | 'region'
      | 'use'
      | 'complexity'
      | 'upTo'
      | 'mood'
      | 'clear'
      | 'none'
      | 'favourites'
      | 'favouriteAdd'
      | 'favouriteRemove'
      | 'favouritesEmpty',
      string
    >
  }
  let {
    lang,
    defs,
    index,
    search,
    synonyms,
    pictureSites,
    subPage,
    page: staticPage,
    tally,
    children,
    heading,
    occasionStrings,
    occasionLinks,
    strings,
  }: Props = $props()

  const fill = (text: string, values: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all))
  const num = (n: number) => n.toLocaleString(lang)

  let rows = $state.raw<Row[]>([])
  let entries = $state.raw<Entry[] | undefined>(undefined)
  let expansion = $state.raw<Expansion | undefined>()
  let ready = $state(false)
  /** the view of this static page, as the server drew it */
  const own = untrack((): BrowseState => {
    if (subPage === 'favourites') return { favourites: true, page: 1 }
    const [family, sub] = subPage.split('/')
    if (family && sub) return { family, sub, page: 1 }
    return family ? { family, page: staticPage } : { page: staticPage }
  })
  let view = $state<BrowseState>({ ...own })
  let panelOpen = $state(false)
  /** the visitor's favourite styles (Favourites), read once the page runs */
  let favourites = $state.raw<string[]>([])
  let mounted = $state(false)
  let top: HTMLElement | undefined = $state()
  let side: HTMLElement | undefined = $state()

  const family = $derived(defs.families.find((f) => f.id === view.family))
  /** each `<family>/<sub>`'s count: the index's once loaded, else the page's own (the same) */
  const tallied = $derived.by(() => {
    if (!ready) return new Map(Object.entries(tally))
    const out = new Map<string, number>()
    for (const r of rows) out.set(r[2], (out.get(r[2]) ?? 0) + 1)
    return out
  })
  const total = $derived([...tallied.values()].reduce((a, n) => a + n, 0))
  const counts = $derived.by(() => {
    const out = new Map<string, number>()
    for (const [c, n] of tallied) out.set(c.split('/')[0]!, (out.get(c.split('/')[0]!) ?? 0) + n)
    return out
  })
  /** each family's sub-categories that have styles, with their counts */
  const subsOf = $derived.by(() => {
    const out = new Map<string, ReturnType<typeof subcategories>>()
    const each = function* () {
      for (const [c, n] of tallied) for (let i = 0; i < n; i++) yield c
    }
    for (const c of subcategories(defs, each()))
      out.set(c.family, [...(out.get(c.family) ?? []), c])
    return out
  })
  const openSubs = $derived(family ? (subsOf.get(family.id) ?? []) : [])
  /** the visitor's open and closed families in the sidebar, for the tab (Layout) */
  let openChoices = $state.raw<OpenChoices>({})
  const session = () => sessionStorage
  function toggleFamily(id: string) {
    openChoices = toggleOpen(openChoices, id, view.family)
    writeOpen(session, openChoices)
  }
  // choosing a family by its name (or arriving on it) opens it again
  const chosen = $derived(view.family)
  $effect(() => {
    const family = chosen
    untrack(() => {
      const next = chooseOpen(openChoices, family)
      if (next === openChoices) return
      openChoices = next
      writeOpen(session, next)
    })
  })
  const query = $derived(view.q?.trim() ? fold(view.q) : '')
  const matched = $derived.by(() => {
    const filtered = view.favourites
      ? favouriteRows(rows, favourites, view)
      : filterRows(rows, view)
    if (!query) return filtered
    if (!entries) return []
    const keep = new Set(filtered.map((r) => r[0]))
    const byId = new Map(filtered.map((r) => [r[0], r]))
    return matches(entries, query, expansion)
      .filter((e) => keep.has(e[0]))
      .map((e) => byId.get(e[0])!)
  })
  const shown = $derived(pageOf(matched, view.page))
  /**
   * this page's own view: its static list stays (the same styles, nothing redrawn); the
   * Favourites page's static content is only its note without JavaScript
   */
  const atStatic = $derived(
    !ready || (!view.favourites && browseUrl(lang, view) === browseUrl(lang, own)),
  )
  /** the filters of the panel: the number on the Filters button */
  const active = $derived(
    [view.era, view.region, view.use, view.complexity].filter((v) => v !== undefined && v !== '')
      .length + AXES.filter((a) => view.mood?.[a]).length,
  )
  /** before the index has loaded: the static list's count */
  const listed = $derived(
    ready
      ? matched.length
      : subPage === 'favourites'
        ? 0
        : subPage.includes('/')
          ? (tallied.get(subPage) ?? 0)
          : subPage
            ? (counts.get(subPage) ?? 0)
            : total,
  )
  const resultCount = $derived(
    fill(
      new Intl.PluralRules(lang).select(listed) === 'one'
        ? strings.results_one
        : strings.results_other,
      { count: num(listed) },
    ),
  )

  function loadSearch() {
    if (entries) return
    fetch(search)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: Entry[]) => (entries = data))
      .catch(() => (entries = []))
    // without synonyms the search still answers as typed
    if (!expansion)
      fetch(synonyms)
        .then((r) => (r.ok ? r.json() : {}))
        .then((table) => (expansion = queryExpansion(table)))
        .catch(() => {})
  }

  function fromAddress() {
    const read = known(readBrowse(location.pathname, location.search), defs)
    view = read
    if (read.q) loadSearch()
    return read
  }

  /** a new view: page 1 unless only the page changed; one history entry per change */
  function go(next: BrowseState, options: { push?: boolean; scroll?: boolean } = {}) {
    const url = browseUrl(lang, next)
    // another family or sub-category, or none from such a page: that page
    if (pageKey(next) !== subPage) return location.assign(url)
    view = next
    if (next.q) loadSearch()
    if (url !== location.pathname + location.search) {
      if (options.push === false) history.replaceState(null, '', url)
      else history.pushState(null, '', url)
    }
    if (!options.scroll || !top) return
    if (top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: 'start' })
    // from the pager to the new page's first style, for the keyboard and a screen reader
    void tick().then(() =>
      top?.querySelector<HTMLElement>('.style-card')?.focus({ preventScroll: true }),
    )
  }
  const set = (patch: Partial<BrowseState>) => go({ ...view, ...patch, page: 1 })

  const plain = (event: MouseEvent) =>
    !event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

  let typing = false
  function onQuery(value: string) {
    // the first keystroke of a query pushes an entry, the next ones replace it
    go({ ...view, q: value || undefined, page: 1 }, { push: !typing })
    typing = true
  }

  function setMood(axis: Axis, value: number) {
    const mood = { ...view.mood, [axis]: value }
    if (!value) delete mood[axis]
    set({ mood: Object.keys(mood).length ? mood : undefined })
  }

  onMount(() => {
    favourites = readStyleFavourites()
    mounted = true
    const stopFavourites = onStyleFavourites((ids) => (favourites = ids))
    const first = fromAddress()
    openChoices = chooseOpen(readOpen(session), first.family)
    // an older address with a family or a sub-category in the query: its page
    if (pageKey(first) !== subPage) return location.replace(browseUrl(lang, first))
    // an address with filters opens the panel on a phone, and loses the static page's anchor
    panelOpen = active > 0
    if (isFiltering(first)) history.replaceState(null, '', browseUrl(lang, first))
    const onPop = () => {
      typing = false
      fromAddress()
    }
    addEventListener('popstate', onPop)
    let gone = false
    fetch(index)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: Row[]) => {
        if (gone) return
        rows = data
        ready = true
        document.body.classList.add('browse-live')
      })
      .catch(() => {})
    return () => {
      gone = true
      stopFavourites()
      removeEventListener('popstate', onPop)
    }
  })

  // the current tab and chip in view where their row scrolls sideways (a phone)
  $effect(() => {
    void [ready, view.family, view.sub]
    for (const row of side?.querySelectorAll<HTMLElement>('.families, .subs-row') ?? []) {
      const current = row.querySelector<HTMLElement>('[aria-current], .open')
      if (!current || row.scrollWidth <= row.clientWidth) continue
      const at = current.getBoundingClientRect()
      const box = row.getBoundingClientRect()
      row.scrollLeft += at.left - box.left - (box.width - at.width) / 2
    }
  })

  // Chromium leaves a half-hidden link of a scrolling row where it is when Tab reaches it; a
  // click's focus must not move the link away from under the pointer
  function showTab(event: FocusEvent) {
    const link = (event.target as HTMLElement).closest('a:focus-visible')
    link?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  // a family links its page (`familyLink`)
  const tabHref = (id?: string) => browseUrl(lang, { family: id, page: 1 })
  const subHref = (family: string, sub: string) =>
    browseUrl(lang, { ...view, favourites: undefined, family, sub, page: 1 })
  /** the filters cleared, on this page (the Favourites page keeps its favourites) */
  const cleared = (): BrowseState => (view.favourites ? { favourites: true, page: 1 } : { page: 1 })
  const pageHref = (n: number) => browseUrl(lang, { ...view, page: n })
  const cardHref = (id: string) => `${langRoot(lang)}${id}`
</script>

<div class="browse" bind:this={top}>
  {@render heading?.()}
  <div class="browse-search">
    <label class="sr" for="browse-q">{strings.searchLabel}</label>
    <span class="browse-q">
      <!-- decorative: the search runs as the visitor types -->
      <svg class="browse-q-icon" viewBox="0 0 24 24" aria-hidden="true"
        ><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"
        ></circle><path
          d="M16 16l4.5 4.5"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        ></path></svg
      >
      <input
        id="browse-q"
        type="search"
        autocomplete="off"
        spellcheck="false"
        placeholder={strings.searchPlaceholder}
        value={view.q ?? ''}
        oninput={(e) => onQuery(e.currentTarget.value)}
        onblur={() => (typing = false)}
      />
    </span>
    <!-- inert, not disabled, until the island runs: a choice made before would be lost, and a
         disabled look would flash on every page load -->
    <button
      type="button"
      class="browse-toggle"
      inert={!mounted}
      aria-expanded={panelOpen}
      aria-controls="browse-panel"
      onclick={() => (panelOpen = !panelOpen)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"
        ><path
          d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
        ></path><circle cx="16" cy="6" r="2" fill="none" stroke="currentColor" stroke-width="1.8"
        ></circle><circle cx="10" cy="12" r="2" fill="none" stroke="currentColor" stroke-width="1.8"
        ></circle><circle cx="18" cy="18" r="2" fill="none" stroke="currentColor" stroke-width="1.8"
        ></circle></svg
      >
      {strings.filters}{#if active}<span class="browse-badge">{num(active)}</span>{/if}
    </button>
    <OccasionMenu {lang} strings={occasionStrings} links={occasionLinks} />
  </div>

  <aside class="browse-side" aria-label={strings.filters} bind:this={side} onfocusin={showTab}>
    <nav class="families" aria-label={strings.families}>
      <!-- the visitor's favourites (Favourites), their count once the page runs -->
      <a
        class="family-tab fav-tab"
        href={favouritesPath(lang)}
        aria-current={view.favourites ? 'true' : undefined}
        onclick={(e) => {
          if (!plain(e)) return
          e.preventDefault()
          go({ favourites: true, page: 1 })
        }}
        ><svg viewBox="0 0 24 24" aria-hidden="true"
          ><path
            d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linejoin="round"
          ></path></svg
        >{strings.favourites}
        {#if mounted}<span data-fav-count>{num(favourites.length)}</span>{/if}</a
      >
      <a
        class="family-tab"
        href={tabHref()}
        aria-current={!view.family && !view.favourites ? 'true' : undefined}
        onclick={(e) => {
          if (!plain(e)) return
          e.preventDefault()
          set({ family: undefined, sub: undefined, favourites: undefined })
        }}>{strings.all} <span>{num(total)}</span></a
      >
      {#each defs.families.filter((f) => counts.get(f.id)) as f (f.id)}
        {@const subs = subsOf.get(f.id) ?? []}
        {@const open = subs.length > 0 && isOpen(openChoices, f.id, view.family)}
        <div class="family-row">
          <a
            class="family-tab"
            class:open={view.family === f.id && !!view.sub}
            href={tabHref(f.id)}
            aria-current={view.family === f.id && !view.sub ? 'true' : undefined}
            onclick={(e) => {
              if (!plain(e)) return
              e.preventDefault()
              set({ family: f.id, sub: undefined, favourites: undefined })
            }}>{f.name} <span>{num(counts.get(f.id) ?? 0)}</span></a
          >
          <!-- its own show/hide, apart from choosing it (a wide screen) -->
          {#if subs.length}
            {@const label = fill(open ? strings.hideSubcategories : strings.showSubcategories, {
              family: f.name,
            })}
            <button
              type="button"
              class="sub-toggle"
              aria-expanded={open}
              aria-controls="subs-{f.id}"
              aria-label={label}
              title={label}
              onclick={() => toggleFamily(f.id)}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true"
                ><path
                  d="M4 6l4 4 4-4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                ></path></svg
              >
            </button>
          {/if}
        </div>
        <!-- the accordion: an open family's sub-categories under it (a wide screen) -->
        {#if open}
          <ul class="subs" id="subs-{f.id}" aria-label={strings.subcategories}>
            {#each subs as c (c.id)}
              <li>{@render subTab(c)}</li>
            {/each}
          </ul>
        {/if}
      {/each}
    </nav>
    <!-- the same sub-categories as a row of chips (a phone) -->
    {#if openSubs.length}
      <nav class="subs-row" aria-label={strings.subcategories}>
        {#each openSubs as c (c.id)}
          {@render subTab(c)}
        {/each}
      </nav>
    {/if}

    <div class="browse-panel" id="browse-panel" class:open={panelOpen} inert={!mounted}>
      {@render select(strings.era, 'era', view.era, defs.era)}
      {@render select(strings.region, 'region', view.region, defs.regions)}
      {@render select(strings.use, 'use', view.use, defs.uses)}
      <div class="browse-field">
        <span id="browse-complexity-label">{strings.complexity}</span>
        <Select
          class="browse-select"
          data-filter="complexity"
          labelledby="browse-complexity-label"
          value={view.complexity === undefined ? '' : String(view.complexity)}
          options={[
            { value: '', label: strings.any },
            ...[1, 2, 3, 4, 5].map((n) => ({
              value: String(n),
              label: fill(strings.upTo, { n: num(n) }),
            })),
          ]}
          onchange={(e) =>
            set({
              complexity: e.currentTarget.value ? Number(e.currentTarget.value) : undefined,
            })}
        />
      </div>
      <fieldset class="browse-mood">
        <legend>{strings.mood}</legend>
        {#each defs.axes as axis (axis.id)}
          {@const value = view.mood?.[axis.id] ?? 0}
          <label class="browse-axis" data-axis={axis.id}>
            <span class="sr">{axis.low} – {axis.high}</span>
            <input
              type="range"
              min="-2"
              max="2"
              step="1"
              {value}
              aria-valuetext={value === 0
                ? strings.any
                : `${value < 0 ? axis.low : axis.high} ${Math.abs(value)}`}
              onchange={(e) => setMood(axis.id, Number(e.currentTarget.value))}
            />
            <span class="browse-poles" aria-hidden="true">
              <span class:on={value < 0}>{axis.low}</span>
              <span class:on={value > 0}>{axis.high}</span>
            </span>
          </label>
        {/each}
      </fieldset>
      {#if isFiltering(view)}
        <button type="button" class="browse-clear" onclick={() => go(cleared())}>
          {strings.clear}
        </button>
      {/if}
    </div>
  </aside>

  <div class="browse-results">
    <p class="browse-count" aria-live="polite">{resultCount}</p>

    {#if ready && view.favourites && favourites.length === 0}
      <div class="browse-none" data-favourites-empty>
        <p>{strings.favouritesEmpty}</p>
      </div>
    {:else if ready && matched.length === 0 && (!query || entries)}
      <div class="browse-none">
        <p>{strings.none}</p>
        <button type="button" class="browse-clear" onclick={() => go(cleared())}>
          {strings.clear}
        </button>
      </div>
    {/if}

    {#if atStatic}
      {@render children?.()}
    {:else}
      <div class="catalogue">
        <ul class="style-cards">
          {#each shown.items as row (row[0])}
            <li>
              <a class="style-card" href={cardHref(row[0])} style={swatchOf(row[9])}>
                {#if row[8]}
                  <img
                    src={pictureAt(pictureSites, rowPicture(row), true)}
                    alt=""
                    width="600"
                    height="400"
                    loading="lazy"
                    decoding="async"
                    crossorigin="anonymous"
                  />
                {/if}
                <span class="style-card-name">{row[1]}</span>
              </a>
              <!-- its star, beside the link (lib/stars.ts shows it) -->
              <button
                type="button"
                class="fav-btn"
                data-fav={row[0]}
                data-add={fill(strings.favouriteAdd, { name: row[1] })}
                data-remove={fill(strings.favouriteRemove, { name: row[1] })}
                aria-pressed={favourites.includes(row[0])}
                aria-label={fill(
                  favourites.includes(row[0]) ? strings.favouriteRemove : strings.favouriteAdd,
                  { name: row[1] },
                )}
                ><svg viewBox="0 0 24 24" aria-hidden="true"
                  ><path
                    d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linejoin="round"
                  ></path></svg
                ></button
              >
            </li>
          {/each}
        </ul>
      </div>

      {#if shown.pages > 1}
        {@const page = Math.min(view.page, shown.pages)}
        <nav class="pager" aria-label={strings.pages}>
          {#if page > 1}
            <a
              class="pager-step"
              href={pageHref(page - 1)}
              onclick={(e) => {
                if (!plain(e)) return
                e.preventDefault()
                go({ ...view, page: page - 1 }, { scroll: true })
              }}>{strings.previousPage}</a
            >
          {:else}
            <span class="pager-step" aria-disabled="true">{strings.previousPage}</span>
          {/if}
          <ol>
            {#each pagerNumbers(page, shown.pages) as n, i (`${n}-${i}`)}
              {#if n === 0}
                <li class="pager-gap" aria-hidden="true">…</li>
              {:else}
                <li>
                  <a
                    href={pageHref(n)}
                    aria-current={n === page ? 'page' : undefined}
                    aria-label={fill(strings.pageNumber, { n: num(n) })}
                    onclick={(e) => {
                      if (!plain(e)) return
                      e.preventDefault()
                      go({ ...view, page: n }, { scroll: true })
                    }}>{num(n)}</a
                  >
                </li>
              {/if}
            {/each}
          </ol>
          {#if page < shown.pages}
            <a
              class="pager-step"
              href={pageHref(page + 1)}
              onclick={(e) => {
                if (!plain(e)) return
                e.preventDefault()
                go({ ...view, page: page + 1 }, { scroll: true })
              }}>{strings.nextPage}</a
            >
          {:else}
            <span class="pager-step" aria-disabled="true">{strings.nextPage}</span>
          {/if}
        </nav>
      {/if}
    {/if}
  </div>
</div>

{#snippet subTab(c: { family: string; id: string; name: string; count: number })}
  <a
    class="sub-tab"
    href={subHref(c.family, c.id)}
    aria-current={view.family === c.family && view.sub === c.id ? 'page' : undefined}
    onclick={(e) => {
      if (!plain(e)) return
      e.preventDefault()
      set({ family: c.family, sub: c.id, favourites: undefined })
    }}>{c.name} <span>{num(c.count)}</span></a
  >
{/snippet}

{#snippet select(
  label: string,
  key: 'era' | 'region' | 'use',
  value: string | undefined,
  options: { id: string; name: string }[],
)}
  <div class="browse-field">
    <span id="browse-{key}-label">{label}</span>
    <Select
      class="browse-select"
      data-filter={key}
      labelledby="browse-{key}-label"
      value={value ?? ''}
      options={[
        { value: '', label: strings.any },
        ...options.map((option) => ({ value: option.id, label: option.name })),
      ]}
      onchange={(e) => set({ [key]: e.currentTarget.value || undefined })}
    />
  </div>
{/snippet}
