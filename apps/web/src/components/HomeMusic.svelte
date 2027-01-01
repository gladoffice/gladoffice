<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  // Home's Music strip (docs/spec/shell.md, Home › Music): ten classical pieces drawn by
  // popularity, each with Play in place and a link that opens a copy in the music editor.
  // Loaded after first paint; the preview player loads on the first Play.
  import type { Snippet } from 'svelte'
  import { onDestroy } from 'svelte'
  import type { LibraryCatalog } from '@gladoffice/music-library'
  import type { PreviewControl } from '@gladoffice/music-library/preview'
  import {
    composerName,
    loadComposerNames,
    type ComposerNames,
  } from '@gladoffice/music-library/composers'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { htmlLang } from '@gladoffice/i18n'
  import { homeMusicItems, type HomeMusicItem } from '../home-music'
  import { musicPieceRoute } from '../new-links'
  import { MUSIC_LIBRARY_ROUTE } from '../file-kind'
  import { movingIcon } from '../icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { newLibraryFiles, openMusicLibrary, openMusicPiece } from '../lib/music-library.svelte'
  import { workspace } from '../lib/workspace.svelte'

  let {
    visible = true,
    sectionTools,
    files = newLibraryFiles(),
    random = Math.random,
    loadPlayer = () =>
      import('@gladoffice/music-library/preview').then(({ PreviewPlayer }) => new PreviewPlayer()),
  }: {
    visible?: boolean
    sectionTools?: Snippet
    /** the library's files Home already reads its piece count from */
    files?: ReturnType<typeof newLibraryFiles>
    /** the draw's random source; tests give a seeded one */
    random?: () => number
    /** the preview player, loaded on the first Play; tests give a fake */
    loadPlayer?: () => Promise<PreviewControl>
  } = $props()

  let catalog = $state.raw<LibraryCatalog>()
  let items = $state.raw<HomeMusicItem[]>([])
  let names = $state.raw<Record<string, [string, string]> | null>(null)
  let namesLang = $state<string>()
  // svelte-ignore state_referenced_locally
  const library = files
  void library
    .then((files) => files.catalog())
    .then((loaded) => {
      items = homeMusicItems(loaded, random)
      catalog = loaded
    })
    .catch(() => undefined)
  // the pieces' names in the interface language, when the library has them
  $effect(() => {
    const lang = currentLang()
    const langs = catalog?.nameLangs
    if (!langs) return
    void library
      .then((files) => files.names(lang, langs))
      .then((file) => {
        if (currentLang() !== lang) return
        names = file?.pieces ?? null
        namesLang = lang
      })
      .catch(() => {
        names = null
        namesLang = lang
      })
  })
  // the composers' names in the interface language (music-library.md, Composer names)
  let composers = $state.raw<ComposerNames | null>(null)
  let composersLang = $state<string>()
  $effect(() => {
    const lang = currentLang()
    void loadComposerNames(lang)
      .catch(() => null)
      .then((loaded) => {
        if (currentLang() !== lang) return
        composers = loaded
        composersLang = lang
      })
  })
  const ready = $derived(!!items.length && namesLang !== undefined && composersLang !== undefined)
  const nameOf = (item: HomeMusicItem) => names?.[item.id]?.[0] || item.name
  const fullText = (item: HomeMusicItem) =>
    `${nameOf(item)} — ${composerName(item.author, composers)}`
  /**
   * A piece's link name: the title and the short composer name it shows first (WCAG 2.5.3;
   * docs/spec/accessibility.md, Label in name), the full name after it when it differs
   */
  const linkName = (item: HomeMusicItem) => {
    const short = composerName(item.author, composers, { short: true })
    const full = composerName(item.author, composers)
    return `${nameOf(item)}, ${short}${full === short ? '' : ` (${full})`}`
  }

  let player = $state.raw<PreviewControl>()
  let loading: Promise<PreviewControl> | undefined
  /** a piece whose Play waits for the player's code */
  let pending = $state<string | null>(null)
  const stateOf = (id: string): 'play' | 'loading' | 'stop' =>
    pending === id
      ? 'loading'
      : player?.current === id && player.status !== 'idle'
        ? player.status === 'loading'
          ? 'loading'
          : 'stop'
        : 'play'
  async function play(id: string): Promise<void> {
    if (pending === id) {
      pending = null
      return
    }
    if (!player) {
      pending = id
      try {
        player = await (loading ??= loadPlayer())
      } catch {
        loading = undefined
        pending = null
        return
      }
      if (pending !== id) return
      pending = null
    }
    player.toggle(id, () => library.then((files) => files.piece(id)))
  }
  // only on Home: leaving it (a tab in front, the section hidden) stops the piece
  $effect(() => {
    if ((workspace.active !== 'home' || !visible) && (player?.status ?? 'idle') !== 'idle') {
      player?.stop()
    }
    if (workspace.active !== 'home' || !visible) pending = null
  })
  onDestroy(() => player?.dispose())

  /** no sound output opened: what to connect, until the next Play */
  let silent = $state('')
  $effect(() => {
    const error = player?.error
    const lang = currentLang()
    silent = ''
    // another failure only turns the card back to ▶ (docs/spec/shell.md, Home › Music)
    if (!error || typeof error === 'string') return
    void import('@gladoffice/ui/sound-output')
      .then(({ soundOutputText }) => soundOutputText(error, lang))
      .catch(() => error.message)
      .then((text) => {
        if (player?.error === error && currentLang() === lang) silent = text
      })
  })

  /** the heading's search: the library with its words (as the Home template search) */
  let search = $state('')
  function submitSearch(event: SubmitEvent): void {
    event.preventDefault()
    openMusicLibrary({ query: search.trim() })
  }
  /** See all: a plain click opens the library here, any other is the browser's */
  function seeAll(event: MouseEvent): void {
    if (!plainClick(event)) return
    event.preventDefault()
    openMusicLibrary()
  }

  /** a plain click opens the piece here; any other is the browser's (a new tab) */
  function open(event: MouseEvent, id: string): void {
    if (!plainClick(event)) return
    event.preventDefault()
    player?.stop()
    void openMusicPiece(id, library)
  }

  // The row scrolls by touch, trackpad or these buttons, which show only when there is
  // more to see in that direction (as the template strip's).
  let row = $state<HTMLUListElement>()
  let canBack = $state(false)
  let canForward = $state(false)
  const measure = () => {
    if (!row) return
    const start = Math.abs(row.scrollLeft)
    canBack = start > 1
    canForward = start + row.clientWidth < row.scrollWidth - 1
  }
  $effect(() => {
    void items
    if (!row || typeof ResizeObserver === 'undefined') return
    // measured in the next frame, as Home's other observers (shell.md, Heading first)
    const observer = new ResizeObserver(() => requestAnimationFrame(measure))
    observer.observe(row)
    return () => observer.disconnect()
  })
  function scrollRow(direction: 1 | -1): void {
    if (!row) return
    const rtl = getComputedStyle(row).direction === 'rtl'
    const still = matchMedia?.('(prefers-reduced-motion: reduce)').matches
    row.scrollBy({
      left: direction * (rtl ? -1 : 1) * row.clientWidth * 0.8,
      behavior: still ? 'auto' : 'smooth',
    })
  }
</script>

{#snippet arrow(direction: 1 | -1)}
  {@const label = t(direction === 1 ? 'scrollForward' : 'scrollBack')}
  <button
    type="button"
    class="home-music-arrow"
    class:forward={direction === 1}
    aria-label={label}
    title={label}
    onclick={() => scrollRow(direction)}
    ><svg
      data-icon-motion={direction === 1 ? 'arrow-right' : 'arrow-left'}
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"><path d={direction === 1 ? 'm9 6 6 6-6 6' : 'm15 6-6 6 6 6'} /></svg
    ></button
  >
{/snippet}

<section
  class="home-music-section"
  data-home-section="music"
  hidden={!visible}
  aria-labelledby="home-music-heading"
>
  <div class="section-heading home-music-heading">
    <div class="home-section-title">
      <h2 id="home-music-heading">{t('homeMusic')}</h2>
      {@render sectionTools?.()}
    </div>
    <!-- as the template strip's heading: the Home template search's box, then See all -->
    <div class="home-music-links">
      <form class="music-search" role="search" onsubmit={submitSearch}>
        <div class="search-field">
          <input
            id="music-search"
            type="search"
            enterkeyhint="search"
            placeholder={t('searchMusic')}
            aria-label={t('searchMusic')}
            bind:value={search}
          /><button
            type="submit"
            class="icon-button"
            aria-label={t('searchMusic')}
            title={t('searchMusic')}>{@html trustedHtml(movingIcon('search'))}</button
          >
        </div>
      </form>
      <a href={MUSIC_LIBRARY_ROUTE} data-see-all onclick={seeAll}
        >{catalog
          ? t('seeAllPieces', {
              n: new Intl.NumberFormat(htmlLang(currentLang())).format(catalog.pieces.length),
            })
          : t('seeAllMusic')}<svg
          class="directional-icon"
          data-icon-motion="arrow-right"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"><path d="M5 12h14m-7-7 7 7-7 7" /></svg
        ></a
      >
    </div>
  </div>
  <div class="home-music-strip">
    {#if ready}
      {#if canBack}{@render arrow(-1)}{/if}
      <ul class="home-music-row" bind:this={row} onscroll={measure}>
        {#each items as item (item.id)}
          {@const name = nameOf(item)}
          {@const state = stateOf(item.id)}
          {@const label = t(state === 'play' ? 'playPiece' : 'stopPiece', { name })}
          <li class="home-music-item" class:is-playing={state !== 'play'}>
            <button
              type="button"
              class="home-music-play"
              aria-label={label}
              title={label}
              data-state={state}
              onclick={() => void play(item.id)}
            >
              {#if state === 'loading'}
                <svg class="home-music-spinner" viewBox="0 0 16 16" aria-hidden="true"
                  ><circle
                    cx="8"
                    cy="8"
                    r="6"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                  /></svg
                >
              {:else if state === 'stop'}
                <svg viewBox="0 0 16 16" aria-hidden="true"
                  ><rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor" /></svg
                >
              {:else}
                <svg
                  class="home-music-triangle"
                  data-icon-motion="play"
                  viewBox="0 0 16 16"
                  aria-hidden="true"><path d="M5 3.5v9l7.5-4.5z" fill="currentColor" /></svg
                >
              {/if}
            </button>
            <a
              class="home-music-open"
              href={musicPieceRoute(item.id)}
              title={fullText(item)}
              aria-label={linkName(item)}
              onclick={(event) => open(event, item.id)}
              ><span class="home-music-title">{name}</span>
              <span class="home-music-composer"
                >{composerName(item.author, composers, { short: true })}</span
              ></a
            >
          </li>
        {/each}
      </ul>
      {#if canForward}{@render arrow(1)}{/if}
    {/if}
  </div>
  {#if silent}<p class="home-music-silent" role="alert">{silent}</p>{/if}
</section>

<style>
  .home-music-heading {
    flex-wrap: wrap;
    gap: 8px 16px;
    margin-bottom: 12px;
  }
  /* the template strip's heading tools */
  .home-music-links {
    display: flex;
    align-items: center;
    gap: 16px;
    min-width: 0;
  }
  /* the template strip's See all: small, bold, accent colour */
  .home-music-links a {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
    color: var(--accent-dark);
    font-size: 14px;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
  }
  .home-music-links a:hover {
    color: color-mix(in srgb, var(--accent-dark) 75%, var(--text-primary));
  }
  .home-music-strip {
    position: relative;
    /* the row's height, before and after it loads: nothing below moves */
    min-height: 84px;
  }
  .home-music-silent {
    margin: 4px 0 0;
    color: var(--text-secondary);
    font-size: 13px;
  }
  .home-music-row {
    display: flex;
    gap: 12px;
    margin: 0;
    padding: 0 0 8px;
    list-style: none;
    overflow-x: auto;
    scroll-snap-type: x proximity;
    scrollbar-width: thin;
  }
  .home-music-item {
    position: relative;
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 10px;
    box-sizing: border-box;
    width: 208px;
    height: 76px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    scroll-snap-align: start;
    transition: border-color 150ms ease;
  }
  .home-music-item:hover,
  .home-music-item:focus-within,
  .home-music-item.is-playing {
    border-color: var(--kind-music-accent);
  }
  .home-music-play {
    position: relative;
    z-index: 1;
    display: grid;
    flex: 0 0 auto;
    place-items: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    color: var(--kind-music-on-accent);
    background: var(--kind-music-accent);
    cursor: pointer;
  }
  .home-music-play:hover {
    background: var(--kind-music-accent-hover);
  }
  .home-music-play svg {
    width: 16px;
    height: 16px;
  }
  /* the triangle's optical centre; a play symbol is not mirrored in RTL */
  .home-music-triangle {
    translate: 1px 0;
  }
  .home-music-spinner circle {
    stroke-dasharray: 26 12;
    transform-origin: center;
    animation: home-music-spin 0.9s linear infinite;
  }
  @keyframes home-music-spin {
    to {
      transform: rotate(360deg);
    }
  }
  .home-music-open {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    color: var(--text-primary);
    text-decoration: none;
    cursor: pointer;
  }
  /* the whole item opens the piece, except its Play button */
  .home-music-open::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
  }
  .home-music-open:focus-visible {
    outline: none;
  }
  .home-music-open:focus-visible::before {
    outline: 2px solid var(--kind-music-accent);
    outline-offset: 1px;
  }
  .home-music-title {
    display: -webkit-box;
    overflow: hidden;
    font-size: 13px;
    font-weight: 600;
    line-height: 1.3;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .home-music-composer {
    overflow: hidden;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .home-music-arrow {
    position: absolute;
    top: 20px;
    z-index: 2;
    display: none;
    place-items: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 50%;
    color: var(--text-secondary);
    background: var(--surface);
    box-shadow: var(--shadow-btn-hover);
    cursor: pointer;
    inset-inline-start: 4px;
  }
  .home-music-arrow.forward {
    inset-inline-start: auto;
    inset-inline-end: 4px;
  }
  .home-music-arrow:hover {
    color: var(--kind-music-accent);
  }
  .home-music-arrow svg:dir(rtl) {
    scale: -1 1;
  }
  @media (hover: hover) {
    .home-music-arrow {
      display: grid;
    }
  }
  @media (max-width: 650px) {
    .home-music-links {
      flex-wrap: wrap;
      width: 100%;
      row-gap: 8px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .home-music-item {
      transition: none;
    }
    .home-music-spinner circle {
      animation: none;
    }
  }
</style>
