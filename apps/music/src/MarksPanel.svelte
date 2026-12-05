<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ACCENT_DYNAMICS, LEVEL_DYNAMICS, type MusicDoc } from '@gladoffice/music-core'
  import LyricVersions from './LyricVersions.svelte'
  import type { Params } from '@gladoffice/i18n'
  import {
    EXPRESSION_PRESETS,
    addSlur,
    addWords,
    currentMarks,
    nextRehearsal,
    removeSlurs,
    removeWord,
    setDynamic,
    setHairpin,
    setOrnament,
    setOttava,
    setRehearsal,
    setTechnique,
    setTremolo,
    type MarkOp,
    type MarkTarget,
  } from './marks'
  import { translate, type MusicKey, type MusicStrings } from './strings'

  let {
    strings,
    target,
    run,
    onLyrics,
    doc,
    lang,
    apply,
  }: {
    strings: MusicStrings
    /** the score: its lyric versions (the Lyrics menu) */
    doc: MusicDoc
    /** the interface language */
    lang: string
    /** run ops as one undoable step; false when they were refused */
    apply: (ops: unknown[]) => boolean
    /** the shown track and the selected events; null without a selection */
    target: MarkTarget | null
    /** apply the ops as one undoable step, or explain why there are none */
    run: (ops: MarkOp[] | null, refused: MusicKey) => void
    /** open the lyrics field (docs/spec/music.md, Lyrics entry) */
    onLyrics: () => void
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  const current = $derived(target ? currentMarks(target) : null)
  const off = $derived(!target)
  let word = $state('')
  let rehearsal = $state('')
  const nextMark = $derived(target ? nextRehearsal(target.doc, target.track) : 'A')

  const value = (event: Event) => (event.currentTarget as HTMLSelectElement).value
  function choose<T extends string>(
    build: (target: MarkTarget, choice: T) => MarkOp[] | null,
    refused: MusicKey = 'marksNeedNote',
  ) {
    return (event: Event) => {
      if (target) run(build(target, value(event) as T), refused)
    }
  }

  const ORNAMENTS = [
    ['trill', 'ornTrill'],
    ['trillLine', 'ornTrillLine'],
    ['turn', 'ornTurn'],
    ['delayedTurn', 'ornDelayedTurn'],
    ['invertedTurn', 'ornInvertedTurn'],
    ['delayedInvertedTurn', 'ornDelayedInvertedTurn'],
    ['mordent', 'ornMordent'],
    ['invertedMordent', 'ornInvertedMordent'],
  ] as const
  const TREMOLOS = [
    ['1', 'trem1'],
    ['2', 'trem2'],
    ['3', 'trem3'],
    ['unmeasured', 'tremUnmeasured'],
  ] as const
  const HAIRPINS = [
    ['cresc', 'hairpinCresc'],
    ['dim', 'hairpinDim'],
    ['crescText', 'hairpinCrescText'],
    ['dimText', 'hairpinDimText'],
  ] as const
</script>

<div class="music-panel-body music-marks" role="tabpanel" aria-label={t('marks')}>
  <p class="music-marks-hint">
    {target ? t('marksHelp') : t('marksHint')}
  </p>

  <h2>{t('marksOnNotes')}</h2>
  <div class="music-marks-row" role="group" aria-label={t('slur')}>
    <span>{t('slur')}</span>
    <button
      type="button"
      class="music-tool"
      title={`${t('addSlur')} (S)`}
      data-command="music.addSlur"
      disabled={off}
      onclick={() => target && run(addSlur(target), 'slurNeedsTwo')}>{t('addSlur')}</button
    >
    <button
      type="button"
      class="music-tool"
      disabled={off || !current?.slurred}
      data-command="music.removeSlur"
      onclick={() => target && run(removeSlurs(target), 'editRefused')}>{t('removeSlur')}</button
    >
  </div>
  <label class="music-field">
    <span>{t('dynamic')}</span>
    <select
      disabled={off}
      value={current?.dyn ?? 'none'}
      onchange={choose(setDynamic)}
      data-command="music.dynamic"
      aria-label={t('dynamic')}
    >
      <option value="none">{t('markNone')}</option>
      <optgroup label={t('dynamicLevels')}>
        {#each LEVEL_DYNAMICS as d (d)}<option value={d}>{d}</option>{/each}
      </optgroup>
      <optgroup label={t('dynamicAccents')}>
        {#each ACCENT_DYNAMICS as d (d)}<option value={d}>{d}</option>{/each}
      </optgroup>
    </select>
  </label>
  <label class="music-field">
    <span>{t('hairpin')}</span>
    <select
      disabled={off}
      value={current?.hairpin ?? 'none'}
      title={t('hairpinKeys')}
      data-command="music.hairpin"
      aria-label={t('hairpin')}
      onchange={choose(setHairpin)}
    >
      <option value="none">{t('markNone')}</option>
      {#each HAIRPINS as [id, key] (id)}<option value={id}>{t(key)}</option>{/each}
    </select>
  </label>
  <label class="music-field">
    <span>{t('ornament')}</span>
    <select
      disabled={off}
      value={current?.orn ?? 'none'}
      onchange={choose(setOrnament)}
      data-command="music.ornament"
      aria-label={t('ornament')}
    >
      <option value="none">{t('markNone')}</option>
      {#each ORNAMENTS as [id, key] (id)}<option value={id}>{t(key)}</option>{/each}
    </select>
  </label>
  <label class="music-field">
    <span>{t('tremolo')}</span>
    <select
      disabled={off}
      value={current?.trem ?? 'none'}
      onchange={choose(setTremolo)}
      data-command="music.tremolo"
      aria-label={t('tremolo')}
    >
      <option value="none">{t('markNone')}</option>
      {#each TREMOLOS as [id, key] (id)}<option value={id}>{t(key)}</option>{/each}
    </select>
  </label>
  <label class="music-field">
    <span>{t('technique')}</span>
    <select
      disabled={off}
      value={current?.tech ?? 'none'}
      onchange={choose(setTechnique)}
      data-command="music.technique"
      aria-label={t('technique')}
    >
      <option value="none">{t('markNone')}</option>
      <option value="pizz">pizz.</option>
      <option value="arco">arco</option>
    </select>
  </label>
  <label class="music-field">
    <span>{t('ottava')}</span>
    <select
      disabled={off}
      value={current?.ottava ?? 'none'}
      onchange={choose(setOttava)}
      data-command="music.ottava"
      aria-label={t('ottava')}
    >
      <option value="none">{t('markNone')}</option>
      <option value="8va">{t('ottava8va')}</option>
      <option value="8vb">{t('ottava8vb')}</option>
    </select>
  </label>

  <h2>{t('marksAtPosition')}</h2>
  <div class="music-marks-row">
    <button
      type="button"
      class="music-tool"
      title={`${t('lyrics')} (L)`}
      onclick={onLyrics}
      data-command="music.lyrics">{t('lyrics')}</button
    >
  </div>
  <LyricVersions {doc} {lang} {t} {apply} />
  <form
    class="music-marks-text"
    onsubmit={(event) => {
      event.preventDefault()
      if (!target) return
      run(addWords(target, word), 'marksNeedText')
      word = ''
    }}
  >
    <label class="music-field wide">
      <span>{t('expressionText')}</span>
      <input
        type="text"
        disabled={off}
        maxlength="120"
        bind:value={word}
        data-command="music.expressionText"
        aria-label={t('expressionText')}
      />
    </label>
    <button type="submit" class="music-tool" disabled={off || !word.trim()}>{t('add')}</button>
  </form>
  <div class="music-suggestions" role="group" aria-label={t('expressionPresets')}>
    {#each EXPRESSION_PRESETS as preset (preset)}
      <button
        type="button"
        class="music-chip-button"
        lang="it"
        disabled={off}
        onclick={() => target && run(addWords(target, preset), 'marksNeedText')}>{preset}</button
      >
    {/each}
  </div>
  {#if current?.words.length}
    <div class="music-form" role="list" aria-label={t('expressionText')}>
      {#each current.words as text (text)}
        <span class="music-chip" role="listitem">
          {text}
          <button
            type="button"
            title={t('removeMark')}
            aria-label={`${t('removeMark')}: ${text}`}
            disabled={off}
            onclick={() => target && run(removeWord(target, text), 'editRefused')}>×</button
          >
        </span>
      {/each}
    </div>
  {/if}
  <form
    class="music-marks-text"
    onsubmit={(event) => {
      event.preventDefault()
      if (!target) return
      run(setRehearsal(target, rehearsal || nextMark), 'editRefused')
      rehearsal = ''
    }}
  >
    <label class="music-field wide">
      <span>{t('rehearsalMark')}</span>
      <input
        type="text"
        disabled={off}
        maxlength="16"
        data-command="music.rehearsalMark"
        aria-label={t('rehearsalMark')}
        placeholder={current?.rehearsal || nextMark}
        bind:value={rehearsal}
      />
    </label>
    <button type="submit" class="music-tool" disabled={off}>{t('set')}</button>
    <button
      type="button"
      class="music-tool"
      disabled={off || !current?.rehearsal}
      onclick={() => target && run(setRehearsal(target, ''), 'editRefused')}
      >{t('removeMark')}</button
    >
  </form>
</div>
