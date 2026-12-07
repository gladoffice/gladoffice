<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The picture browser (docs/spec/libraries.md, 1 and 7; gallery-frame.md, The image library
     browser): the gallery frame without its dialog. The rail lists the 14 subject groups with
     their counts; the top bar has the search box, the Asset, Orientation and Type selects, the
     Color dropdown and Transparent background; the grid of thumbnails grows by 60 as it
     scrolls. A click or Enter chooses. The host gives the first category and search (the
     shell's address) and hears of every change; the shell's library dialog holds it. Its
     strings are its own dictionary. -->
<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import { isColourName } from '@gladoffice/platform/picture-colours.mjs'
  import GalleryColorSelect from '@gladoffice/ui/svelte/GalleryColorSelect.svelte'
  import GalleryFilterSelect from '@gladoffice/ui/svelte/GalleryFilterSelect.svelte'
  import GalleryFilterToggle from '@gladoffice/ui/svelte/GalleryFilterToggle.svelte'
  import GalleryFrame, { type GalleryCategory } from '@gladoffice/ui/svelte/GalleryFrame.svelte'
  import GalleryGrid from '@gladoffice/ui/svelte/GalleryGrid.svelte'
  import { uiLang } from '@gladoffice/i18n/lazy-strings'
  import {
    KINDS,
    loadLibrary,
    ORIENTATIONS,
    PAGE,
    TYPES,
    type BrowseHit,
    type BrowseOptions,
    type LibraryModule,
    type LibraryPick,
    type PictureKind,
  } from './source'
  import { en as ownEn } from './locales/en'
  import { libraryStringsFor, libraryText, type LibraryKey } from './strings'

  let {
    lang,
    category,
    query: initialQuery,
    type: initialType,
    color: initialColour,
    href,
    onView,
    onpick,
    busy = null,
    heading: title,
    headingAside,
  }: {
    /** the interface language */
    lang: string
    /** the chosen subject group (the address's `category`); undefined is All */
    category?: string
    /** the search words (the address's `q`) */
    query?: string
    /** the Type filter's choice (the address's `type`); undefined is Any */
    type?: string
    /** the Color filter's choice (the address's `color`); undefined is Any color */
    color?: string
    /** each rail entry's address: the entries become links */
    href?: (category: string | undefined) => string
    /** the user changed the category, the search, the type or the colour */
    onView?: (view: { category?: string; query: string; type?: string; color?: string }) => void
    /** a picture was chosen (a click, or Enter on its card) */
    onpick: (pick: LibraryPick) => void | Promise<void>
    /** the name of the picture being placed: its card shows busy, the others wait */
    busy?: string | null
    /** the heading under All: the host's title (Image library by default) */
    heading?: string
    /** the host's control at the right of the heading (the shell's mode dropdown) */
    headingAside?: Snippet
  } = $props()

  type Names = Awaited<ReturnType<LibraryModule['pictureNames']>>

  let library = $state.raw<LibraryModule | null>(null)
  let names = $state.raw<Names | null>(null)
  let query = $state(untrack(() => initialQuery ?? ''))
  let kind = $state<PictureKind | ''>('')
  let orientation = $state<BrowseOptions['orientation'] | ''>('')
  /** the Color filter's choice: a colour name, '' for Any color */
  const knownColour = (id: string | undefined) => (isColourName(id) ? id : '')
  let colour = $state(untrack(() => knownColour(initialColour)))
  let cutout = $state(false)
  /** the Type filter's choice: one of TYPES, '' for Any */
  const knownType = (id: string | undefined) => (TYPES.some(([t]) => t === id) ? id! : '')
  let type = $state(untrack(() => knownType(initialType)))
  /** the chosen subject group; undefined is All */
  let group = $state<string | undefined>(untrack(() => category))
  /** each group's count for the filters and the query, without the group */
  let counts = $state.raw<Record<string, number> | null>(null)
  let pictures = $state.raw<BrowseHit[]>([])
  let total = $state(0)
  let loading = $state(false)
  let failed = $state(false)
  /** subject sentences (tooltips) read so far */
  let tips = $state<Record<string, string>>({})
  /** the last request: an older answer is dropped */
  let request = 0
  /** the query the grid shows the pictures of */
  let shown = $state('')

  // the browser's own strings (strings.ts): English at once, the reader's language when loaded
  let own = $state.raw<Record<LibraryKey, string>>(ownEn)
  const lt = (key: LibraryKey, params?: Record<string, string | number>) =>
    libraryText(own, uiLang(lang), key, params)
  const loaded = loadLibrary()
  $effect(() => {
    const code = lang
    void libraryStringsFor(code).then((strings) => {
      if (lang === code) own = strings
    })
    void loaded.then(
      async (module) => {
        const named = await module.pictureNames(code)
        if (lang !== code) return
        names = named
        library = module
      },
      () => (failed = true),
    )
  })

  // the host's category and search follow its address (a link, Back)
  $effect(() => {
    const wanted = category
    untrack(() => {
      if (wanted !== group) group = wanted
    })
  })
  $effect(() => {
    const wanted = knownType(initialType)
    untrack(() => {
      if (wanted !== type) type = wanted
    })
  })
  $effect(() => {
    const wanted = knownColour(initialColour)
    untrack(() => {
      if (wanted !== colour) colour = wanted
    })
  })
  $effect(() => {
    const wanted = initialQuery ?? ''
    untrack(() => {
      // the host may tidy the words (spaces): only other words are a new search
      if (wanted.trim() !== query.trim()) {
        query = wanted
        void search()
      }
    })
  })

  function options(offset: number): BrowseOptions {
    return {
      ...(query.trim() ? { query: query.trim(), lang } : {}),
      ...(kind ? { kinds: [kind] } : {}),
      ...(orientation ? { orientation } : {}),
      ...(colour ? { colour } : {}),
      ...(cutout ? { cutout: true } : {}),
      ...(type ? { type } : {}),
      ...(group ? { group } : {}),
      offset,
      n: PAGE,
    }
  }

  /** the first page for the filters and the query */
  async function search() {
    if (!library) return
    const mine = ++request
    loading = true
    try {
      const wanted = options(0)
      const page = await library.browsePictures(wanted)
      if (mine !== request) return
      pictures = page.pictures
      total = page.total
      counts = page.groups
      shown = wanted.query ?? ''
    } finally {
      if (mine === request) loading = false
    }
  }

  /** the next 60, when the grid is scrolled near its end */
  async function more() {
    if (!library || loading || pictures.length >= total) return
    const mine = ++request
    loading = true
    try {
      const page = await library.browsePictures(options(pictures.length))
      if (mine !== request) return
      pictures = [...pictures, ...page.pictures]
      total = page.total
    } finally {
      if (mine === request) loading = false
    }
  }

  // a new search when a filter changes (the text box waits for a pause in typing)
  $effect(() => {
    void [kind, orientation, colour, cutout, type, group, library]
    untrack(() => void search())
  })
  let typing: ReturnType<typeof setTimeout> | undefined
  function typed() {
    clearTimeout(typing)
    typing = setTimeout(() => void search(), 250)
  }
  $effect(() => () => clearTimeout(typing))

  /** the view the host's address shows: the category, the search, the type and the colour */
  const report = () =>
    onView?.({
      ...(group ? { category: group } : {}),
      query,
      ...(type ? { type } : {}),
      ...(colour ? { color: colour } : {}),
    })

  function onQuery(text: string) {
    query = text
    typed()
    report()
  }

  function onChoose(id: string | undefined) {
    group = id
    report()
  }

  function onType(id: string) {
    type = knownType(id)
    report()
  }

  function onColour(id: string) {
    colour = knownColour(id)
    report()
  }

  /** the rail: the subject groups in the index's order, each with its count */
  const categories = $derived<GalleryCategory[]>(
    (names?.groups ?? []).map(({ id, name }) => ({
      id,
      label: name,
      ...(counts ? { count: counts[id] ?? 0 } : {}),
    })),
  )
  /** All: every group's pictures (every picture has a subject) */
  const allCount = $derived(
    counts ? Object.values(counts).reduce((sum, n) => sum + n, 0) : undefined,
  )
  const heading = $derived(
    (group && names?.groups.find((g) => g.id === group)?.name) || title || lt('libraryTitle'),
  )
  const status = $derived(
    loading && !pictures.length ? lt('librarySearching') : lt('libraryCount', { count: total }),
  )

  /** "subject · style" in the interface language; the file name without either */
  function pictureTitle(hit: BrowseHit): string {
    const parts = [
      hit.subject ? names?.subject(hit.subject) : undefined,
      hit.styles[0] ? names?.style(hit.styles[0]) : undefined,
    ].filter((part): part is string => !!part)
    return parts.length ? parts.join(' · ') : hit.name.replace(/\.[^.]+$/, '')
  }

  function tooltip(hit: BrowseHit) {
    if (!library || hit.name in tips) return
    tips[hit.name] = ''
    void library.pictureSentence(hit.name).then((sentence) => {
      if (sentence) tips[hit.name] = sentence
    })
  }

  /** Enter on a picture chooses it (as a click) */
  function onItemKey(event: KeyboardEvent, hit: BrowseHit) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    choose(hit)
  }

  /** a choice while one is being placed waits: it is dropped */
  function choose(hit: BrowseHit) {
    if (!library || busy) return
    void onpick({
      name: hit.name,
      url: library.pictureLibrary.url(hit.name),
      title: pictureTitle(hit),
      // a native pixel-art picture: hosts draw it with nearest-neighbour pixels (Pixel art)
      ...(hit.pixelated ? { pixelated: true } : {}),
    })
  }
</script>

<GalleryFrame
  {categories}
  category={group}
  {onChoose}
  {href}
  {allCount}
  {lang}
  {query}
  {onQuery}
  {heading}
  {headingAside}
  labels={{
    categories: lt('libraryCategories'),
    all: lt('libraryAll'),
    search: lt('librarySearch'),
    clear: lt('libraryClear'),
  }}
  {status}
  statusAttrs={{ 'data-testid': 'pe-library-status', role: 'status' }}
  searchAttrs={{
    type: 'search',
    'aria-label': lt('librarySearch'),
    'data-pe-library-search': '',
    'data-autofocus': '',
  }}
>
  {#snippet filterRow()}
    <div class="pe-library-filters">
      <span class="pe-library-filter" data-pe-library-kind>
        <GalleryFilterSelect
          bind:value={() => kind, (value) => (kind = value as PictureKind | '')}
          options={[
            { value: '', label: lt('libraryAllAssets') },
            ...KINDS.map(([id, key]) => ({ value: id, label: lt(key) })),
          ]}
          label={lt('libraryKind')}
        />
      </span>
      <span class="pe-library-filter" data-pe-library-orientation>
        <GalleryFilterSelect
          bind:value={
            () => orientation ?? '',
            (value) => (orientation = value as BrowseOptions['orientation'] | '')
          }
          options={[
            { value: '', label: lt('libraryAnyOrientation') },
            ...ORIENTATIONS.map(([id, key]) => ({ value: id, label: lt(key) })),
          ]}
          label={lt('libraryOrientation')}
        />
      </span>
      <span class="pe-library-filter" data-pe-library-type>
        <GalleryFilterSelect
          bind:value={() => type, onType}
          options={[
            { value: '', label: lt('libraryAllTypes') },
            // Illustration (all)'s sub-types are indented under it
            ...TYPES.map(([id, key, sub]) => ({
              value: id,
              label: `${sub ? '   ' : ''}${lt(key)}`,
            })),
          ]}
          label={lt('libraryMedium')}
        />
      </span>
      <span class="pe-library-filter" data-pe-library-colour>
        <GalleryColorSelect bind:value={() => colour, onColour} {lang} />
      </span>
      <span class="pe-library-filter" data-pe-library-cutout>
        <GalleryFilterToggle bind:checked={cutout} label={lt('libraryTransparent')} />
      </span>
    </div>
  {/snippet}
  <div
    class="pe-library-grid"
    data-pe-library-grid
    data-pe-library-query={shown}
    aria-busy={busy ? 'true' : undefined}
  >
    <GalleryGrid
      minCard={140}
      hasMore={!loading && pictures.length < total}
      more={() => void more()}
    >
      {#each pictures as hit (hit.name)}
        {@const name = pictureTitle(hit)}
        <button
          type="button"
          class="pe-library-item"
          class:busy={busy === hit.name}
          aria-label={name}
          aria-busy={busy === hit.name ? 'true' : undefined}
          aria-disabled={busy && busy !== hit.name ? 'true' : undefined}
          title={tips[hit.name] || name}
          onpointerenter={() => tooltip(hit)}
          onfocus={() => tooltip(hit)}
          onclick={() => choose(hit)}
          onkeydown={(event) => onItemKey(event, hit)}
          data-pe-library-item={hit.name}
          data-pe-library-item-kind={hit.kind}
        >
          <span class="pe-library-thumb"
            ><img
              src={library?.pictureLibrary.url(hit.name, { thumb: hit.thumb })}
              class:pe-library-pixelated={hit.pixelated}
              alt=""
              loading="lazy"
              decoding="async"
            /></span
          >
          <span class="pe-library-name">{name}</span>
        </button>
      {/each}
    </GalleryGrid>
    {#if library && !loading && !pictures.length}<p class="pe-library-hint" data-pe-library-empty>
        {lt('libraryEmpty')}
      </p>{/if}
    {#if failed}<p class="pe-library-hint">{lt('libraryFailed')}</p>{/if}
  </div>
</GalleryFrame>

<style>
  .pe-library-filters {
    margin-top: 0.5rem;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .pe-library-filter {
    display: contents;
  }
  .pe-library-item {
    display: block;
    min-width: 0;
    width: 100%;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .pe-library-item.busy {
    cursor: progress;
  }
  .pe-library-item:focus-visible {
    outline: none;
  }
  .pe-library-thumb {
    display: block;
    overflow: hidden;
    aspect-ratio: 3 / 2;
    border: 1px solid var(--color-ink-100, var(--bg-hover-strong));
    border-radius: 0.75rem;
    background: var(--color-ink-50, var(--surface-subtle));
    box-shadow: var(--shadow-btn-hover);
    transition:
      box-shadow 200ms,
      translate 200ms;
  }
  .pe-library-item.busy .pe-library-thumb {
    box-shadow: 0 0 0 2px var(--color-brand-500, var(--accent, var(--brand-wordmark)));
  }
  .pe-library-item:focus-visible .pe-library-thumb {
    box-shadow: 0 0 0 2px var(--color-brand-500, var(--accent, var(--brand-wordmark)));
  }
  @media (hover: hover) {
    .pe-library-item:hover .pe-library-thumb {
      box-shadow: var(--shadow-menu);
      translate: 0 -0.125rem;
    }
  }
  .pe-library-thumb img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  /* a pixel-art picture (16–256 px) scaled up with square pixels (image-editor.md, Pixel art) */
  .pe-library-thumb img.pe-library-pixelated {
    image-rendering: pixelated;
  }
  .pe-library-name {
    display: block;
    margin-top: 0.375rem;
    padding-inline: 0.125rem;
    overflow: hidden;
    font-size: 13px;
    line-height: 1rem;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-ink-800, var(--text));
  }
  .pe-library-hint {
    margin: 1rem 0;
    color: var(--text-secondary);
  }
</style>
