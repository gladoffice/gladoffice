<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The library browser (docs/spec/image-editor.md, Picture library; gallery-frame.md, The
     image library browser): a modal dialog of the gallery's size with one search box, the
     Kind, Orientation, colour and Transparent background filters, the subject groups as chips
     and a grid of thumbnails that grows by 60 as it scrolls. A click chooses; Close, Escape
     and the backdrop leave. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { modal, onBackdrop } from '@gladoffice/ui/modal'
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
    void [kind, orientation, colour, cutout, library]
    untrack(() => void search())
  })
  let typing: ReturnType<typeof setTimeout> | undefined
  function typed() {
    clearTimeout(typing)
    typing = setTimeout(() => void search(), 250)
  }
  $effect(() => () => clearTimeout(typing))

  /** a subject chip: searches that subject by its name */
  function searchSubject(name: string) {
    clearTimeout(typing)
    query = name
    void search()
  }

  function onScroll(e: Event) {
    const grid = e.currentTarget as HTMLElement
    if (grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 200) void more()
  }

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
  class="pe-library"
  aria-label={ctx.t(command)}
  use:modal={close}
  onclick={(e) => {
    if (onBackdrop(e.currentTarget, e)) close()
  }}
  data-pe-library
>
  <header class="pe-library-head">
    <h3>{ctx.t(command)}</h3>
    <button
      type="button"
      aria-label={ctx.t('close')}
      title={ctx.t('close')}
      onclick={close}
      data-close
      data-pe-library-close><Icon icon={X} size={16} /></button
    >
  </header>
  <input
    type="search"
    class="pe-library-search"
    placeholder={ctx.t('librarySearch')}
    aria-label={ctx.t('librarySearch')}
    bind:value={query}
    oninput={typed}
    data-autofocus
    data-pe-library-search
  />
  <div class="pe-library-filters">
    <label
      >{ctx.t('libraryKind')}
      <select bind:value={kind} data-pe-library-kind>
        <option value="">{ctx.t('libraryAll')}</option>
        {#each KINDS as [id, key] (id)}<option value={id}>{ctx.t(key)}</option>{/each}
      </select></label
    >
    <label
      >{ctx.t('libraryOrientation')}
      <select bind:value={orientation} data-pe-library-orientation>
        <option value="">{ctx.t('libraryAny')}</option>
        {#each ORIENTATIONS as [id, key] (id)}<option value={id}>{ctx.t(key)}</option>{/each}
      </select></label
    >
    <label
      ><input type="checkbox" bind:checked={cutout} data-pe-library-cutout />
      {ctx.t('libraryTransparent')}</label
    >
  </div>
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
  {#if names}
    <div class="pe-library-chips">
      {#each names.groups as group (group.id)}
        <button
          type="button"
          class="pe-library-chip"
          onclick={() => searchSubject(group.name)}
          data-pe-library-subject={group.id}>{group.name}</button
        >
      {/each}
    </div>
  {/if}
  <div
    class="pe-library-grid"
    onscroll={onScroll}
    data-pe-library-grid
    data-pe-library-query={shown}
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
        data-pe-library-item={hit.name}
        data-pe-library-item-kind={hit.kind}
      >
        <img
          src={library?.pictureLibrary.url(hit.name, { thumb: hit.thumb })}
          alt=""
          loading="lazy"
          decoding="async"
        />
        <span>{name}</span>
      </button>
    {/each}
    {#if library && !loading && !pictures.length}<p class="pe-hint" data-pe-library-empty>
        {ctx.t('libraryEmpty')}
      </p>{/if}
    {#if failed}<p class="pe-hint">{ctx.t('libraryFailed')}</p>{/if}
  </div>
</dialog>

<style>
  /* the template gallery's dialog size (gallery-frame.md) */
  .pe-library[open] {
    display: flex;
    flex-direction: column;
    gap: 8px;
    box-sizing: border-box;
    width: min(1600px, calc(100vw - 32px));
    max-width: none;
    height: min(1000px, calc(100vh - 48px));
    max-height: none;
    padding: 20px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
  }
  .pe-library::backdrop {
    background: var(--color-bg-overlay);
  }
  .pe-library-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .pe-library-head h3 {
    margin: 0;
    font-size: 14px;
  }
  .pe-library-search {
    width: 100%;
    box-sizing: border-box;
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-6, 6px);
    background: var(--surface);
    color: inherit;
    font: inherit;
  }
  .pe-library-filters,
  .pe-library-colours,
  .pe-library-chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
  }
  .pe-library-colours {
    gap: 6px;
  }
  .pe-library select,
  .pe-library input[type='checkbox'] {
    cursor: pointer;
  }
  .pe-library .pe-library-swatch {
    width: 24px;
    min-width: 24px;
    height: 24px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: 50%;
  }
  .pe-library .pe-library-swatch[aria-pressed='true'] {
    outline: 2px solid var(--accent, var(--color-btn-primary));
    outline-offset: 2px;
  }
  .pe-library-chips {
    gap: 6px;
  }
  .pe-library .pe-library-chip {
    height: 28px;
    padding: 0 10px;
    border: 1px solid var(--border);
    border-radius: 14px;
    font-size: 12px;
  }
  .pe-library-grid {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
    grid-auto-rows: max-content;
    gap: 8px;
  }
  .pe-library .pe-library-item {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    height: auto;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-6, 6px);
    text-align: start;
  }
  .pe-library .pe-library-item:hover {
    background: var(--bg-hover);
  }
  .pe-library-item img {
    width: 100%;
    aspect-ratio: 3 / 2;
    object-fit: contain;
    background: var(--surface-subtle);
    border-radius: 4px;
  }
  .pe-library-item span {
    overflow: hidden;
    font-size: 11px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
