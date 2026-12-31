<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  import type { Duration } from '@gladoffice/music-core'
  import type { MusicKey } from './strings'

  /** The palette's values (MuseScore's number keys); 32nd and 64th sit in the overflow. */
  const VALUES: { base: Duration['base']; key: MusicKey; digit: string }[] = [
    { base: 1, key: 'durWhole', digit: '7' },
    { base: 2, key: 'durHalf', digit: '6' },
    { base: 4, key: 'durQuarter', digit: '5' },
    { base: 8, key: 'durEighth', digit: '4' },
    { base: 16, key: 'dur16th', digit: '3' },
  ]
  export const MORE_VALUES: typeof VALUES = [
    { base: 32, key: 'dur32nd', digit: '2' },
    { base: 64, key: 'dur64th', digit: '1' },
  ]
</script>

<script lang="ts">
  import type { VoiceNo } from '@gladoffice/music-core'
  import { INPUT_VOICES, toggleTie, toggleTriplet, type EditResult } from './entry'
  import type { Address, MusicController } from './controller.svelte'
  import type { Params } from '@gladoffice/i18n'

  /** The note palette under the toolbar (docs/spec/music.md): voice, values, accidentals, rhythm, entry sound. */
  let {
    controller,
    t,
    shortcut,
    editable,
    inputVoice,
    inputDur,
    moreValues = $bindable(),
    first,
    firstEvent,
    playOnEntry,
    piano,
    track,
    run,
    setVoice,
    pickValue,
    toggleDot,
    rest,
    transposeBy,
    setPlayOnEntry,
    togglePiano,
  }: {
    controller: MusicController
    t: (key: MusicKey, params?: Params) => string
    shortcut: (keys: string) => string
    editable: boolean
    inputVoice: VoiceNo
    inputDur: Duration
    moreValues: boolean
    first: Address | undefined
    firstEvent: ReturnType<MusicController['event']>
    playOnEntry: boolean
    piano: boolean
    track: () => string
    run: (edit: EditResult) => boolean
    setVoice: (next: VoiceNo) => void
    pickValue: (dur: Duration) => void
    toggleDot: () => void
    rest: () => void
    transposeBy: (by: { steps?: number; semitones?: number }) => void
    setPlayOnEntry: (on: boolean) => void
    togglePiano: () => void
  } = $props()
</script>

{#snippet noteIcon(base: Duration['base'])}
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <ellipse cx="6" cy="12" rx="3" ry="2.2" class:filled={base >= 4} />
    {#if base > 1}<path d="M9 12V2" />{/if}
    {#if base >= 8}<path d="M9 2c2 1 3 2.5 3 4" />{/if}
    {#if base >= 16}<path d="M9 5c2 1 3 2.5 3 4" />{/if}
    {#if base >= 32}<path d="M9 7c2 1 3 2.5 3 4" />{/if}
    {#if base >= 64}<path d="M9 9c2 1 3 2.5 3 4" />{/if}
  </svg>
{/snippet}

<div class="music-palette" role="toolbar" aria-label={t('notePalette')}>
  <div class="music-group" role="group" aria-label={t('voice')}>
    {#each INPUT_VOICES as v (v)}
      <button
        type="button"
        class="music-tool music-voice"
        data-command={`music.voiceN.${v}`}
        aria-pressed={inputVoice === v}
        aria-label={t('voiceN', { n: v })}
        title={`${t('voiceN', { n: v })} (V)`}
        disabled={!editable}
        onclick={() => setVoice(v)}>{v}</button
      >
    {/each}
  </div>
  <div class="music-group" role="group" aria-label={t('duration')}>
    {#each VALUES as d (d.base)}
      <button
        type="button"
        class="music-tool music-duration"
        data-command={`music.${d.key}`}
        aria-pressed={inputDur.base === d.base}
        aria-label={t(d.key)}
        title={`${t(d.key)} (${d.digit})`}
        disabled={!editable}
        onclick={() => pickValue({ base: d.base })}
      >
        {@render noteIcon(d.base)}
      </button>
    {/each}
    <span class="music-more">
      <button
        type="button"
        class="music-tool"
        aria-pressed={inputDur.base >= 32}
        aria-expanded={moreValues}
        aria-label={t('moreValues')}
        title={t('moreValues')}
        data-command="music.moreValues"
        data-picker
        disabled={!editable}
        onclick={() => (moreValues = !moreValues)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><circle cx="3.5" cy="8" r="1.2" class="filled" /><circle
            cx="8"
            cy="8"
            r="1.2"
            class="filled"
          /><circle cx="12.5" cy="8" r="1.2" class="filled" /></svg
        >
      </button>
      {#if moreValues}
        <span class="music-more-menu" role="group" aria-label={t('moreValues')}>
          {#each MORE_VALUES as d (d.base)}
            <button
              type="button"
              class="music-tool music-duration"
              data-command={`music.${d.key}`}
              aria-pressed={inputDur.base === d.base}
              aria-label={t(d.key)}
              title={`${t(d.key)} (${d.digit})`}
              onclick={() => pickValue({ base: d.base })}
            >
              {@render noteIcon(d.base)}
            </button>
          {/each}
        </span>
      {/if}
    </span>
    <button
      type="button"
      class="music-tool"
      aria-pressed={!!inputDur.dots}
      aria-label={t('dot')}
      data-command="music.dot"
      title={`${t('dot')} (.)`}
      disabled={!editable}
      onclick={toggleDot}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2" class="filled" /></svg
      >
    </button>
    <button
      type="button"
      class="music-tool"
      aria-pressed={!!firstEvent && firstEvent.pitch === null}
      aria-label={t('makeRest')}
      data-command="music.makeRest"
      title={`${t('makeRest')} (0)`}
      disabled={!editable}
      onclick={rest}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2l4 4-3 3 4 4c-2-1-4 0-3 2" /></svg>
    </button>
  </div>
  <div class="music-group" role="group" aria-label={t('accidentals')}>
    <button
      type="button"
      class="music-tool"
      aria-label={t('sharpen')}
      data-command="music.sharpen"
      title={`${t('sharpen')} (+)`}
      disabled={!editable}
      onclick={() => transposeBy({ semitones: 1 })}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><path d="M6 2.5v11M10 2.5v11M3.5 6.5l9-2M3.5 11.5l9-2" /></svg
      >
    </button>
    <button
      type="button"
      class="music-tool"
      aria-label={t('flatten')}
      data-command="music.flatten"
      title={`${t('flatten')} (-)`}
      disabled={!editable}
      onclick={() => transposeBy({ semitones: -1 })}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><path d="M5.5 2v11.5c2.5-1 6-2.5 6-5 0-2-2.5-2-6 .5" /></svg
      >
    </button>
  </div>
  <div class="music-group" role="group" aria-label={t('rhythm')}>
    <button
      type="button"
      class="music-tool"
      aria-pressed={!!firstEvent?.tie}
      aria-label={t('tie')}
      data-command="music.tie"
      title={`${t('tie')} (T)`}
      disabled={!editable}
      onclick={() => first && run(toggleTie(controller.doc, track(), first))}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 9c3 3.5 9 3.5 12 0" /></svg>
    </button>
    <button
      type="button"
      class="music-tool"
      aria-pressed={!!firstEvent?.tuplet}
      aria-label={t('triplet')}
      data-command="music.triplet"
      title={`${t('triplet')} (${shortcut('⌘3')}, R)`}
      disabled={!editable}
      onclick={() => first && run(toggleTriplet(controller.doc, track(), first))}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><path d="M2 6V3.5h12V6" /><text x="8" y="14" text-anchor="middle">3</text></svg
      >
    </button>
  </div>
  <div class="music-group">
    <button
      type="button"
      class="music-tool"
      aria-pressed={playOnEntry}
      aria-label={t('playOnEntry')}
      data-command="music.playOnEntry"
      title={t('playOnEntryTooltip')}
      onclick={() => setPlayOnEntry(!playOnEntry)}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M2.5 6h2.5l3.5-3v10l-3.5-3h-2.5z" />
        {#if playOnEntry}<path
            d="M11 5.5c1.3 1.4 1.3 3.6 0 5M12.8 3.8c2.2 2.4 2.2 6 0 8.4"
          />{:else}<path d="M11 6l3.5 4M14.5 6 11 10" />{/if}
      </svg>
    </button>
    <button
      type="button"
      class="music-tool music-piano-toggle"
      aria-expanded={piano}
      aria-label={t('pianoKeyboard')}
      data-command="music.pianoKeyboard"
      title={t('pianoKeyboardTooltip')}
      onclick={togglePiano}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><rect x="1.5" y="3" width="13" height="10" rx="1" /><path
          d="M5.5 3v10M10.5 3v10M4.5 3v5M6.5 3v5M9.5 3v5M11.5 3v5"
        /></svg
      >
    </button>
    {#if typeof navigator.requestMIDIAccess === 'function'}
      <button
        type="button"
        class="music-tool"
        aria-pressed={controller.midiKeyboard}
        aria-label={t('midiKeyboard')}
        data-command="music.midiKeyboard"
        title={t('midiKeyboardTooltip')}
        onclick={() => (controller.midiKeyboard = !controller.midiKeyboard)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><circle cx="8" cy="8" r="6.2" /><path
            d="M4.6 8h.01M5.6 10.4h.01M8 11.4h.01M10.4 10.4h.01M11.4 8h.01"
            stroke-width="1.8"
            stroke-linecap="round"
          /></svg
        >
      </button>
    {/if}
  </div>
</div>
