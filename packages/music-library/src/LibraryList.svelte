<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The music library's list of pieces: a row per piece with ▶, its facts and Open
  // (MusicLibrary.svelte).
  import type { Params } from '@gladoffice/i18n'
  import MenuButton from '@gladoffice/ui/svelte/MenuButton.svelte'
  import { modelOf } from '@gladoffice/platform/author-model'
  import type { LibraryCatalog, LibraryPiece, LibraryStyle } from './catalog'
  import { formatLength, type Facet } from './facets'
  import { composerName, type ComposerNames } from './composers'
  import type { PreviewControl } from './preview.svelte'
  import type { LibraryView } from './url'
  import type { LibraryKey } from './strings'

  let {
    t,
    number,
    catalog,
    shown,
    visible = $bindable(),
    page,
    list = $bindable(),
    sentinel = $bindable(),
    player,
    opening,
    composers,
    styles,
    nameOf,
    styleName,
    rowStyleName,
    valueLabel,
    href,
    valueView,
    follow,
    prepare,
    preview,
    open,
    download,
  }: {
    t: (key: LibraryKey, params?: Params) => string
    number: Intl.NumberFormat
    catalog: LibraryCatalog
    shown: LibraryPiece[]
    visible: number
    page: number
    list: HTMLElement | undefined
    sentinel: HTMLElement | undefined
    player: PreviewControl
    opening: string | null
    composers: ComposerNames | null
    styles: Map<string, LibraryStyle>
    nameOf: (piece: LibraryPiece) => string
    styleName: (style: LibraryStyle | undefined, qualified?: boolean) => string
    rowStyleName: (piece: LibraryPiece) => string
    valueLabel: (facet: Exclude<Facet, 'style' | 'collection'>, value: string) => string
    href: (next: LibraryView) => string
    valueView: (facet: 'style' | 'mood' | 'author', value: string) => LibraryView
    follow: (event: MouseEvent, next: LibraryView) => boolean
    prepare: (piece: LibraryPiece) => void
    preview: (piece: LibraryPiece) => void
    open: (piece: LibraryPiece) => Promise<void>
    /** the Download menu's formats (Download); absent, no menu */
    download?: (piece: LibraryPiece, format: 'gladmusic' | 'mxl') => Promise<void>
  } = $props()

  let moodHead = $state<HTMLElement>()
  /** the Mood column's width; 0 while the column is hidden */
  let moodRoom = $state(0)
  const tagWidth = $derived.by(() => {
    const pen = document.createElement('canvas').getContext('2d')
    if (pen && moodHead) pen.font = getComputedStyle(moodHead).font
    // the tag's padding and border, and a pixel for rounding
    return (text: string) => (pen?.measureText(text).width ?? 0) + 17
  })
  /** the tags that fit whole and the "+1" that counts the others; else the first tag alone */
  function moodsThatFit(tags: string[]): { fits: number; more: number } {
    for (let fits = tags.length; fits > 0; fits--) {
      const more = tags.length - fits
      const row = more ? [...tags.slice(0, fits), `+${more}`] : tags
      if (!moodRoom || row.reduce((sum, tag) => sum + tagWidth(tag) + 4, -4) <= moodRoom)
        return { fits, more }
    }
    return { fits: 1, more: 0 }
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

<section
  class="ml-list"
  aria-label={t('libraryTitle')}
  style:--ml-length={JSON.stringify(t('columnLength'))}
  style:--ml-tempo={JSON.stringify(t('columnTempo'))}
  bind:this={list}
>
  <div class="ml-row ml-head" aria-hidden="true">
    <span></span><span>{t('columnName')}</span><span class="ml-col-style">{t('columnStyle')}</span
    ><span class="ml-col-moods" bind:this={moodHead} bind:clientWidth={moodRoom}
      >{t('columnMood')}</span
    ><span class="ml-col-num">{t('columnLength')}</span><span class="ml-col-num ml-tempo"
      >{t('columnTempo')}</span
    ><span class="ml-col-author">{t('columnAuthor')}</span><span class="ml-open">{t('open')}</span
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
        {@const authorView = valueView(
          'author',
          piece.collection === 'classical'
            ? catalog.composerIds?.[piece.author] || author
            : modelOf(author),
        )}
        {@const tags = piece.moods.slice(0, 3).map((mood) => valueLabel('mood', mood))}
        {@const { fits, more } = moodsThatFit(tags)}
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
              >{/if}{#if piece.aiTranscribedFrom}<span
                class="ml-ai"
                title={t('aiTranscribedTitle', { print: piece.aiTranscribedFrom })}
                >{t('aiTranscribedBadge')}</span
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
            >{#each piece.moods.slice(0, fits) as mood, index (mood)}<a
                class="ml-tag"
                title={more || fits > 1 ? tags[index] : tags.join(', ')}
                href={href(valueView('mood', mood))}
                onclick={(event) => follow(event, valueView('mood', mood))}>{tags[index]}</a
              >{/each}{#if more}<span
                class="ml-tag ml-tag-rest"
                data-more-moods
                title={tags.slice(fits).join(', ')}>+{more}</span
              >{/if}</span
          >
          <span class="ml-col-num">{formatLength(piece.seconds)}</span>
          <span class="ml-col-num ml-tempo" title={t('bpmValue', { n: number.format(piece.bpm) })}
            >{number.format(piece.bpm)}</span
          >
          <!-- a composer's short name where space is tight; the full one on hover and for readers -->
          <a
            class="ml-col-author"
            href={href(authorView)}
            title={composer}
            onclick={(event) => follow(event, authorView)}
            >{#if piece.collection}<span aria-hidden="true"
                >{composerName(author, composers, { short: true })}</span
              ><span class="ml-sr">{composer}</span>{:else}{author}{/if}</a
          >
          <button
            type="button"
            class="ml-open"
            title={t('openTitle', { name })}
            aria-label={t('openTitle', { name })}
            disabled={opening === piece.id}
            onclick={() => void open(piece)}>{t('open')}</button
          >
          {#if download}
            <MenuButton
              label={t('download')}
              title={t('downloadTitle', { name })}
              className="ml-download"
              items={[
                {
                  label: t('downloadGladmusic'),
                  command: 'music-library.download.gladmusic',
                  run: () => void download(piece, 'gladmusic'),
                },
                {
                  label: t('downloadMusicXml'),
                  command: 'music-library.download.mxl',
                  run: () => void download(piece, 'mxl'),
                },
              ]}
            />
          {/if}
        </li>
      {/each}
    </ul>
    {#if visible < shown.length}
      <div class="ml-more" bind:this={sentinel}>
        <button type="button" class="ml-text-button" onclick={() => (visible += page)}
          >{t('showMore')}</button
        >
      </div>
    {/if}
  {/if}
</section>

<style>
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
  a:focus-visible {
    outline: 2px solid var(--kind-music-accent);
    outline-offset: 1px;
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
  .ml-state {
    margin: 0;
    padding: 32px 20px;
    color: var(--text-secondary);
  }
  .ml-list {
    /* a column that grows with its words has the same words in every row (.ml-col-num::after),
       so the rows, each its own grid, stay aligned */
    --ml-numbers: minmax(52px, max-content) minmax(48px, max-content);
    --ml-buttons: minmax(64px, max-content) 120px;
    --ml-columns: 36px minmax(130px, 2fr) minmax(100px, 1.3fr) minmax(60px, 1.6fr) var(--ml-numbers)
      130px var(--ml-buttons);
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
  /* above the dialog's 16px for every svg (same specificity, later in one stylesheet before the split) */
  :global(.music-library) .ml-play svg {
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
  .ml-loop,
  .ml-ai {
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
  /* a period name ("Baroque (c. 1600–1750)") is wider than the column at 1280 px: wrap, never clip */
  .ml-col-style {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .ml-col-style.ml-style-path {
    font-size: 12px;
    line-height: 1.35;
  }
  .ml-tag {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
  /* the header's word, unseen, keeps every row's column as wide as the header's */
  .ml-col-num::after {
    content: var(--ml-length);
    display: block;
    height: 0;
    overflow: hidden;
    visibility: hidden;
    font-size: 12px;
  }
  .ml-tempo::after {
    content: var(--ml-tempo);
  }
  .ml-tag-rest {
    flex: none;
  }
  .ml-head .ml-open {
    visibility: hidden;
    height: 0;
    padding-block: 0;
    border-block: 0;
    /* the rows' size: the hidden button is as wide as theirs */
    font-size: 13px;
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
  /* the button is the shared menu button's (Download) */
  .ml-row :global(.ml-download) {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 5px 10px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
  }
  .ml-row :global(.ml-download:hover) {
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
      --ml-columns: 36px minmax(140px, 2fr) minmax(110px, 1.3fr) var(--ml-numbers) var(--ml-buttons);
    }
    .ml-col-moods,
    .ml-col-author {
      display: none;
    }
  }
  @media (max-width: 720px) {
    .ml-head {
      display: none;
    }
    .ml-row {
      grid-template-columns: 36px minmax(0, 1fr) auto auto;
      grid-template-areas:
        'play name open download'
        'play meta open download';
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
    .ml-row > :global(.gladoffice-menu-button) {
      grid-area: download;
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
