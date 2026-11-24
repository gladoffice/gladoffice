<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Params } from '@gladoffice/i18n'
  import { translate, type MusicKey, type MusicStrings } from './strings'

  /** The banners over the score's top edge (docs/spec/music/editor.md, New song): the empty
      melody's and Suggest chords'. Each ends with a × (Close): the melody's hides it while
      the editor stays open (not stored); the suggestion's is Cancel. */
  let {
    strings,
    emptyMelody,
    musicLibrary,
    onOpenExample,
    onMusicLibrary,
    suggesting,
    onAccept,
    onCancel,
  }: {
    strings: MusicStrings
    emptyMelody: boolean
    musicLibrary?: { href: string }
    onOpenExample: () => Promise<void>
    onMusicLibrary: (event: MouseEvent) => void
    suggesting: boolean
    onAccept: () => void
    onCancel: () => void
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  let melodyClosed = $state(false)
</script>

<div class="music-banners">
  {#if emptyMelody && !melodyClosed}
    <div class="music-banner" role="status">
      <span>{t('emptyMelody')}</span>
      <button type="button" class="music-tool" onclick={() => void onOpenExample()}
        >{t('openExample')}</button
      >
      {#if musicLibrary}
        <a class="music-tool" href={musicLibrary.href} onclick={onMusicLibrary}
          >{t('musicLibrary')}</a
        >
      {/if}
      <button
        type="button"
        class="gladoffice-dialog-close"
        data-close
        aria-label={t('close')}
        onclick={() => (melodyClosed = true)}
      ></button>
    </div>
  {/if}
  {#if suggesting}
    <div class="music-banner music-suggestion" role="status">
      <span>{t('suggestPreview')}</span>
      <button type="button" class="music-primary" onclick={onAccept}>{t('accept')}</button>
      <button type="button" class="music-tool" onclick={onCancel}>{t('cancel')}</button>
      <button
        type="button"
        class="gladoffice-dialog-close"
        data-close
        aria-label={t('close')}
        onclick={onCancel}
      ></button>
    </div>
  {/if}
</div>

<style>
  /* the × (the shared dialog close button) at the end of its banner's row */
  .music-banner .gladoffice-dialog-close {
    margin-inline-start: auto;
  }
</style>
