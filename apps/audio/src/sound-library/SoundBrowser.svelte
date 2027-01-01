<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The sound effects library's view (docs/spec/libraries.md, 4 and 7): the gallery frame
     with the sound categories and their counts as its rail, the search box, and a card per
     sound with its name, its length and a button that plays it once (one at a time; ■ while it
     plays; leaving stops it). A click on a card or Enter chooses. The host gives the first
     category and search (the shell's address) and hears of every change; the shell's library
     dialog holds it. Its strings are its own dictionary. -->
<script lang="ts">
  import { onDestroy, untrack, type Snippet } from 'svelte'
  import GalleryFrame, { type GalleryCategory } from '@gladoffice/ui/svelte/GalleryFrame.svelte'
  import GalleryGrid from '@gladoffice/ui/svelte/GalleryGrid.svelte'
  import { uiLang } from '@gladoffice/i18n/lazy-strings'
  import { soundLabelsIn } from '@gladoffice/music-library/sound/label-names'
  import type { SfxId } from '@gladoffice/music-core/sfx-ids'
  import { SFX, SFX_CATEGORIES, sfxInfo, type SfxCategory } from '@gladoffice/music-core/sfx-list'
  import { searchSfx } from '@gladoffice/music-core/sfx-search'
  import { watchQueryPositions, type QueryPositions } from '@gladoffice/platform/search-lexicon'
  import { openSound, type SoundOutputError } from '@gladoffice/platform/sound-output'
  import { soundOutputText } from '@gladoffice/ui/sound-output'
  import { en } from './locales/en'
  import { soundLibraryStringsFor, soundLibraryText, type SoundLibraryKey } from './strings'

  let {
    lang,
    category,
    query: wantedQuery,
    href,
    onView,
    onpick,
    busy = null,
    headingAside,
  }: {
    /** the interface language */
    lang: string
    /** the chosen category (the address's `category`); undefined is All */
    category?: string
    /** the search words (the address's `q`) */
    query?: string
    /** each rail entry's address: the entries become links */
    href?: (category: string | undefined) => string
    /** the user changed the category or the search */
    onView?: (view: { category?: string; query: string }) => void
    /** a sound was chosen: its id and its name in the interface language */
    onpick: (sound: { id: SfxId; name: string }) => void | Promise<void>
    /** the id of the sound being placed: its card shows busy, the others wait */
    busy?: string | null
    /** the host's control at the right of the heading (the shell's mode dropdown) */
    headingAside?: Snippet
  } = $props()

  /** a category of the library's, or All for anything else */
  const known = (id: string | undefined) =>
    SFX_CATEGORIES.includes(id as SfxCategory) ? (id as SfxCategory) : undefined

  let strings = $state.raw<Record<SoundLibraryKey, string>>(en)
  let names = $state.raw<Record<SfxId, string> | null>(null)
  let chosen = $state<SfxCategory | undefined>(untrack(() => known(category)))
  let query = $state(untrack(() => wantedQuery ?? ''))
  /** the sound playing its preview */
  let playing = $state<SfxId | null>(null)

  const t = (key: SoundLibraryKey, params?: Record<string, string | number>) =>
    soundLibraryText(strings, uiLang(lang), key, params)

  $effect(() => {
    const code = lang
    let live = true
    void soundLibraryStringsFor(code).then((found) => {
      if (live) strings = found
    })
    void soundLabelsIn(code).then((found) => {
      if (live) names = found
    })
    return () => {
      live = false
    }
  })

  // the host's category and search follow its address (a link, Back)
  $effect(() => {
    const next = known(category)
    untrack(() => {
      if (next !== chosen) chosen = next
    })
  })
  $effect(() => {
    const next = wantedQuery ?? ''
    untrack(() => {
      // the host may tidy the words (spaces): only other words replace the box's
      if (next.trim() !== query.trim()) query = next
    })
  })

  const report = () => onView?.({ ...(chosen ? { category: chosen } : {}), query })

  const categoryNames = $derived(
    Object.fromEntries(SFX_CATEGORIES.map((id) => [id, t(`category_${id}`)])) as Record<
      SfxCategory,
      string
    >,
  )
  // a word of any language, through the lexicon (docs/spec/libraries.md, 9)
  let expanded = $state.raw<{ query: string; positions: QueryPositions } | null>(null)
  $effect(() => watchQueryPositions(query, lang, (found) => (expanded = found)))
  const positions = $derived(expanded?.query === query ? expanded.positions : undefined)
  /** the sounds the search keeps, best first (by name without words) */
  const found = $derived(
    names ? searchSfx(query, { sounds: names, categories: categoryNames }, lang, positions) : [],
  )
  const counts = $derived(
    Object.fromEntries(
      SFX_CATEGORIES.map((id) => [id, found.filter((s) => sfxInfo(s).category === id).length]),
    ) as Record<SfxCategory, number>,
  )
  const shown = $derived(chosen ? found.filter((s) => sfxInfo(s).category === chosen) : found)
  /** cards added each time the grid nears the viewport */
  const PAGE = 60
  // a new result list starts again with its first page
  let cards = $derived.by(() => {
    void shown
    return PAGE
  })
  const used = SFX_CATEGORIES.filter((id) => SFX.some((s) => s.category === id))
  const categories = $derived<GalleryCategory[]>(
    used.map((id) => ({
      id,
      label: categoryNames[id],
      ...(names ? { count: counts[id] } : {}),
    })),
  )
  const seconds = $derived(
    new Intl.NumberFormat(lang, {
      style: 'unit',
      unit: 'second',
      unitDisplay: 'narrow',
      maximumFractionDigits: 2,
    }),
  )

  // the preview: the sound rendered as the Audio editor's Sound effects renders it, played
  // once in a context of its own (the editor's player stays out of this chunk, so the Audio
  // editor's first open keeps its files)
  const RATE = 48_000
  let context: AudioContext | undefined
  let source: AudioBufferSourceNode | undefined
  /** no sound output opened: what to connect, until the next preview */
  let silent = $state('')
  /** the failure `silent` is for: its words come later, and another preview may be asked first */
  let failure: SoundOutputError | undefined
  function stop() {
    if (source) source.onended = null
    source?.stop()
    source = undefined
  }
  onDestroy(() => {
    stop()
    void context?.close()
  })

  async function preview(id: SfxId) {
    stop()
    silent = ''
    failure = undefined
    if (playing === id) {
      playing = null
      return
    }
    playing = id
    const samples = await import('@gladoffice/music-core/sfx')
      .then(({ sfxSamples }) => sfxSamples(id, RATE))
      .catch(() => undefined)
    if (playing !== id) return
    if (!samples) return void (playing = null)
    context ??= new AudioContext()
    const buffer = context.createBuffer(1, samples.length, RATE)
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0)
    const node = context.createBufferSource()
    node.buffer = buffer
    node.connect(context.destination)
    node.onended = () => {
      if (source === node) {
        source = undefined
        playing = null
      }
    }
    source = node
    node.start()
    openSound(context).catch((error: SoundOutputError) => {
      if (source !== node) return
      stop()
      playing = null
      failure = error
      void soundOutputText(error, lang).then((text) => {
        if (failure === error) silent = text
      })
    })
  }

  /** a choice while one is being placed waits: it is dropped */
  function choose(id: SfxId) {
    if (busy || !names) return
    void onpick({ id, name: names[id] })
  }

  function onKey(event: KeyboardEvent, id: SfxId) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    choose(id)
  }
</script>

<GalleryFrame
  {categories}
  category={chosen}
  onChoose={(id) => {
    chosen = known(id)
    report()
  }}
  {href}
  allCount={names ? found.length : undefined}
  {lang}
  {query}
  onQuery={(text) => {
    query = text
    report()
  }}
  heading={chosen ? categoryNames[chosen] : t('title')}
  {headingAside}
  labels={{ categories: t('categories'), all: t('all'), search: t('search'), clear: t('clear') }}
  status={t('count', { count: shown.length })}
  statusAttrs={{ role: 'status', 'data-sound-library-status': '' }}
  searchAttrs={{
    type: 'search',
    'aria-label': t('search'),
    'data-sound-library-search': '',
    'data-autofocus': '',
  }}
>
  <div class="sound-library" data-sound-library aria-busy={busy ? 'true' : undefined}>
    {#if silent}<p class="silent" role="alert">{silent}</p>{/if}
    {#if names}
      <GalleryGrid minCard={180} hasMore={cards < shown.length} more={() => (cards += PAGE)}>
        {#each shown.slice(0, cards) as id (id)}
          {@const name = names[id]}
          <div class="card" class:busy={busy === id} data-sound={id}>
            <button
              type="button"
              class="choose"
              aria-busy={busy === id ? 'true' : undefined}
              aria-disabled={busy && busy !== id ? 'true' : undefined}
              onclick={() => choose(id)}
              onkeydown={(event) => onKey(event, id)}
              data-sound-choose
            >
              <span class="name" data-sound-name title={name}>{name}</span>
              <span class="length">{seconds.format(sfxInfo(id).seconds)}</span>
            </button>
            <button
              type="button"
              class="play"
              aria-label={t(playing === id ? 'stop' : 'play', { name })}
              title={t(playing === id ? 'stop' : 'play', { name })}
              aria-pressed={playing === id}
              onclick={() => void preview(id)}
              data-sound-play>{playing === id ? '■' : '▶'}</button
            >
          </div>
        {/each}
      </GalleryGrid>
      {#if !shown.length}<p class="empty" data-sound-library-empty>{t('empty')}</p>{/if}
    {/if}
  </div>
</GalleryFrame>

<style>
  .card {
    position: relative;
    min-width: 0;
  }
  .choose {
    display: flex;
    width: 100%;
    min-height: 5rem;
    flex-direction: column;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.75rem 3.25rem 0.75rem 0.875rem;
    border: 1px solid var(--color-ink-100, var(--bg-hover-strong));
    border-radius: 0.75rem;
    background: var(--color-ink-50, var(--surface-subtle));
    box-shadow: var(--shadow-btn-hover);
    color: var(--color-ink-800, var(--text));
    font: inherit;
    text-align: start;
    cursor: pointer;
    transition:
      box-shadow 200ms,
      translate 200ms;
  }
  .choose:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--color-brand-500, var(--accent, var(--brand-wordmark)));
  }
  .card.busy .choose {
    cursor: progress;
    box-shadow: 0 0 0 2px var(--color-brand-500, var(--accent, var(--brand-wordmark)));
  }
  @media (hover: hover) {
    /* a pointer that rests on the card leaves the focus ring */
    .choose:hover:not(:focus-visible) {
      box-shadow: var(--shadow-menu);
      translate: 0 -0.125rem;
    }
  }
  .name {
    max-width: 100%;
    overflow: hidden;
    font-size: 14px;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .length {
    color: var(--text-muted);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .play {
    position: absolute;
    inset-block-start: 50%;
    inset-inline-end: 0.75rem;
    display: grid;
    width: 2rem;
    height: 2rem;
    place-items: center;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 50%;
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
    translate: 0 -50%;
  }
  .play:hover,
  .play[aria-pressed='true'] {
    background: var(--bg-hover);
  }
  /* in view wherever the list is scrolled to */
  .silent {
    position: sticky;
    z-index: 1;
    top: 0;
    margin: 0 0 0.75rem;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--danger-border);
    border-radius: 0.5rem;
    background: var(--danger-bg);
    color: var(--text);
  }
  .empty {
    margin: 1rem 0;
    color: var(--text-secondary);
  }
</style>
