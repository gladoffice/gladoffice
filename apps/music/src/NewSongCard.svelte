<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { fittingStyles, type AccompanimentStyleId } from '@gladoffice/music-core'
  import type { Params } from '@gladoffice/i18n'
  import { letterKey } from '@gladoffice/ui/letter-key'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import type { MusicController } from './controller.svelte'
  import { translate, type MusicKey, type MusicStrings } from './strings'

  /**
   * The new-song card (docs/spec/music/editor.md, New song), after the Image start card. Any
   * edit closes it, so Pop, the starter's own band, is the chosen style while it shows.
   */
  let {
    strings,
    controller,
    apply,
    musicLibrary,
    onOpenExample,
    onMusicLibrary,
  }: {
    strings: MusicStrings
    controller: MusicController
    apply: (ops: unknown[]) => boolean
    musicLibrary?: { href: string }
    onOpenExample: () => Promise<void>
    onMusicLibrary: (event: MouseEvent) => void
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  const choices = $derived<(AccompanimentStyleId | 'none')[]>([
    'none',
    ...fittingStyles(controller.doc).map((style) => style.id),
  ])
  const headingId = $props.id()
  const start = untrack(() => controller.doc)
  let open = $state(true)
  let card = $state<HTMLElement>()
  /** focus goes back to the score only from the card, never from where the user went */
  function close(): void {
    if (card?.contains(document.activeElement))
      card.parentElement?.querySelector<HTMLElement>('.music-score')?.focus({ preventScroll: true })
    open = false
  }
  function choose(style: AccompanimentStyleId | 'none'): void {
    if (style !== 'pop') apply([{ op: 'setAccompanimentStyle', style }])
    close()
  }
  $effect(() => {
    if (open && controller.doc !== start) untrack(close)
  })
  $effect(() => {
    if (!card) return
    const section = card
    section.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
    // Escape closes the card; A–G, as the card says, closes it and writes on the score
    const escape = (event: KeyboardEvent) => {
      const letter =
        /^[a-g]$/.test(letterKey(event)) && !event.ctrlKey && !event.metaKey && !event.altKey
      if (event.key !== 'Escape' && !letter) return
      event.preventDefault()
      event.stopPropagation()
      const score = section.parentElement?.querySelector<HTMLElement>('.music-score')
      close()
      if (letter) score?.dispatchEvent(new KeyboardEvent('keydown', event))
    }
    section.addEventListener('keydown', escape)
    return () => section.removeEventListener('keydown', escape)
  })
</script>

{#if open}<section bind:this={card} class="music-new-song" aria-labelledby={headingId}>
    <div class="music-new-song-head">
      <h2 id={headingId}>{t('newSong')}</h2>
      <button
        type="button"
        class="gladoffice-dialog-close"
        data-close
        aria-label={t('close')}
        onclick={close}
      ></button>
    </div>
    <div class="music-new-song-styles" role="group" aria-label={t('accompanimentStyle')}>
      {#each choices as id (id)}
        <button
          type="button"
          class="music-tool"
          aria-pressed={id === 'pop'}
          data-style={id}
          onclick={() => choose(id)}>{t(`style_${id}`)}</button
        >
      {/each}
    </div>
    <p>{t('emptyMelody')}</p>
    <div class="music-new-song-actions">
      <button
        type="button"
        class="music-tool"
        onclick={() => {
          close()
          void onOpenExample()
        }}>{t('openExample')}</button
      >
      {#if musicLibrary}
        <a
          class="music-tool"
          href={musicLibrary.href}
          onclick={(event) => {
            if (plainClick(event)) close()
            onMusicLibrary(event)
          }}>{t('musicLibrary')}</a
        >
      {/if}
    </div>
  </section>{/if}

<style>
  .music-new-song {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    z-index: 3;
    max-width: min(420px, calc(100% - 32px));
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-5);
    border: 1px solid var(--border);
    border-radius: var(--radius-8, 8px);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-menu);
    font-size: var(--text-sm);
  }
  .music-new-song-head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  h2 {
    margin: 0;
    font-size: 15px;
  }
  .music-new-song-head .gladoffice-dialog-close {
    margin-inline-start: auto;
  }
  p {
    margin: 0;
  }
  .music-new-song-styles,
  .music-new-song-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .music-new-song .music-tool {
    border-color: var(--border);
  }
  .music-new-song-styles [aria-pressed='true'] {
    border-color: var(--accent);
    color: var(--accent);
  }
  .music-new-song-actions .music-tool {
    color: var(--accent);
  }
</style>
