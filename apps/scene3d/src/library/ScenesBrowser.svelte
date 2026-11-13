<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The sample scene list (docs/spec/scene3d.md, New from template): the model library
     browser's look with 16:9 thumbnails, search by name and tag, a category filter with
     counts, arrow keys in the grid and Enter to open. A click fetches the scene's GLB from
     our own host with its progress; when the files are not published the list says so. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { format, type Lang, type Params } from '@gladoffice/i18n'
  import { normalize, thumbUrl } from '@gladoffice/model-library'
  import {
    loadScenes,
    SCENE_CATEGORIES,
    type SceneCategory,
    type SceneEntry,
    type SceneList,
  } from '@gladoffice/model-library/scenes'
  import type { Strings } from '../i18n'
  import { fetchModel, filesAvailable, type Fetcher } from './files'

  let {
    strings,
    lang,
    fetcher = (...args) => fetch(...args),
    onPick,
    onClose,
  }: {
    strings: Strings
    lang: Lang
    fetcher?: Fetcher
    /** the chosen scene and its GLB; the list closes after it */
    onPick: (entry: SceneEntry, bytes: Uint8Array) => void
    onClose: () => void
  } = $props()

  const t = (key: keyof Strings, params?: Params) =>
    format(
      strings[key],
      params,
      untrack(() => lang),
    )

  let list = $state.raw<SceneList | null>(null)
  let phase = $state<'loading' | 'ready' | 'unavailable' | 'failed'>('loading')
  let query = $state('')
  let category = $state<SceneCategory | ''>('')
  let active = $state(0)
  let broken = $state.raw<ReadonlySet<string>>(new Set())
  let opening = $state.raw<{ entry: SceneEntry; progress: number } | null>(null)
  let failure = $state('')
  let box: HTMLInputElement | undefined = $state()
  let grid: HTMLDivElement | undefined = $state()
  let dialog: HTMLDivElement | undefined = $state()
  let aborter: AbortController | null = null

  // the list in the interface language; the files are probed with the first scene
  void loadScenes(untrack(() => lang)).then(
    async (loaded) => {
      const ok = await filesAvailable(
        loaded.scenes[0],
        untrack(() => fetcher),
      )
      list = loaded
      phase = ok ? 'ready' : 'unavailable'
    },
    () => (phase = 'failed'),
  )

  // the search box once the list is there; else the dialog, so Escape still closes it
  $effect(() => {
    if (phase === 'ready') box?.focus()
    else dialog?.focus()
  })

  /** scripts written without spaces: a word matches anywhere (as the library's search) */
  const NO_SPACES =
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u
  /** every word of the query starts a word of the name or a tag (English ones too) */
  function matches(entry: SceneEntry, terms: string[]): boolean {
    const words = ` ${normalize(
      [entry.name, ...entry.tags, entry.en?.name ?? '', ...(entry.en?.tags ?? [])].join(' '),
    )}`
    return terms.every((term) =>
      NO_SPACES.test(term) ? words.includes(term) : words.includes(` ${term}`),
    )
  }
  const found = $derived.by(() => {
    const terms = normalize(query).split(' ').filter(Boolean)
    return list ? list.scenes.filter((entry) => matches(entry, terms)) : []
  })
  const results = $derived(category ? found.filter((e) => e.category === category) : found)
  const byCategory = $derived.by(() => {
    const map = new Map<SceneCategory, number>()
    for (const entry of found) map.set(entry.category, (map.get(entry.category) ?? 0) + 1)
    return map
  })
  const categories = $derived(SCENE_CATEGORIES.filter((c) => list?.categories.includes(c)))

  // a new search starts at the first scene
  $effect(() => {
    void [query, category]
    untrack(() => (active = 0))
  })

  /** tiles in the grid's first row: how far Up and Down move */
  function columns(): number {
    const tiles = grid ? [...grid.querySelectorAll<HTMLElement>('[data-scene-item]')] : []
    const top = tiles[0]?.getBoundingClientRect().top
    return Math.max(1, tiles.filter((tile) => tile.getBoundingClientRect().top === top).length)
  }

  function focusTile(index: number) {
    if (!results.length) return
    active = Math.max(0, Math.min(results.length - 1, index))
    queueMicrotask(() =>
      grid?.querySelector<HTMLElement>(`[data-scene-index="${active}"]`)?.focus(),
    )
  }

  function onGridKey(event: KeyboardEvent) {
    const moves: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: columns(),
      ArrowUp: -columns(),
    }
    if (event.key in moves) focusTile(active + moves[event.key]!)
    else if (event.key === 'Home') focusTile(0)
    else if (event.key === 'End') focusTile(results.length - 1)
    else if (event.key === 'Enter' && results[active]) void pick(results[active]!)
    else return
    event.preventDefault()
  }

  async function pick(entry: SceneEntry) {
    if (opening) return
    failure = ''
    opening = { entry, progress: 0 }
    // the chosen tile stays enabled and keeps (or takes) the focus, so Escape still reaches
    // the dialog and cancels the download; the other tiles wait
    const index = results.indexOf(entry)
    if (index >= 0 && !dialog?.contains(document.activeElement)) focusTile(index)
    const signal = (aborter = new AbortController()).signal
    try {
      const bytes = await fetchModel(
        entry,
        (progress) => opening && (opening = { entry, progress }),
        fetcher,
        signal,
      )
      // cancelled meanwhile: a late answer opens nothing
      if (signal.aborted) return
      onPick(entry, bytes)
      onClose()
    } catch {
      if (signal.aborted) return
      failure = t('scenesOpenFailed', { name: entry.name })
      opening = null
    }
  }

  function close() {
    aborter?.abort()
    onClose()
  }
</script>

<div class="s3l-backdrop">
  <div
    bind:this={dialog}
    class="s3l-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="s3l-title"
    tabindex="-1"
    data-scenes
    onkeydown={(e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }}
  >
    <header class="s3l-head">
      <h2 id="s3l-title">{strings.scenesTitle}</h2>
      <button
        type="button"
        class="s3l-close"
        aria-label={strings.libraryClose}
        title={strings.libraryClose}
        onclick={close}
        data-scenes-close>×</button
      >
    </header>
    <div class="s3l-filters">
      <input
        bind:this={box}
        type="search"
        class="s3l-search"
        placeholder={strings.scenesSearch}
        aria-label={strings.scenesSearch}
        bind:value={query}
        disabled={phase !== 'ready'}
        data-scenes-search
      />
      <label
        >{strings.libraryCategory}
        <select bind:value={category} disabled={phase !== 'ready'} data-scenes-category>
          <option value="">{t('libraryAll', { count: found.length })}</option>
          {#each categories as id (id)}
            <option value={id} disabled={!byCategory.get(id) && category !== id}
              >{t('libraryCount', {
                name: strings[`scenesCategory_${id}`],
                count: byCategory.get(id) ?? 0,
              })}</option
            >
          {/each}
        </select></label
      >
    </div>
    {#if phase === 'ready'}
      <div
        bind:this={grid}
        class="s3l-grid"
        role="listbox"
        aria-label={strings.scenesTitle}
        tabindex="-1"
        onkeydown={onGridKey}
        data-scenes-grid
      >
        {#each results as entry, index (entry.id)}
          <button
            type="button"
            class="s3l-item"
            role="option"
            aria-selected={index === active}
            tabindex={index === active ? 0 : -1}
            title={entry.name}
            disabled={!!opening && opening.entry.id !== entry.id}
            aria-busy={opening?.entry.id === entry.id ? 'true' : undefined}
            onfocus={() => (active = index)}
            onclick={() => void pick(entry)}
            data-scene-item={entry.id}
            data-scene-index={index}
          >
            {#if broken.has(entry.id)}
              <span class="s3l-thumb" aria-hidden="true"></span>
            {:else}
              <img
                class="s3l-thumb"
                src={thumbUrl(entry)}
                alt=""
                width="240"
                height="135"
                loading="lazy"
                decoding="async"
                onerror={() => (broken = new Set([...broken, entry.id]))}
              />
            {/if}
            <span class="s3l-name">{entry.name}</span>
          </button>
        {/each}
        {#if !results.length}
          <p class="s3l-note" data-scenes-empty>{strings.scenesEmpty}</p>
        {/if}
      </div>
    {:else}
      <p
        class="s3l-note s3l-state"
        role={phase === 'loading' ? undefined : 'alert'}
        data-scenes-state={phase}
      >
        {phase === 'loading'
          ? strings.scenesLoading
          : phase === 'unavailable'
            ? strings.scenesUnavailable
            : strings.scenesFailed}
      </p>
    {/if}
    <div class="s3l-status" aria-live="polite" data-scenes-status>
      {#if opening}
        <span
          >{t('scenesOpening', {
            name: opening.entry.name,
            percent: Math.round(opening.progress * 100),
          })}</span
        >
        <progress max="1" value={opening.progress}></progress>
      {:else if failure}
        <span class="s3l-failure" role="alert">{failure}</span>
      {/if}
    </div>
  </div>
</div>

<style>
  .s3l-backdrop {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: var(--color-bg-overlay);
    z-index: 20;
    /* mounted before the editor exists, so nothing above sets the UI font */
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  .s3l-dialog {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: min(880px, calc(100% - 32px));
    height: min(640px, calc(100% - 32px));
    padding: 16px;
    box-sizing: border-box;
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
  }
  .s3l-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    font-size: var(--text-md);
  }
  .s3l-close {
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
  .s3l-close:hover {
    background: var(--bg-hover);
    color: var(--text);
  }
  .s3l-filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 16px;
    font-size: var(--text-sm);
  }
  .s3l-search {
    flex: 1 1 240px;
    box-sizing: border-box;
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .s3l-filters label {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .s3l-filters select {
    padding: 3px 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .s3l-grid {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    grid-auto-rows: max-content;
    gap: 8px;
    padding: 2px;
  }
  .s3l-item {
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
  .s3l-item:hover:not(:disabled),
  .s3l-item[aria-selected='true'] {
    background: var(--bg-hover);
  }
  .s3l-item:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .s3l-thumb {
    display: block;
    width: 100%;
    height: auto;
    aspect-ratio: 16 / 9;
    object-fit: cover;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
  }
  .s3l-name {
    overflow: hidden;
    font-size: var(--text-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .s3l-note {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .s3l-state {
    flex: 1;
  }
  .s3l-status {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 20px;
    font-size: var(--text-sm);
  }
  .s3l-status progress {
    flex: 1;
    accent-color: var(--accent);
  }
  .s3l-failure {
    color: var(--danger);
  }
</style>
