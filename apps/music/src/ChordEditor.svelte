<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { diatonicChords, parseKey } from '@gladoffice/music-core'
  import { translate, type MusicKey, type MusicMessage, type MusicStrings } from './strings'
  import { fitOverlay, showPopover } from './overlay'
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

  $effect(() => {
    input.focus()
    input.select()
  })

  function commit(symbol: string | null) {
    const refused = onSet(symbol === null || !symbol.trim() ? null : symbol.trim())
    if (refused) error = refused
    else onClose()
  }
</script>

<!-- an auto popover: Escape and a press outside close it (docs/spec/quality.md, Web
     platform); the score's shortcuts never see the keys typed here -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="music-popover"
  popover="auto"
  role="dialog"
  tabindex="-1"
  aria-label={t('chordAt', { bar, beat })}
  use:showPopover
  use:fitOverlay={{ ...at, gap: 12 }}
  ontoggle={(event) => event.newState === 'closed' && onClose()}
  onkeydown={(event) => event.stopPropagation()}
>
  <form
    onsubmit={(event) => {
      event.preventDefault()
      commit(value)
    }}
  >
    <label class="music-field wide">
      <span>{t('chordAt', { bar, beat })}</span>
      <input
        bind:this={input}
        type="text"
        bind:value
        autocomplete="off"
        spellcheck="false"
        aria-invalid={!!error}
      />
    </label>
    {#if error}<p class="music-error" role="alert">{t(error.key, error.params)}</p>{/if}
    <div class="music-suggestions" role="group" aria-label={t('diatonicChords')}>
      {#each suggestions as symbol (symbol)}
        <button type="button" class="music-chip-button" onclick={() => commit(symbol)}
          >{symbol}</button
        >
      {/each}
    </div>
    <div class="music-popover-actions">
      <button type="button" class="music-tool" onclick={() => commit(null)}
        >{t('removeChord')}</button
      >
      <button type="button" class="music-tool" onclick={onClose}>{t('cancel')}</button>
      <button type="submit" class="music-primary">{t('apply')}</button>
    </div>
  </form>
</div>
