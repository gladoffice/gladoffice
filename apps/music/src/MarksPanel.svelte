<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ACCENT_DYNAMICS, LEVEL_DYNAMICS, tabOf, type MusicDoc } from '@gladoffice/music-core'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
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
    tabString,
    type MarkOp,
    type MarkTarget,
  } from './marks'
  import { translate, type MusicKey, type MusicStrings } from './strings'

  let {
    strings,
    target,
    pitch,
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
    /** the one selected note of a chord */
    pitch?: number
    /** apply the ops as one undoable step, or explain why there are none */
    run: (ops: MarkOp[] | null, refused: MusicKey) => void
    /** open the lyrics field (docs/spec/music.md, Lyrics entry) */
    onLyrics: () => void
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  const current = $derived(target ? currentMarks(target) : null)
  const off = $derived(!target)
  const tabbed = $derived(
    !!target && !!tabOf(target.doc.tracks.find((track) => track.id === target.track)),
  )
  const onString = $derived(tabString(target, pitch))
  let word = $state('')
  let rehearsal = $state('')
  const nextMark = $derived(target ? nextRehearsal(target.doc, target.track) : 'A')

  /** the shared Select's trigger carries the picked value */
  const value = (event: Event) => (event.currentTarget as HTMLButtonElement).value
  /** each list's first row: no mark */
  const none = $derived({ value: 'none', label: t('markNone') })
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
  <div class="music-field">
    <span>{t('dynamic')}</span>
    <LazySelect
      disabled={off}
      value={current?.dyn ?? 'none'}
      options={[
        none,
        ...LEVEL_DYNAMICS.map((d) => ({ value: d as string, label: d, group: t('dynamicLevels') })),
        ...ACCENT_DYNAMICS.map((d) => ({
          value: d as string,
          label: d,
          group: t('dynamicAccents'),
        })),
      ]}
      onchange={choose(setDynamic)}
      data-command="music.dynamic"
      aria-label={t('dynamic')}
    />
  </div>
  <div class="music-field">
    <span>{t('hairpin')}</span>
    <LazySelect
      disabled={off}
      value={current?.hairpin ?? 'none'}
      options={[none, ...HAIRPINS.map(([id, key]) => ({ value: id as string, label: t(key) }))]}
      title={t('hairpinKeys')}
      data-command="music.hairpin"
      aria-label={t('hairpin')}
      onchange={choose(setHairpin)}
    />
  </div>
  <div class="music-field">
    <span>{t('ornament')}</span>
    <LazySelect
      disabled={off}
      value={current?.orn ?? 'none'}
      options={[none, ...ORNAMENTS.map(([id, key]) => ({ value: id as string, label: t(key) }))]}
      onchange={choose(setOrnament)}
      data-command="music.ornament"
      aria-label={t('ornament')}
    />
  </div>
  <div class="music-field">
    <span>{t('tremolo')}</span>
    <LazySelect
      disabled={off}
      value={current?.trem ?? 'none'}
      options={[none, ...TREMOLOS.map(([id, key]) => ({ value: id as string, label: t(key) }))]}
      onchange={choose(setTremolo)}
      data-command="music.tremolo"
      aria-label={t('tremolo')}
    />
  </div>
  <div class="music-field">
    <span>{t('technique')}</span>
    <LazySelect
      disabled={off}
      value={current?.tech ?? 'none'}
      options={[none, { value: 'pizz', label: 'pizz.' }, { value: 'arco', label: 'arco' }]}
      onchange={choose(setTechnique)}
      data-command="music.technique"
      aria-label={t('technique')}
    />
  </div>
  <div class="music-field">
    <span>{t('ottava')}</span>
    <LazySelect
      disabled={off}
      value={current?.ottava ?? 'none'}
      options={[
        none,
        { value: '8va', label: t('ottava8va') },
        { value: '8vb', label: t('ottava8vb') },
      ]}
      onchange={choose(setOttava)}
      data-command="music.ottava"
      aria-label={t('ottava')}
    />
  </div>
  {#if tabbed}
    <!-- the string of one note on the tablature (docs/spec/music/editor.md, Tablature) -->
    <div class="music-field">
      <span>{t('tabString')}</span>
      <LazySelect
        disabled={!onString?.choices.length}
        value={String(onString?.chosen ?? 0)}
        options={[
          { value: '0', label: t('clefAuto') },
          ...(onString?.choices ?? []).map((c) => ({
            value: String(c.string),
            label: t('tabStringFret', c),
          })),
        ]}
        onchange={(event) => onString && run(onString.set(Number(value(event))), 'editRefused')}
        data-command="music.tabString"
        aria-label={t('tabString')}
      />
    </div>
  {/if}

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
