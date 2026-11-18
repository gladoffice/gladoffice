<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Params } from '@gladoffice/i18n'
  import { fitOverlay, showPopover } from './overlay'
  import { translate, type MusicKey, type MusicStrings } from './strings'

  /** Transpose (docs/spec/music.md, Transpose): the whole song or the selection, by an interval. */
  let {
    strings,
    hasSelection,
    at,
    onApply,
    onClose,
  }: {
    strings: MusicStrings
    hasSelection: boolean
    at: { x: number; y: number }
    onApply: (scope: 'piece' | 'selection', semitones: number) => void
    onClose: () => void
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  // svelte-ignore state_referenced_locally
  let scope = $state<'piece' | 'selection'>(hasSelection ? 'selection' : 'piece')
  let semitones = $state(2)
  const intervals = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
  const name = (n: number) => t(`interval${Math.abs(n)}` as MusicKey)
  const titleId = $props.id()
</script>

<!-- an auto popover: Escape and a press outside close it (docs/spec/quality.md, Web platform) -->
<div
  class="music-popover music-transpose gladoffice-dialog"
  popover="auto"
  role="dialog"
  aria-label={t('transpose')}
  tabindex="-1"
  use:showPopover
  use:fitOverlay={at}
  ontoggle={(event) => event.newState === 'closed' && onClose()}
>
  <div class="gladoffice-dialog-header">
    <h2 class="gladoffice-dialog-title" id={titleId}>{t('transpose')}</h2>
    <!-- the ×: Cancel by another name, for the pointer; this editor has no "Close" string, and a name of Cancel would repeat the real Cancel button's, so the keyboard and screen readers use that and Escape -->
    <button data-close
      type="button"
      class="gladoffice-dialog-close"
      aria-hidden="true"
      tabindex="-1"
      onclick={onClose}
    ></button>
  </div>
  <fieldset aria-labelledby={titleId}>
    <label class="music-check">
      <input type="radio" name="music-transpose-scope" value="piece" bind:group={scope} />
      <span>{t('transposeWhole')}</span>
    </label>
    <label class="music-check">
      <input
        type="radio"
        name="music-transpose-scope"
        value="selection"
        disabled={!hasSelection}
        bind:group={scope}
      />
      <span>{t('transposeSelection')}</span>
    </label>
  </fieldset>
  <label class="music-field wide">
    <span>{t('transposeInterval')}</span>
    <select bind:value={semitones}>
      {#each intervals as n (n)}
        <option value={n}>{t('transposeUp', { interval: name(n) })}</option>
      {/each}
      {#each intervals as n (n)}
        <option value={-n}>{t('transposeDown', { interval: name(n) })}</option>
      {/each}
    </select>
  </label>
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={onClose}>{t('cancel')}</button>
    <button
      type="button"
      class="gladoffice-dialog-primary"
      onclick={() => onApply(scope === 'selection' && hasSelection ? 'selection' : 'piece', semitones)}
      >{t('apply')}</button
    >
  </div>
</div>
