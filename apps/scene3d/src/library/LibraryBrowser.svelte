<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The model library browser (docs/spec/scene3d.md, Model library): search by name and tag,
     category and source filters with counts, a grid of thumbnails that grows by 60 as it
     scrolls, arrow keys in the grid and Enter to add. A click fetches the model's GLB from our
     own host with its progress; when the files are not published the browser says so. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { ListboxGrid } from '@gladoffice/ui/svelte/listbox-grid'
  import { isComposing } from '@gladoffice/ui/composing'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { format, type Lang, type Params } from '@gladoffice/i18n'
  import { watchQueryPositions, type QueryPositions } from '@gladoffice/platform/search-lexicon'
  import {
    MODEL_CATEGORIES,
    MODEL_SOURCES,
    search,
    thumbUrl,
    type ModelCatalogue,
    type ModelCategory,
    type ModelEntry,
    type ModelSource,
  } from '@gladoffice/model-library'
  import { fetchModel, filesAvailable, type Fetcher } from './files'
  import type { LibraryStrings } from './strings.en'

  let {
    strings,
    lang,
    load,
    fetcher = (...args) => fetch(...args),
    onPick,
    onClose,
  }: {
    strings: LibraryStrings
    lang: Lang
    /** the catalogue with its names and tags in a language */
    load: (lang: Lang) => Promise<ModelCatalogue>
    fetcher?: Fetcher
    /** the chosen model and its GLB; the browser closes once this returns or resolves */
    onPick: (entry: ModelEntry, bytes: Uint8Array) => void | Promise<void>
    onClose: () => void
  } = $props()

  /** thumbnails a page of the grid adds as it scrolls */
  const PAGE = 60
  /** brand names: never translated */
  const SOURCE_NAMES: Record<ModelSource, string> = {
    gladoffice: 'GladOffice',
    kenney: 'Kenney',
    polyhaven: 'Poly Haven',
  }

  const t = (key: keyof LibraryStrings, params?: Params) =>
    format(
      strings[key],
      params,
      untrack(() => lang),
    )

  let catalogue = $state.raw<ModelCatalogue | null>(null)
  let phase = $state<'loading' | 'ready' | 'unavailable' | 'failed'>('loading')
  let query = $state('')
  let category = $state<ModelCategory | ''>('')
  let source = $state<ModelSource | ''>('')
  let shown = $state(PAGE)
  let broken = $state.raw<ReadonlySet<string>>(new Set())
  let adding = $state.raw<{ entry: ModelEntry; progress: number } | null>(null)
  let failure = $state('')
  let box: HTMLInputElement | undefined = $state()
  const grid = new ListboxGrid((index) => {
    if (index >= shown) shown = Math.ceil((index + 1) / PAGE) * PAGE
  })
  let aborter: AbortController | null = null

  // the catalogue in the interface language, again when the language changes; the files are
  // probed once, with the first catalogue
  let latest = 0
  $effect(() => {
    const want = lang
    const mine = ++latest
    void untrack(() => load(want)).then(
      async (loaded) => {
        const ok =
          phase === 'loading'
            ? await filesAvailable(
                loaded.models[0],
                untrack(() => fetcher),
              )
            : null
        if (mine !== latest) return
        catalogue = loaded
        if (ok !== null) phase = ok ? 'ready' : 'unavailable'
      },
      () => {
        if (mine === latest && phase === 'loading') phase = 'failed'
      },
    )
  })

  let dialog: HTMLDivElement | undefined = $state()
  // the search box once the library is there; else the dialog, so Escape still closes it
  $effect(() => {
    if (phase === 'ready') box?.focus()
    else dialog?.focus()
  })

  // a word of any language, through the lexicon (docs/spec/libraries.md, 9)
  let expanded = $state.raw<{ query: string; positions: QueryPositions } | null>(null)
  $effect(() => watchQueryPositions(query, lang, (found) => (expanded = found)))
  const positions = $derived(expanded?.query === query ? expanded.positions : undefined)
  const results = $derived(
    catalogue
      ? search(catalogue, {
          query,
          category: category || null,
          source: source || null,
          positions,
          lang,
        })
      : [],
  )
  const visible = $derived(results.slice(0, shown))

  function counts<K extends string>(list: ModelEntry[], key: (entry: ModelEntry) => K) {
    const map = new Map<K, number>()
    for (const entry of list) map.set(key(entry), (map.get(key(entry)) ?? 0) + 1)
    return map
  }
  const byCategory = $derived(
    catalogue
      ? counts(
          search(catalogue, { query, source: source || null, positions, lang }),
          (e) => e.category,
        )
      : new Map(),
  )
  const bySource = $derived(
    catalogue
      ? counts(
          search(catalogue, { query, category: category || null, positions, lang }),
          (e) => e.source,
        )
      : new Map(),
  )
  const categories = $derived(MODEL_CATEGORIES.filter((c) => catalogue?.categories.includes(c)))
  const sum = (map: Map<string, number>) => [...map.values()].reduce((a, b) => a + b, 0)

  // a new search starts at the top with one page
  $effect(() => {
    void [query, category, source]
    untrack(() => {
      shown = PAGE
      grid.active = 0
      if (grid.element) grid.element.scrollTop = 0
    })
  })

  const number = (value: number, digits = 2) =>
    new Intl.NumberFormat(
      untrack(() => lang),
      { maximumFractionDigits: digits },
    ).format(value)

  function tip(entry: ModelEntry): string {
    const [x, y, z] = entry.size
    return `${entry.name}\n${t('libraryTip', {
      source: SOURCE_NAMES[entry.source],
      triangles: number(entry.triangles, 0),
      x: number(x),
      y: number(y),
      z: number(z),
    })}`
  }

  function more() {
    if (shown < results.length) shown += PAGE
  }

  function onScroll() {
    const el = grid.element
    if (el && el.scrollTop + el.clientHeight >= el.scrollHeight - 200) more()
  }

  async function pick(entry: ModelEntry) {
    if (adding) return
    failure = ''
    adding = { entry, progress: 0 }
    aborter = new AbortController()
    try {
      const bytes = await fetchModel(
        entry,
        (progress) => adding && (adding = { entry, progress }),
        fetcher,
        aborter.signal,
      )
      await onPick(entry, bytes)
      adding = null
      onClose()
    } catch {
      if (aborter?.signal.aborted) return
      failure = t('libraryAddFailed', { name: entry.name })
      adding = null
    }
  }

  function close() {
    aborter?.abort()
    onClose()
  }
</script>

<div class="l3-backdrop">
  <div
    bind:this={dialog}
    class="l3-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="l3-title"
    tabindex="-1"
    data-library
    onkeydown={(e) => {
      wrapTab(e.currentTarget, e)
      if (e.key === 'Escape' && !isComposing(e)) {
        e.stopPropagation()
        close()
      }
    }}
  >
    <header class="l3-head">
      <h2 id="l3-title">{strings.libraryTitle}</h2>
      <button
        type="button"
        class="l3-close"
        aria-label={strings.libraryClose}
        title={strings.libraryClose}
        onclick={close}
        data-library-close>×</button
      >
    </header>
    <input
      bind:this={box}
      type="search"
      class="l3-search"
      placeholder={strings.librarySearch}
      aria-label={strings.librarySearch}
      bind:value={query}
      disabled={phase !== 'ready'}
      data-library-search
    />
    <div class="l3-filters">
      <div class="l3-field">
        <span id="l3-category">{strings.libraryCategory}</span>
        <Select
          bind:value={category}
          labelledby="l3-category"
          disabled={phase !== 'ready'}
          data-library-category=""
          options={[
            { value: '' as const, label: t('libraryAll', { count: sum(byCategory) }) },
            ...categories.map((id) => ({
              value: id,
              label: t('libraryCount', {
                name: strings[`libraryCategory_${id}`],
                count: byCategory.get(id) ?? 0,
              }),
              disabled: !byCategory.get(id) && category !== id,
            })),
          ]}
        />
      </div>
      <div class="l3-field">
        <span id="l3-source">{strings.librarySource}</span>
        <Select
          bind:value={source}
          labelledby="l3-source"
          disabled={phase !== 'ready'}
          data-library-source=""
          options={[
            { value: '' as const, label: t('libraryAll', { count: sum(bySource) }) },
            ...MODEL_SOURCES.map((id) => ({
              value: id,
              label: t('libraryCount', { name: SOURCE_NAMES[id], count: bySource.get(id) ?? 0 }),
              disabled: !bySource.get(id) && source !== id,
            })),
          ]}
        />
      </div>
    </div>
    {#if phase === 'ready'}
      <div
        bind:this={grid.element}
        class="l3-grid"
        role="listbox"
        aria-label={strings.libraryTitle}
        tabindex="-1"
        onscroll={onScroll}
        onkeydown={(event) => grid.onKey(event, results, pick)}
        data-library-grid
      >
        {#each visible as entry, index (entry.id)}
          <button
            type="button"
            class="l3-item"
            role="option"
            aria-selected={index === grid.active}
            tabindex={index === grid.active ? 0 : -1}
            title={tip(entry)}
            disabled={!!adding}
            onfocus={() => (grid.active = index)}
            onclick={() => void pick(entry)}
            data-library-item={entry.id}
            data-library-index={index}
          >
            {#if broken.has(entry.id)}
              <span class="l3-thumb l3-missing" aria-hidden="true"></span>
            {:else}
              <img
                class="l3-thumb"
                src={thumbUrl(entry)}
                alt=""
                width="128"
                height="128"
                loading="lazy"
                decoding="async"
                onerror={() => (broken = new Set([...broken, entry.id]))}
              />
            {/if}
            <span class="l3-name">{entry.name}</span>
          </button>
        {/each}
        {#if !results.length}
          <p class="l3-note" data-library-empty>{strings.libraryEmpty}</p>
        {/if}
      </div>
    {:else}
      <p
        class="l3-note l3-state"
        role={phase === 'loading' ? undefined : 'alert'}
        data-library-state={phase}
      >
        {phase === 'loading'
          ? strings.libraryLoading
          : phase === 'unavailable'
            ? strings.libraryUnavailable
            : strings.libraryFailed}
      </p>
    {/if}
    <div class="l3-status" aria-live="polite" data-library-status>
      {#if adding}
        <span
          >{t('libraryAdding', {
            name: adding.entry.name,
            percent: Math.round(adding.progress * 100),
          })}</span
        >
        <progress max="1" value={adding.progress} aria-label={adding.entry.name}></progress>
      {:else if failure}
        <span class="l3-failure" role="alert">{failure}</span>
      {/if}
    </div>
  </div>
</div>

<style>
  .l3-backdrop {
    position: absolute;
    inset: 0;
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    place-items: center;
    background: var(--color-bg-overlay);
    z-index: 20;
  }
  .l3-dialog {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: min(760px, calc(100% - 32px));
    height: min(640px, calc(100% - 32px));
    padding: 16px;
    box-sizing: border-box;
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
  }
  .l3-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    font-size: var(--text-md);
  }
  .l3-close {
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-muted);
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
  }
  .l3-close:hover {
    background: var(--bg-hover);
    color: var(--text);
  }
  .l3-search {
    width: 100%;
    box-sizing: border-box;
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .l3-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    font-size: var(--text-sm);
  }
  .l3-field {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .l3-grid {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
    grid-auto-rows: max-content;
    gap: 8px;
    padding: 2px;
  }
  .l3-item {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .l3-item:hover:not(:disabled),
  .l3-item[aria-selected='true'] {
    background: var(--bg-hover);
  }
  .l3-item:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .l3-thumb {
    display: block;
    width: 100%;
    height: auto;
    aspect-ratio: 1;
    object-fit: contain;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
  }
  .l3-name {
    overflow: hidden;
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .l3-note {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .l3-state {
    flex: 1;
  }
  .l3-status {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 20px;
    font-size: var(--text-sm);
  }
  .l3-status progress {
    flex: 1;
    accent-color: var(--accent);
  }
  .l3-failure {
    color: var(--danger);
  }
</style>
