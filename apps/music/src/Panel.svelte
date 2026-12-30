<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ArrowDown, ArrowUp, Copy, Trash2, User, VolumeOff } from 'lucide'
  import { keepFocus, refocusMoved } from '@gladoffice/ui/keep-focus'
  import { tabListKeydown } from '@gladoffice/ui/tab-keys'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import {
    BPM_RANGE,
    DRUM_PRESETS,
    TICKS_PER_WHOLE,
    MIX_RANGES,
    PRESET_GROUPS,
    SECTION_GAIN_RANGE,
    TRACK_CLEFS,
    composersText,
    fittingStyles,
    notesTracks,
    withComposers,
    instrumentSpecs,
    trackVoice,
    type AccompanimentStyleId,
    type DrumPattern,
    type MusicDoc,
    type Track,
  } from '@gladoffice/music-core'
  import type { MusicController } from './controller.svelte'
  import {
    KEYS,
    TIME_SIGNATURES,
    groupLabel,
    keyLabel,
    noteName,
    paramLabel,
    presetLabel,
    roleLabel,
    trackName,
  } from './names'
  import { translate, type MusicKey, type MusicMessage, type MusicStrings } from './strings'
  import { late } from './late-parts.svelte'
  import { writtenKeys, writtenLabel } from './written-keys'
  import type { MarkOp, MarkTarget } from './marks'
  import type { Params } from '@gladoffice/i18n'

  let {
    controller,
    strings,
    apply,
    tab = $bindable('tracks'),
    sheet = $bindable(false),
    markTarget,
    runMarks,
    currentBar = null,
    showTempo = false,
    onShowTempo = () => {},
    say = () => {},
    onLyrics = () => {},
    lang = 'en',
  }: {
    controller: MusicController
    strings: MusicStrings
    /** the interface language (the Marks tab's Lyrics menu) */
    lang?: string
    /** run ops as one undoable step; false when they were refused */
    apply: (ops: unknown[]) => boolean
    tab?: 'tracks' | 'master' | 'song' | 'marks'
    /** narrow screens: the panel is a bottom sheet, open or collapsed to its tabs */
    sheet?: boolean
    /** what the Marks tab edits: the shown track and the selection */
    markTarget: MarkTarget | null
    runMarks: (ops: MarkOp[] | null, refused: MusicKey) => void
    /** the explicitly selected bar, for the Song tab's changes at that bar */
    currentBar?: { section: string; bar: number } | null
    showTempo?: boolean
    onShowTempo?: (show: boolean) => void
    /** a message in the status bar */
    say?: (message: MusicMessage) => void
    /** the Marks tab's Lyrics button: the lyrics field (Lyrics entry) */
    onLyrics?: () => void
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  const lateFailed = (error: unknown) => say({ key: 'editRefused', error })
  const uid = $props.id()
  /** the instruments by group, as the Select lists them */
  const presetOptions = $derived(
    PRESET_GROUPS.flatMap(({ group, presets }) =>
      presets.map((preset) => ({
        value: preset as string,
        label: presetLabel(preset, strings),
        group: groupLabel(group, strings),
      })),
    ),
  )
  const keyOptions = $derived(
    KEYS.map((key) => ({ value: key as string, label: keyLabel(key, strings) })),
  )
  const timeOptions = TIME_SIGNATURES.map((sig) => ({ value: sig as string, label: sig as string }))
  let open = $state<Record<string, boolean>>({})
  const doc = $derived(controller.doc)

  const number = (event: Event) => Number((event.currentTarget as HTMLInputElement).value)
  const fixed = (value: number, step: number) =>
    step >= 1 ? String(Math.round(value)) : value.toFixed(step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3)

  function toggleStep(track: Track, step: number) {
    const pattern = track.pattern as DrumPattern
    const steps = pattern.steps.map((v, i) => (i === step ? (v > 0 ? 0 : 1) : v))
    apply([{ op: 'setTrackPattern', track: track.id, pattern: { ...pattern, steps } }])
  }

  let newSection = $state('')

  /** Tracks: add (a notes track or an accompaniment role), delete, duplicate, reorder. */
  const NEW_KINDS = [
    { id: 'pad', key: 'role_pad' },
    { id: 'arp', key: 'role_arp' },
    { id: 'bass', key: 'role_bass' },
    { id: 'kick', key: 'track_kick' },
    { id: 'snare', key: 'track_snare' },
    { id: 'hat', key: 'track_hat' },
  ] as const
  let newKind = $state('notes')
  let newPreset = $state('')
  /** A new notes track's name: "Melody", then "Melody 2", "Melody 3"… (shown translated). */
  function nextMelodyName(): string {
    const names = new Set(doc.tracks.map((t) => t.name))
    if (!names.has('Melody')) return 'Melody'
    let n = 2
    while (names.has(`Melody ${n}`)) n++
    return `Melody ${n}`
  }
  function addTrack(): void {
    const drum = ['kick', 'snare', 'hat'].includes(newKind)
    const before = new Set(doc.tracks.map((t) => t.id))
    const added = apply([
      {
        op: 'addTrack',
        ...(newKind === 'notes'
          ? { kind: 'notes', name: nextMelodyName() }
          : { kind: 'auto', role: drum ? 'drums' : newKind, ...(drum ? { drum: newKind } : {}) }),
        ...(newPreset ? { preset: newPreset } : {}),
      },
    ])
    // a new notes track is the edited one, its first event selected (the score shows it)
    const track = added ? controller.doc.tracks.find((t) => !before.has(t.id)) : undefined
    if (track?.kind !== 'notes') return
    controller.track = track.id
    const start = controller.addresses(1)[0]
    if (start) controller.select(start)
  }
  function deleteTrack(track: Track): void {
    if (apply([{ op: 'deleteTrack', track: track.id }]))
      say({ key: 'trackDeleted', params: { track: trackName(track, strings) } })
  }
  const moveTrack = (id: string, to: number) => apply([{ op: 'moveTrack', track: id, to }])
  function stepTrack(button: HTMLButtonElement, id: string, index: number, up: boolean): void {
    moveTrack(id, up ? index : index + 2)
    void refocusMoved(button, up)
  }

  /** Rename: the header's name edits in place (double-click, Enter or F2); Escape cancels. */
  let renaming = $state<string | null>(null)
  function rename(track: Track, value: string): void {
    const name = value.trim()
    const shown = trackName(track, strings)
    if (value !== shown && name && name !== shown)
      apply([{ op: 'setTrackName', track: track.id, name }])
  }
  function commitRename(track: Track, input: HTMLInputElement): void {
    if (renaming !== track.id) return
    renaming = null
    rename(track, input.value)
  }
  const focusSelect = (input: HTMLInputElement) => {
    input.focus()
    input.select()
  }
  let dragged = $state<string | null>(null)
  /** Track rows whose Track settings are open (Tracks in the panel › Mixer rows). */
  let expanded = $state<Record<string, boolean>>({})

  /** Accompaniment styles that fit the song's meter (Accompaniment styles). */
  const styles = $derived(fittingStyles(doc))

  /** Mix for: '' is the whole song, else a section's id (Tracks in the panel › Mix for). */
  let mixScope = $state('')
  const scopeSection = $derived(doc.sections.find((s) => s.id === mixScope) ?? null)
  const levelOf = (track: Track) =>
    scopeSection ? (scopeSection.mix?.[track.id]?.gainDb ?? 0) : track.mix.gainDb
  const mutedIn = (track: Track) =>
    scopeSection ? !!scopeSection.mix?.[track.id]?.mute : track.mix.mute
  function setLevel(track: Track, gainDb: number): void {
    apply([
      scopeSection
        ? { op: 'setSectionMix', section: scopeSection.id, track: track.id, gainDb }
        : { op: 'setTrackMix', track: track.id, gainDb },
    ])
  }
  function toggleMute(track: Track): void {
    const mute = !mutedIn(track)
    apply([
      scopeSection
        ? { op: 'setSectionMix', section: scopeSection.id, track: track.id, mute }
        : { op: 'setTrackMix', track: track.id, mute },
    ])
  }

  /** The pickup: the first played section's first bar, shorter than its time signature. */
  const opening = $derived(doc.sections.find((s) => s.id === doc.form[0]) ?? doc.sections[0]!)
  const beatTicks = $derived(TICKS_PER_WHOLE / doc.global.timeSig[1])
  const changeBar = $derived(
    currentBar && doc.sections.find((s) => s.id === currentBar.section)?.bars[currentBar.bar - 1]
      ? {
          ...currentBar,
          data: doc.sections.find((s) => s.id === currentBar.section)!.bars[currentBar.bar - 1]!,
        }
      : null,
  )
  /** End repeat's choices: the times the passage plays */
  const REPEAT_PLAYS = [2, 3, 4]
  /** "1, 2" → [1, 2]; empty → null (no ending); anything else → undefined (refused) */
  function parseEnding(text: string): number[] | null | undefined {
    const parts = text.split(/[,，、\s]+/u).filter(Boolean)
    if (!parts.length) return null
    const passes = parts.map(Number)
    return passes.every((n) => Number.isInteger(n) && n >= 1 && n <= 16) ? passes : undefined
  }
  const setBar = (fields: Record<string, unknown>) =>
    changeBar &&
    (fields.timeSig === undefined ? apply : changeTime)([
      { op: 'setBar', section: changeBar.section, bar: changeBar.bar, ...fields },
    ])
  /** The notes (pitched events) of every notes track. */
  function noteCount(score: MusicDoc): number {
    const ids = notesTracks(score).map((t) => t.id)
    let count = 0
    for (const section of score.sections)
      for (const bar of section.bars)
        for (const id of ids) for (const e of bar.notes[id] ?? []) if (e.pitch !== null) count++
    return count
  }
  /** A time signature change; notes it removed are counted in the status line. */
  function changeTime(ops: unknown[]): boolean {
    const before = noteCount(controller.doc)
    if (!apply(ops)) return false
    const removed = before - noteCount(controller.doc)
    if (removed > 0) say({ key: 'timeSigRemoved', params: { count: removed } })
    return true
  }
</script>

<aside
  class="music-panel"
  class:sheet-open={sheet}
  aria-label={t('panel')}
  {@attach (node) => keepFocus(node)}
>
  <div class="music-tabs">
    <button
      type="button"
      class="music-sheet-toggle"
      data-command="music.panelSheet"
      aria-expanded={sheet}
      aria-label={t('panel')}
      title={t('panel')}
      onclick={() => (sheet = !sheet)}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4" /></svg>
    </button>
    <!-- only tabs in the tab list; the sheet toggle sits beside it -->
    <!-- arrows move between the tabs (docs/spec/accessibility.md, Composite widgets) -->
    <div
      class="music-tablist"
      role="tablist"
      tabindex="-1"
      aria-label={t('panel')}
      onkeydown={(event) =>
        tabListKeydown(
          event,
          [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')],
          getComputedStyle(event.currentTarget).direction === 'rtl',
        )}
    >
      {#each [['tracks', 'tracks'], ['master', 'master'], ['song', 'song'], ['marks', 'marks']] as [id, key] (id)}
        <button
          type="button"
          role="tab"
          class="music-tab"
          data-command={`music.tab.${id}`}
          aria-selected={tab === id}
          tabindex={tab === id ? 0 : -1}
          onclick={() => {
            tab = id as typeof tab
            sheet = true
          }}>{t(key as MusicKey)}</button
        >
      {/each}
    </div>
  </div>

  {#if tab === 'tracks'}
    <div class="music-panel-body" role="tabpanel" aria-label={t('tracks')}>
      <form
        class="music-add-track"
        onsubmit={(event) => {
          event.preventDefault()
          addTrack()
        }}
      >
        <h2>{t('addTrack')}</h2>
        <div class="music-field wide">
          <span id="{uid}-new-kind">{t('newTrackKind')}</span>
          <LazySelect
            bind:value={newKind}
            labelledby="{uid}-new-kind"
            options={[
              { value: 'notes', label: t('kindNotes') },
              ...NEW_KINDS.map((kind) => ({
                value: kind.id,
                label: t(kind.key),
                group: t('trackKindAccompaniment'),
              })),
            ]}
          />
        </div>
        <div class="music-field wide">
          <span id="{uid}-new-preset">{t('instrument')}</span>
          <LazySelect
            bind:value={newPreset}
            labelledby="{uid}-new-preset"
            options={[{ value: '', label: t('defaultInstrument') }, ...presetOptions]}
          />
        </div>
        <button type="submit" class="music-primary" data-command="music.addTrack"
          >{t('addTrack')}</button
        >
      </form>
      {#if doc.tracks.some((track) => track.kind === 'auto')}
        <div class="music-mix-for">
          <span>{t('accompanimentStyle')}</span>
          <!-- pick-to-run: a pick applies the style and the list shows "Choose…" again -->
          <LazySelect
            action
            aria-label={t('accompanimentStyle')}
            value=""
            options={[
              { value: '', label: t('chooseStyle') },
              { value: 'none', label: t('style_none') },
              ...styles.map((style) => ({
                value: style.id as string,
                label: t(`style_${style.id}`),
              })),
            ]}
            onchange={(event) => {
              const id = event.currentTarget.value as AccompanimentStyleId | 'none'
              if (id)
                apply([
                  {
                    op: 'setAccompanimentStyle',
                    style: id,
                    ...(scopeSection ? { section: scopeSection.id } : {}),
                  },
                ])
            }}
          />
        </div>
      {/if}
      <div class="music-mix-for">
        <span>{t('mixFor')}</span>
        <LazySelect
          aria-label={t('mixFor')}
          bind:value={mixScope}
          options={[
            { value: '', label: t('wholeSong') },
            ...doc.sections.map((section) => ({ value: section.id, label: section.name })),
          ]}
        />
      </div>
      {#each doc.tracks as track, index (track.id)}
        {@const specs = instrumentSpecs(track)}
        {@const params = trackVoice(track).params}
        {@const level = levelOf(track)}
        <section class="music-track" data-track={track.id}>
          <!-- svelte-ignore a11y_no_static_element_interactions (the ↑ and ↓ buttons reorder by keyboard) -->
          <header
            class="music-track-head"
            class:drop={dragged !== null && dragged !== track.id}
            ondragover={(event) => {
              if (dragged) event.preventDefault()
            }}
            ondrop={(event) => {
              event.preventDefault()
              if (dragged && dragged !== track.id) moveTrack(dragged, index + 1)
              dragged = null
            }}
          >
            <span
              class="music-track-grip"
              draggable="true"
              role="img"
              aria-label={t('dragTrack')}
              title={t('dragTrack')}
              ondragstart={(event) => {
                dragged = track.id
                event.dataTransfer?.setData('text/plain', track.id)
              }}
              ondragend={() => (dragged = null)}>⠿</span
            >
            {#if renaming === track.id}
              <input
                class="music-track-name-input"
                type="text"
                maxlength="80"
                aria-label={t('trackName')}
                value={trackName(track, strings)}
                {@attach focusSelect}
                onkeydown={(event) => {
                  if (isComposing(event)) return
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    commitRename(track, event.currentTarget)
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    event.stopPropagation()
                    renaming = null
                  }
                }}
                onblur={(event) => commitRename(track, event.currentTarget)}
              />
            {:else}
              <button
                type="button"
                class="music-track-name"
                title={t('renameTrack')}
                ondblclick={() => (renaming = track.id)}
                onkeydown={(event) => {
                  if (event.key === 'Enter' || event.key === 'F2') {
                    event.preventDefault()
                    renaming = track.id
                  }
                }}>{trackName(track, strings)}</button
              >
            {/if}
            <button
              type="button"
              class="music-toggle"
              data-command="music.track.mute"
              aria-pressed={mutedIn(track)}
              aria-label={t('mute')}
              title={t('mute')}
              onclick={() => toggleMute(track)}><Icon icon={VolumeOff} size={16} /></button
            >
            <button
              type="button"
              class="music-toggle"
              data-command="music.track.solo"
              aria-pressed={track.mix.solo}
              aria-label={t('solo')}
              title={t('solo')}
              onclick={() => apply([{ op: 'setTrackMix', track: track.id, solo: !track.mix.solo }])}
              ><Icon icon={User} size={16} /></button
            >
            <button
              type="button"
              class="music-track-more"
              data-command="music.track.settings"
              aria-expanded={!!expanded[track.id]}
              aria-label={t('trackSettings')}
              title={t('trackSettings')}
              onclick={() => (expanded[track.id] = !expanded[track.id])}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
            </button>
          </header>
          <div class="music-track-mix">
            <LazySelect
              aria-label={t('instrument')}
              title={t('instrument')}
              value={track.instrument.preset as string}
              options={presetOptions}
              onchange={(event) =>
                apply([
                  {
                    op: 'setTrackInstrument',
                    track: track.id,
                    preset: event.currentTarget.value,
                  },
                ])}
            />
            <input
              type="range"
              aria-label={t('gain')}
              title={`${t('gain')}: ${t('decibels', { value: fixed(level, 0.1) })}`}
              min={scopeSection ? SECTION_GAIN_RANGE.min : MIX_RANGES.gainDb.min}
              max={scopeSection ? SECTION_GAIN_RANGE.max : MIX_RANGES.gainDb.max}
              step="0.5"
              value={level}
              onchange={(event) => setLevel(track, number(event))}
            />
            <input
              type="range"
              class="music-track-pan"
              aria-label={t('pan')}
              title={`${t('pan')}: ${fixed(track.mix.pan, 0.01)}`}
              min={MIX_RANGES.pan.min}
              max={MIX_RANGES.pan.max}
              step="0.05"
              value={track.mix.pan}
              onchange={(event) =>
                apply([{ op: 'setTrackMix', track: track.id, pan: number(event) }])}
            />
          </div>
          {#if expanded[track.id]}
            <div class="music-track-settings">
              <span class="music-track-kind"
                >{track.kind === 'notes' ? t('kindNotes') : roleLabel(track.role!, strings)}</span
              >
              <div class="music-track-actions">
                <button
                  type="button"
                  class="music-tool"
                  data-command="music.track.moveUp"
                  aria-label={t('moveTrackUp')}
                  title={t('moveTrackUp')}
                  disabled={index === 0}
                  onclick={(event) => stepTrack(event.currentTarget, track.id, index, true)}
                  ><Icon icon={ArrowUp} size={16} class="music-icon" /></button
                >
                <button
                  type="button"
                  class="music-tool"
                  data-command="music.track.moveDown"
                  aria-label={t('moveTrackDown')}
                  title={t('moveTrackDown')}
                  disabled={index === doc.tracks.length - 1}
                  onclick={(event) => stepTrack(event.currentTarget, track.id, index, false)}
                  ><Icon icon={ArrowDown} size={16} class="music-icon" /></button
                >
                <button
                  type="button"
                  class="music-tool"
                  data-command="music.track.duplicate"
                  aria-label={t('duplicateTrack')}
                  title={t('duplicateTrack')}
                  onclick={() => apply([{ op: 'duplicateTrack', track: track.id }])}
                  ><Icon icon={Copy} size={16} class="music-icon" /></button
                >
                <button
                  type="button"
                  class="music-tool"
                  data-command="music.track.delete"
                  aria-label={t('deleteTrack')}
                  title={t('deleteTrack')}
                  disabled={doc.tracks.length < 2}
                  onclick={() => deleteTrack(track)}
                  ><Icon icon={Trash2} size={16} class="music-icon" /></button
                >
              </div>
              <label class="music-field">
                <span>{t('trackName')}</span>
                <input
                  class="music-track-name-field"
                  type="text"
                  maxlength="80"
                  value={trackName(track, strings)}
                  onchange={(event) => {
                    rename(track, event.currentTarget.value)
                    event.currentTarget.value = trackName(
                      doc.tracks.find((other) => other.id === track.id) ?? track,
                      strings,
                    )
                  }}
                  onkeydown={(event) => {
                    if (isComposing(event)) return
                    if (event.key === 'Enter') event.currentTarget.blur()
                    else if (event.key === 'Escape') {
                      event.currentTarget.value = trackName(track, strings)
                      event.currentTarget.blur()
                    }
                  }}
                />
              </label>
              {#if track.kind === 'notes' && !DRUM_PRESETS.includes(track.instrument.preset)}
                <!-- the staff's clef, or Automatic (docs/spec/music/editor.md, Tracks in the panel › Clef) -->
                <div class="music-field">
                  <span id="{uid}-{track.id}-clef">{t('clef')}</span>
                  <LazySelect
                    labelledby="{uid}-{track.id}-clef"
                    value={(track.clef ?? '') as string}
                    options={[
                      { value: '', label: t('clefAuto') },
                      ...TRACK_CLEFS.map((clef) => ({
                        value: clef as string,
                        label: t(`clef_${clef}`),
                      })),
                    ]}
                    onchange={(event) =>
                      apply([
                        {
                          op: 'setTrackClef',
                          track: track.id,
                          clef: event.currentTarget.value || null,
                        },
                      ])}
                  />
                </div>
                <div class="music-field">
                  <span id="{uid}-{track.id}-written">{t('writtenFor')}</span>
                  <LazySelect
                    labelledby="{uid}-{track.id}-written"
                    value={String(track.transpose ?? 0)}
                    options={writtenKeys(track.transpose).map((n) => ({
                      value: String(n),
                      label: n ? writtenLabel(n) : t('asItSounds'),
                    }))}
                    onchange={(event) =>
                      apply([
                        {
                          op: 'setTrackTranspose',
                          track: track.id,
                          semitones: Number(event.currentTarget.value) || null,
                        },
                      ])}
                  />
                </div>
              {/if}
              <label class="music-field">
                <span>{t('reverbSend')}</span>
                <input
                  type="range"
                  min={MIX_RANGES.reverbSend.min}
                  max={MIX_RANGES.reverbSend.max}
                  step="0.05"
                  value={track.mix.reverbSend}
                  onchange={(event) =>
                    apply([{ op: 'setTrackMix', track: track.id, reverbSend: number(event) }])}
                />
                <output>{fixed(track.mix.reverbSend, 0.01)}</output>
              </label>
              {#if track.pattern?.role === 'drums'}
                <div class="music-steps" role="group" aria-label={t('steps')}>
                  {#each track.pattern.steps as velocity, step (step)}
                    <button
                      type="button"
                      class="music-step"
                      class:beat={step % 4 === 0}
                      aria-pressed={velocity > 0}
                      title={t('stepN', { n: step + 1 })}
                      onclick={() => toggleStep(track, step)}
                    ></button>
                  {/each}
                </div>
              {:else if track.pattern?.role === 'arp'}
                {@const pattern = track.pattern}
                <div class="music-field">
                  <span id="{uid}-{track.id}-arp">{t('arpRate')}</span>
                  <LazySelect
                    labelledby="{uid}-{track.id}-arp"
                    value={String(pattern.rate)}
                    options={[
                      { value: '4', label: t('durQuarter') },
                      { value: '8', label: t('durEighth') },
                      { value: '16', label: t('dur16th') },
                    ]}
                    onchange={(event) =>
                      apply([
                        {
                          op: 'setTrackPattern',
                          track: track.id,
                          pattern: { ...pattern, rate: Number(event.currentTarget.value) },
                        },
                      ])}
                  />
                </div>
              {/if}
              {#if track.pattern && track.pattern.role !== 'drums'}
                {@const pattern = track.pattern}
                <label class="music-field with-note">
                  <span title={t('register')}>{t('register')}</span>
                  <input
                    type="number"
                    min="12"
                    max="100"
                    value={pattern.low}
                    onchange={(event) =>
                      apply([
                        {
                          op: 'setTrackPattern',
                          track: track.id,
                          pattern: { ...pattern, low: number(event) },
                        },
                      ])}
                  />
                  <output>{noteName(pattern.low)}</output>
                </label>
              {/if}
              <button
                type="button"
                class="music-disclosure"
                aria-expanded={!!open[track.id]}
                onclick={() => (open[track.id] = !open[track.id])}>{t('soundParameters')}</button
              >
              {#if open[track.id]}
                {#each Object.entries(specs) as [name, spec] (name)}
                  <label class="music-field">
                    <span>{paramLabel(name, strings)}</span>
                    <input
                      type="range"
                      min={spec.min}
                      max={spec.max}
                      step={spec.step ?? 'any'}
                      value={params[name]}
                      onchange={(event) =>
                        apply([
                          {
                            op: 'setTrackInstrument',
                            track: track.id,
                            params: { [name]: number(event) },
                          },
                        ])}
                    />
                    <output
                      >{fixed(params[name]!, spec.step)}{spec.unit
                        ? ` ${t(`unit_${spec.unit}` as MusicKey)}`
                        : ''}</output
                    >
                  </label>
                {/each}
              {/if}
            </div>
          {/if}
        </section>
      {/each}
    </div>
  {:else if tab === 'master'}
    {#if late.MasterPanel.need(lateFailed)}
      <late.MasterPanel.component {doc} {strings} {apply} />
    {/if}
  {:else if tab === 'marks'}
    {#if late.MarksPanel.need(lateFailed)}
      <late.MarksPanel.component
        {strings}
        target={markTarget}
        run={runMarks}
        {onLyrics}
        {doc}
        {lang}
        {apply}
      />
    {/if}
  {:else}
    <div class="music-panel-body" role="tabpanel" aria-label={t('song')}>
      <label class="music-field wide">
        <span>{t('title')}</span>
        <input
          type="text"
          value={doc.meta.title}
          onchange={(event) =>
            apply([{ op: 'setMeta', title: (event.currentTarget as HTMLInputElement).value }])}
        />
      </label>
      <label class="music-field wide">
        <span>{t('composer')}</span>
        <!-- the composer authors, split at ";"; the other authors stay (editor.md, Panel) -->
        <input
          type="text"
          value={composersText(doc.meta)}
          onchange={(event) =>
            apply([
              {
                op: 'setMeta',
                authors: withComposers(doc.meta, (event.currentTarget as HTMLInputElement).value),
              },
            ])}
        />
      </label>
      <label class="music-check">
        <input
          type="checkbox"
          checked={showTempo}
          onchange={(event) => onShowTempo((event.currentTarget as HTMLInputElement).checked)}
        />
        <span>{t('showTempo')}</span>
      </label>
      <div class="music-field">
        <span id="{uid}-key">{t('key')}</span>
        <LazySelect
          labelledby="{uid}-key"
          value={doc.global.key as string}
          options={keyOptions}
          onchange={(event) => apply([{ op: 'setGlobal', key: event.currentTarget.value }])}
        />
      </div>
      <div class="music-field">
        <span id="{uid}-time">{t('timeSignature')}</span>
        <LazySelect
          labelledby="{uid}-time"
          value={doc.global.timeSig.join('/')}
          options={timeOptions}
          onchange={(event) =>
            changeTime([
              { op: 'setGlobal', timeSig: event.currentTarget.value.split('/').map(Number) },
            ])}
        />
      </div>
      <div class="music-field">
        <span id="{uid}-pickup">{t('pickup')}</span>
        <LazySelect
          labelledby="{uid}-pickup"
          value={String(opening.bars[0]?.partial ?? '')}
          options={[
            { value: '', label: t('pickupNone') },
            ...Array.from({ length: doc.global.timeSig[0] - 1 }, (_, i) => i + 1).map((n) => ({
              value: String(n * beatTicks),
              label: `${n}/${doc.global.timeSig[1]}`,
            })),
          ]}
          onchange={(event) => {
            const value = event.currentTarget.value
            apply([
              { op: 'setBar', section: opening.id, bar: 1, partial: value ? Number(value) : null },
            ])
          }}
        />
      </div>
      {#if changeBar}
        {@const bar = changeBar.data}
        <h2>{t('barChanges', { bar: changeBar.bar })}</h2>
        <div class="music-field">
          <span id="{uid}-bar-key">{t('key')}</span>
          <LazySelect
            labelledby="{uid}-bar-key"
            value={(bar.key ?? '') as string}
            options={[{ value: '', label: t('noChange') }, ...keyOptions]}
            onchange={(event) => setBar({ key: event.currentTarget.value || null })}
          />
        </div>
        <div class="music-field">
          <span id="{uid}-bar-time">{t('timeSignature')}</span>
          <LazySelect
            labelledby="{uid}-bar-time"
            value={bar.timeSig?.join('/') ?? ''}
            options={[{ value: '', label: t('noChange') }, ...timeOptions]}
            onchange={(event) => {
              const value = event.currentTarget.value
              setBar({ timeSig: value ? value.split('/').map(Number) : null })
            }}
          />
        </div>
        <label class="music-field">
          <span>{t('tempoChange')}</span>
          <input
            type="number"
            min={BPM_RANGE.min}
            max={BPM_RANGE.max}
            placeholder={t('noChange')}
            value={bar.tempo ?? ''}
            onchange={(event) => {
              const value = (event.currentTarget as HTMLInputElement).value
              setBar({ tempo: value ? Number(value) : null })
            }}
          />
        </label>
        <!-- repeat signs and the volta (Song settings, Changes at bar N) -->
        <label class="music-check">
          <input
            type="checkbox"
            checked={!!bar.repeatStart}
            onchange={(event) =>
              setBar({ repeatStart: (event.currentTarget as HTMLInputElement).checked })}
          />
          <span>{t('startRepeat')}</span>
        </label>
        <div class="music-field">
          <span id="{uid}-end-repeat">{t('endRepeat')}</span>
          <LazySelect
            labelledby="{uid}-end-repeat"
            value={String(bar.repeatEnd ?? '')}
            options={[
              { value: '', label: t('repeatNone') },
              ...REPEAT_PLAYS.map((n) => ({ value: String(n), label: t('repeatPlays', { n }) })),
            ]}
            onchange={(event) => {
              const value = event.currentTarget.value
              setBar({ repeatEnd: value ? Number(value) : null })
            }}
          />
        </div>
        <label class="music-field">
          <span>{t('ending')}</span>
          <input
            type="text"
            inputmode="numeric"
            placeholder="1, 2"
            value={bar.ending?.join(', ') ?? ''}
            onchange={(event) => {
              const field = event.currentTarget as HTMLInputElement
              const passes = parseEnding(field.value)
              if (passes === undefined) {
                field.value = bar.ending?.join(', ') ?? ''
                say({ key: 'endingInvalid' })
              } else if (!setBar({ ending: passes })) field.value = bar.ending?.join(', ') ?? ''
            }}
          />
        </label>
      {/if}
      <h2>{t('sections')}</h2>
      {#each doc.sections as section (section.id)}
        <div class="music-section-row">
          <input
            type="text"
            aria-label={t('sectionName')}
            value={section.name}
            onchange={(event) =>
              apply([
                {
                  op: 'renameSection',
                  section: section.id,
                  name: (event.currentTarget as HTMLInputElement).value,
                },
              ])}
          />
          <span class="music-muted">{t('barCount', { count: section.bars.length })}</span>
          <button
            type="button"
            class="music-tool"
            title={t('duplicateSection')}
            onclick={() => apply([{ op: 'duplicateSection', section: section.id }])}>⧉</button
          >
          <button
            type="button"
            class="music-tool"
            title={t('deleteSection')}
            disabled={doc.sections.length < 2}
            onclick={() => apply([{ op: 'deleteSection', section: section.id }])}>×</button
          >
        </div>
      {/each}
      <form
        class="music-section-row"
        onsubmit={(event) => {
          event.preventDefault()
          if (newSection.trim() && apply([{ op: 'addSection', name: newSection.trim() }]))
            newSection = ''
        }}
      >
        <input
          type="text"
          aria-label={t('sectionName')}
          placeholder={t('newSection')}
          bind:value={newSection}
        />
        <button
          type="submit"
          class="music-tool"
          data-command="music.newSection"
          aria-label={t('newSection')}>{t('addSection')}</button
        >
      </form>
      <h2>{t('form')}</h2>
      <div class="music-form" role="list">
        {#each doc.form as id, i (i)}
          <span class="music-chip" role="listitem">
            {doc.sections.find((s) => s.id === id)?.name ?? id}
            <button
              type="button"
              title={t('removeFromForm')}
              disabled={doc.form.length < 2}
              onclick={() => apply([{ op: 'setForm', form: doc.form.filter((_, j) => j !== i) }])}
              >×</button
            >
          </span>
        {/each}
        <!-- pick-to-run: a pick adds the section and the list shows "Add" again -->
        <LazySelect
          action
          aria-label={t('addToForm')}
          value=""
          options={[
            { value: '', label: t('addToForm') },
            ...doc.sections.map((section) => ({ value: section.id, label: section.name })),
          ]}
          onchange={(event) => {
            const value = event.currentTarget.value
            if (value) apply([{ op: 'setForm', form: [...doc.form, value] }])
          }}
        />
      </div>
    </div>
  {/if}
</aside>
