<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { diatonicChords, parseKey } from '@gladoffice/music-core'
  import { translate, type MusicKey, type MusicStrings } from './strings'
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
    /** set (or with null remove) the chord; an error message when refused */
    onSet: (symbol: string | null) => string | null
    onClose: () => void
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  // svelte-ignore state_referenced_locally
  let value = $state(current)
  let error = $state('')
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

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="music-popover"
  role="dialog"
  tabindex="-1"
  aria-label={t('chordAt', { bar, beat })}
  style:left="{at.x}px"
  style:top="{at.y + 12}px"
  onkeydown={(event) => {
    event.stopPropagation()
    if (event.key === 'Escape') onClose()
  }}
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
    {#if error}<p class="music-error" role="alert">{error}</p>{/if}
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
