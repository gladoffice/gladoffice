<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The library browser (docs/spec/image-editor.md, Image library; gallery-frame.md, The
     image library browser): a modal dialog of the template gallery's size with its frame. The
     rail lists the 14 subject groups with their counts; the top bar has the search box, the
     Kind and Orientation selects, the twelve colour swatches and Transparent background; the
     grid of thumbnails grows by 60 as it scrolls. A click or Enter chooses; Close, Escape and
     the backdrop leave. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import '@gladoffice/ui/gallery-dialog.css'
  import { modal, onBackdrop } from '@gladoffice/ui/modal'
  import GalleryFilterSelect from '@gladoffice/ui/svelte/GalleryFilterSelect.svelte'
  import GalleryFilterToggle from '@gladoffice/ui/svelte/GalleryFilterToggle.svelte'
  import GalleryFrame, { type GalleryCategory } from '@gladoffice/ui/svelte/GalleryFrame.svelte'
  import GalleryGrid from '@gladoffice/ui/svelte/GalleryGrid.svelte'
  import Icon from '../Icon.svelte'
  import type { Key } from '../i18n'
  import type { DialogProps } from '../tools/context'
  import { X } from '../vendor/lucide/icons'
  import {
    COLOURS,
    KINDS,
    loadLibrary,
    ORIENTATIONS,
    PAGE,
    type BrowseHit,
    type BrowseOptions,
    type LibraryModule,
    type LibraryPick,
    type PictureKind,
  } from './source'
  import { uiLang } from '@gladoffice/i18n/lazy-strings'
  import { en as ownEn } from './locales/en'
  import { libraryStringsFor, libraryText, type LibraryKey } from './strings'

  let {
    ctx,
    close,
    command,
    onChoose,
  }: DialogProps & {
    /** the menu command that opened it: its name is the heading */
    command: Key
    onChoose: (pick: LibraryPick) => void | Promise<void>
  } = $props()

  type Names = Awaited<ReturnType<LibraryModule['pictureNames']>>

  let library = $state.raw<LibraryModule | null>(null)
  let names = $state.raw<Names | null>(null)
  let query = $state('')
  let kind = $state<PictureKind | ''>('')
  let orientation = $state<BrowseOptions['orientation'] | ''>('')
  let colour = $state('')
  let cutout = $state(false)
  /** the chosen subject group; undefined is All */
  let group = $state<string | undefined>()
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

  const lang = untrack(() => ctx.lang ?? 'en')
  // the browser's own strings (strings.ts): English at once, the reader's language when loaded
  let own = $state.raw<Record<LibraryKey, string>>(ownEn)
  void libraryStringsFor(lang).then((loaded) => (own = loaded))
  const lt = (key: LibraryKey, params?: Record<string, string | number>) =>
    libraryText(own, uiLang(lang), key, params)
  void loadLibrary().then(
    async (module) => {
      names = await module.pictureNames(lang)
      library = module
    },
    () => (failed = true),
  )

  function options(offset: number): BrowseOptions {
    return {
      ...(query.trim() ? { query: query.trim(), lang } : {}),
      ...(kind ? { kinds: [kind] } : {}),
      ...(orientation ? { orientation } : {}),
      ...(colour ? { colour } : {}),
      ...(cutout ? { cutout: true } : {}),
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
    void [kind, orientation, colour, cutout, group, library]
    untrack(() => void search())
  })
  let typing: ReturnType<typeof setTimeout> | undefined
  function typed() {
    clearTimeout(typing)
    typing = setTimeout(() => void search(), 250)
  }
  $effect(() => () => clearTimeout(typing))

  function onQuery(text: string) {
    query = text
    typed()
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
    (group && names?.groups.find((g) => g.id === group)?.name) || ctx.t(command),
  )
  const status = $derived(
    loading && !pictures.length ? lt('librarySearching') : lt('libraryCount', { count: total }),
  )

  /** "subject · style" in the interface language; the file name without either */
  function title(hit: BrowseHit): string {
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

  let choosing = false
  /** Enter on a picture chooses it (as a click; not twice) */
  function onItemKey(event: KeyboardEvent, hit: BrowseHit) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    void choose(hit)
  }

  async function choose(hit: BrowseHit) {
    if (!library || choosing) return
    choosing = true
    try {
      await onChoose({
        name: hit.name,
        url: library.pictureLibrary.url(hit.name),
        title: title(hit),
      })
    } catch {
      ctx.notice(ctx.t('libraryFailed'))
    } finally {
      choosing = false
    }
    close()
  }
</script>

<dialog
  class="gallery-dialog pe-library"
  aria-label={ctx.t(command)}
  use:modal={close}
  onclick={(e) => {
    if (onBackdrop(e.currentTarget, e)) close()
  }}
  data-pe-library
>
  <button
    type="button"
    class="gallery-dialog-close pe-library-close"
    aria-label={ctx.t('close')}
    title={ctx.t('close')}
    onclick={close}
    data-close
    data-pe-library-close><Icon icon={X} size={18} /></button
  >
  <div class="gallery-dialog-body">
    <GalleryFrame
      {categories}
      category={group}
      onChoose={(id) => (group = id)}
      {allCount}
      {lang}
      {query}
      {onQuery}
      {heading}
      labels={{
        categories: lt('libraryCategories'),
        all: ctx.t('libraryAll'),
        search: ctx.t('librarySearch'),
        clear: lt('libraryClear'),
      }}
      {status}
      statusAttrs={{ 'data-testid': 'pe-library-status', role: 'status' }}
      searchAttrs={{
        type: 'search',
        'aria-label': ctx.t('librarySearch'),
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
                { value: '', label: ctx.t('libraryAll') },
                ...KINDS.map(([id, key]) => ({ value: id, label: ctx.t(key) })),
              ]}
              label={ctx.t('libraryKind')}
            />
          </span>
          <span class="pe-library-filter" data-pe-library-orientation>
            <GalleryFilterSelect
              bind:value={
                () => orientation ?? '',
                (value) => (orientation = value as BrowseOptions['orientation'] | '')
              }
              options={[
                { value: '', label: ctx.t('libraryAny') },
                ...ORIENTATIONS.map(([id, key]) => ({ value: id, label: ctx.t(key) })),
              ]}
              label={ctx.t('libraryOrientation')}
            />
          </span>
          <div class="pe-library-colours" role="group" aria-label={ctx.t('libraryColor')}>
            {#each COLOURS as [id, key, shade] (id)}
              <button
                type="button"
                class="pe-library-swatch"
                style:background={shade}
                aria-label={ctx.t(key)}
                title={ctx.t(key)}
                aria-pressed={colour === id}
                onclick={() => (colour = colour === id ? '' : id)}
                data-pe-library-colour={id}
              ></button>
            {/each}
          </div>
          <span class="pe-library-filter" data-pe-library-cutout>
            <GalleryFilterToggle bind:checked={cutout} label={ctx.t('libraryTransparent')} />
          </span>
        </div>
      {/snippet}
      <div class="pe-library-grid" data-pe-library-grid data-pe-library-query={shown}>
        <GalleryGrid
          minCard={140}
          hasMore={!loading && pictures.length < total}
          more={() => void more()}
        >
          {#each pictures as hit (hit.name)}
            {@const name = title(hit)}
            <button
              type="button"
              class="pe-library-item"
              aria-label={name}
              title={tips[hit.name] || name}
              onpointerenter={() => tooltip(hit)}
              onfocus={() => tooltip(hit)}
              onclick={() => void choose(hit)}
              onkeydown={(event) => onItemKey(event, hit)}
              data-pe-library-item={hit.name}
              data-pe-library-item-kind={hit.kind}
            >
              <span class="pe-library-thumb"
                ><img
                  src={library?.pictureLibrary.url(hit.name, { thumb: hit.thumb })}
                  alt=""
                  loading="lazy"
                  decoding="async"
                /></span
              >
              <span class="pe-library-name">{name}</span>
            </button>
          {/each}
        </GalleryGrid>
        {#if library && !loading && !pictures.length}<p
            class="pe-library-hint"
            data-pe-library-empty
          >
            {ctx.t('libraryEmpty')}
          </p>{/if}
        {#if failed}<p class="pe-library-hint">{ctx.t('libraryFailed')}</p>{/if}
      </div>
    </GalleryFrame>
  </div>
</dialog>

<style>
  .pe-library-close {
    display: inline-grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .pe-library-close:hover {
    background: var(--hover);
    color: var(--text);
  }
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
  .pe-library-colours {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding-inline: 0.25rem;
  }
  .pe-library-swatch {
    width: 24px;
    height: 24px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: 50%;
    cursor: pointer;
  }
  .pe-library-swatch[aria-pressed='true'] {
    outline: 2px solid var(--accent, var(--brand-wordmark));
    outline-offset: 2px;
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
