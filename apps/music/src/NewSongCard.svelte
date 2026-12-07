<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { AccompanimentStyleId } from '@gladoffice/music-core'
  import type { Params } from '@gladoffice/i18n'
  import { translate, type MusicKey, type MusicStrings } from './strings'

  /** The new-song card (docs/spec/music/editor.md, New song), after the Image start card. */
  let {
    strings,
    styles,
    musicLibrary,
    onChoose,
    onOpenExample,
    onMusicLibrary,
    onClose,
  }: {
    strings: MusicStrings
    /** the styles that fit the meter; Pop is the starter's own band */
    styles: AccompanimentStyleId[]
    musicLibrary?: { href: string }
    onChoose: (style: AccompanimentStyleId | 'none') => void
    onOpenExample: () => void
    onMusicLibrary: (event: MouseEvent) => void
    onClose: () => void
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  const choices = $derived<(AccompanimentStyleId | 'none')[]>(['none', ...styles])
  const headingId = $props.id()
  let card: HTMLElement
  $effect(() => {
    card.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
    // the card's own Escape, before the editor's keys see it
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    card.addEventListener('keydown', escape)
    return () => card.removeEventListener('keydown', escape)
  })
</script>

<section bind:this={card} class="music-new-song" aria-labelledby={headingId}>
  <div class="music-new-song-head">
    <h2 id={headingId}>{t('newSong')}</h2>
    <button
      type="button"
      class="gladoffice-dialog-close"
      data-close
      aria-label={t('close')}
      onclick={onClose}
    ></button>
  </div>
  <div class="music-new-song-styles" role="group" aria-label={t('accompanimentStyle')}>
    {#each choices as id (id)}
      <button
        type="button"
        class="music-tool"
        aria-pressed={id === 'pop'}
        data-style={id}
        onclick={() => onChoose(id)}>{t(`style_${id}`)}</button
      >
    {/each}
  </div>
  <p>{t('emptyMelody')}</p>
  <div class="music-new-song-actions">
    <button type="button" class="music-tool" onclick={onOpenExample}>{t('openExample')}</button>
    {#if musicLibrary}
      <a class="music-tool" href={musicLibrary.href} onclick={onMusicLibrary}>{t('musicLibrary')}</a
      >
    {/if}
  </div>
</section>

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
