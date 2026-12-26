<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { diatonicChords, parseKey } from '@gladoffice/music-core'
  import { translate, type MusicKey, type MusicMessage, type MusicStrings } from './strings'
  import { closeInEditor, fitOverlay, showPopover } from './overlay'
  import type { Params } from '@gladoffice/i18n'

  let {
    strings,
    keyName,
    bar,
    beat,
    current,
    at,
    onSet,
    onClose,
  }: {
    strings: MusicStrings
    keyName: string
    bar: number
    beat: number
    current: string
    at: { x: number; y: number }
    /** set (or with null remove) the chord; a message key when refused */
    onSet: (symbol: string | null) => MusicMessage | null
    onClose: () => void
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  // svelte-ignore state_referenced_locally
  let value = $state(current)
  let error = $state<MusicMessage | null>(null)
  const suggestions = $derived(diatonicChords(parseKey(keyName) ?? parseKey('C major')!))
  let input: HTMLInputElement
  const titleId = $props.id()

  $effect(() => {
    input.focus()
    input.select()
  })

  function commit(symbol: string | null) {
    if (symbol === current) return onClose()
    const refused = onSet(symbol === null || !symbol.trim() ? null : symbol.trim())
    if (refused) error = refused
    else onClose()
  }
</script>

<!-- a manual popover: Escape and a press elsewhere in the editor close it (docs/spec/quality.md,
     Web platform); leaving the tab never does, so a chord being typed stays (shell.md,
     Background tabs rest); the score's shortcuts never see the keys typed here -->
<div
  class="music-popover gladoffice-dialog"
  popover="manual"
  role="dialog"
  tabindex="-1"
  aria-label={t('chordAt', { bar, beat })}
  use:showPopover
  use:fitOverlay={{ ...at, gap: 12 }}
  use:closeInEditor={{ close: onClose }}
  ontoggle={(event) => event.newState === 'closed' && onClose()}
  onkeydown={(event) => event.stopPropagation()}
>
  <form
    onsubmit={(event) => {
      event.preventDefault()
      commit(value)
    }}
  >
    <div class="gladoffice-dialog-header">
      <h2 class="gladoffice-dialog-title" id={titleId}>{t('chordAt', { bar, beat })}</h2>
      <button
        data-close
        type="button"
        class="gladoffice-dialog-close"
        aria-label={t('close')}
        onclick={onClose}
      ></button>
    </div>
    <div class="music-field wide">
      <input
        bind:this={input}
        type="text"
        bind:value
        autocomplete="off"
        spellcheck="false"
        aria-labelledby={titleId}
        aria-invalid={!!error}
      />
    </div>
    {#if error}<p class="music-error" role="alert">{t(error.key, error.params)}</p>{/if}
    <div class="music-suggestions" role="group" aria-label={t('diatonicChords')}>
      {#each suggestions as symbol (symbol)}
        <button type="button" class="music-chip-button" onclick={() => commit(symbol)}
          >{symbol}</button
        >
      {/each}
    </div>
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={() => commit(null)}>{t('removeChord')}</button>
      <button type="button" onclick={onClose}>{t('cancel')}</button>
      <button type="submit" class="gladoffice-dialog-primary">{t('apply')}</button>
    </div>
  </form>
</div>
