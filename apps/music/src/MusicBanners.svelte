<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Params } from '@gladoffice/i18n'
  import { translate, type MusicKey, type MusicStrings } from './strings'

  /** The Suggest chords banner over the score's top edge (docs/spec/music/editor.md, New
      song); its × is Cancel. */
  let {
    strings,
    suggesting,
    onAccept,
    onCancel,
  }: {
    strings: MusicStrings
    suggesting: boolean
    onAccept: () => void
    onCancel: () => void
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
</script>

<div class="music-banners">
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
