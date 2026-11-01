<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Home's browser (docs/spec/styles-site.md, Browsing the styles): search, the picker's
  // filters and pages over `browse-<lang>.json`, the view in the address. It replaces the
  // static list once its index has loaded; without it the static pages stay. A sub-category
  // has a page of its own: a view of another one (or none, from a sub-category's page) opens
  // that page instead of changing this one (Sub-category page).
  import { onMount, untrack } from 'svelte'
  import type { OccasionLinks, OccasionStrings } from '../lib/occasion.svelte'
  import OccasionMenu from './OccasionMenu.svelte'
  import {
    chooseOpen,
    filterRows,
    isOpen,
    known,
    readOpen,
    toggleOpen,
    writeOpen,
    pageOf,
    pagerNumbers,
    pictureAt,
    rowFamily,
    rowPicture,
    runs,
    subcategories,
    swatchOf,
    type BrowseDefs,
    type OpenChoices,
    type Row,
  } from '../lib/browse'
  import { fold, matches, type Entry } from '../lib/search-core'
  import {
    AXES,
    browseUrl,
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
    /** `browse-<lang>.json` and `search-<lang>.json` */
    index: string
    search: string
    pictureSites: string[]
    /** the sub-category this page is (`<family>/<sub>`), or '' for Home */
    subPage: string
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
      | 'none',
      string
    >
  }
  let {
    lang,
    defs,
    index,
    search,
    pictureSites,
    subPage,
    occasionStrings,
    occasionLinks,
    strings,
  }: Props = $props()

  const fill = (text: string, values: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all))
  const num = (n: number) => n.toLocaleString(lang)

  let rows = $state.raw<Row[]>([])
  let entries = $state.raw<Entry[] | undefined>(undefined)
  let ready = $state(false)
  let view = $state<BrowseState>({ page: 1 })
  let panelOpen = $state(false)
  let top: HTMLElement | undefined = $state()
  let side: HTMLElement | undefined = $state()

  const familyNames = $derived(new Map(defs.families.map((f) => [f.id, f.name])))
  const family = $derived(defs.families.find((f) => f.id === view.family))
  const counts = $derived.by(() => {
    const out = new Map<string, number>()
    for (const r of rows) out.set(rowFamily(r), (out.get(rowFamily(r)) ?? 0) + 1)
    return out
  })
  /** each family's sub-categories that have styles, with their counts */
  const subsOf = $derived.by(() => {
    const out = new Map<string, ReturnType<typeof subcategories>>()
    for (const c of subcategories(
      defs,
      rows.map((r) => r[2]),
    ))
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
    const filtered = filterRows(rows, view)
    if (!query) return filtered
    if (!entries) return []
    const keep = new Set(filtered.map((r) => r[0]))
    const byId = new Map(filtered.map((r) => [r[0], r]))
    return matches(entries, query)
      .filter((e) => keep.has(e[0]))
      .map((e) => byId.get(e[0])!)
  })
  const shown = $derived(pageOf(matched, view.page))
  // a sub-category's page names it: no family heading over its styles
  const groups = $derived(
    query || view.sub ? [{ family: '', items: shown.items }] : runs(shown.items, rowFamily),
  )
  /** the filters of the panel: the number on the Filters button */
  const active = $derived(
    [view.era, view.region, view.use, view.complexity].filter((v) => v !== undefined && v !== '')
      .length + AXES.filter((a) => view.mood?.[a]).length,
  )
  const resultCount = $derived(
    fill(
      new Intl.PluralRules(lang).select(matched.length) === 'one'
        ? strings.results_one
        : strings.results_other,
      { count: num(matched.length) },
    ),
  )

  function loadSearch() {
    if (entries) return
    fetch(search)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: Entry[]) => (entries = data))
      .catch(() => (entries = []))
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
    // another sub-category, or none from a sub-category's page: that page
    if (pageKey(next) !== subPage) return location.assign(url)
    view = next
    if (next.q) loadSearch()
    if (url !== location.pathname + location.search) {
      if (options.push === false) history.replaceState(null, '', url)
      else history.pushState(null, '', url)
    }
    if (options.scroll && top && top.getBoundingClientRect().top < 0)
      top.scrollIntoView({ block: 'start' })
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
    const first = fromAddress()
    openChoices = chooseOpen(readOpen(session), first.family)
    // an older address with a sub-category in the query: its page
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

  const tabHref = (id?: string) => browseUrl(lang, { family: id, page: 1 })
  const subHref = (family: string, sub: string) =>
    browseUrl(lang, { ...view, family, sub, page: 1 })
  const pageHref = (n: number) => browseUrl(lang, { ...view, page: n })
  const cardHref = (id: string) => `${langRoot(lang)}${id}`
</script>

{#if ready}
  <div class="browse" bind:this={top}>
    <div class="browse-search">
      <label class="sr" for="browse-q">{strings.searchLabel}</label>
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
      <button
        type="button"
        class="browse-toggle"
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
          ></circle><circle
            cx="10"
            cy="12"
            r="2"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
          ></circle><circle
            cx="18"
            cy="18"
            r="2"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
          ></circle></svg
        >
        {strings.filters}{#if active}<span class="browse-badge">{num(active)}</span>{/if}
      </button>
      <OccasionMenu {lang} strings={occasionStrings} links={occasionLinks} />
    </div>

    <aside class="browse-side" aria-label={strings.filters} bind:this={side}>
      <nav class="families" aria-label={strings.families}>
        <a
          class="family-tab"
          href={tabHref()}
          aria-current={!view.family ? 'true' : undefined}
          onclick={(e) => {
            if (!plain(e)) return
            e.preventDefault()
            set({ family: undefined, sub: undefined })
          }}>{strings.all} <span>{num(rows.length)}</span></a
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
                set({ family: f.id, sub: undefined })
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

      <div class="browse-panel" id="browse-panel" class:open={panelOpen}>
        {@render select(strings.era, 'era', view.era, defs.era)}
        {@render select(strings.region, 'region', view.region, defs.regions)}
        {@render select(strings.use, 'use', view.use, defs.uses)}
        <label class="browse-field">
          <span>{strings.complexity}</span>
          <select
            data-filter="complexity"
            value={view.complexity === undefined ? '' : String(view.complexity)}
            onchange={(e) =>
              set({
                complexity: e.currentTarget.value ? Number(e.currentTarget.value) : undefined,
              })}
          >
            <option value="">{strings.any}</option>
            {#each [1, 2, 3, 4, 5] as n (n)}
              <option value={String(n)}>{fill(strings.upTo, { n: num(n) })}</option>
            {/each}
          </select>
        </label>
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
          <button type="button" class="browse-clear" onclick={() => go({ page: 1 })}>
            {strings.clear}
          </button>
        {/if}
      </div>
    </aside>

    <div class="browse-results">
      <p class="browse-count" aria-live="polite">{resultCount}</p>

      {#if matched.length === 0 && (!query || entries)}
        <div class="browse-none">
          <p>{strings.none}</p>
          <button type="button" class="browse-clear" onclick={() => go({ page: 1 })}>
            {strings.clear}
          </button>
        </div>
      {/if}

      <div class="catalogue">
        {#each groups as g, i (`${g.family}-${i}`)}
          <section class="family">
            {#if g.family}<h2>{familyNames.get(g.family) ?? g.family}</h2>{/if}
            <ul class="style-cards">
              {#each g.items as row (row[0])}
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
                </li>
              {/each}
            </ul>
          </section>
        {/each}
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
    </div>
  </div>
{/if}

{#snippet subTab(c: { family: string; id: string; name: string; count: number })}
  <a
    class="sub-tab"
    href={subHref(c.family, c.id)}
    aria-current={view.family === c.family && view.sub === c.id ? 'page' : undefined}
    onclick={(e) => {
      if (!plain(e)) return
      e.preventDefault()
      set({ family: c.family, sub: c.id })
    }}>{c.name} <span>{num(c.count)}</span></a
  >
{/snippet}

{#snippet select(
  label: string,
  key: 'era' | 'region' | 'use',
  value: string | undefined,
  options: { id: string; name: string }[],
)}
  <label class="browse-field">
    <span>{label}</span>
    <select
      data-filter={key}
      value={value ?? ''}
      onchange={(e) => set({ [key]: e.currentTarget.value || undefined })}
    >
      <option value="">{strings.any}</option>
      {#each options as option (option.id)}
        <option value={option.id}>{option.name}</option>
      {/each}
    </select>
  </label>
{/snippet}
