<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import { normalizeLang, platformShortcuts, type Params } from '@gladoffice/i18n'
  import { untrack } from 'svelte'
  import {
    TICKS_PER_WHOLE,
    barEvents,
    durationTicks,
    notesTracks,
    parseKey,
    pitchName,
    sectionContexts,
    timeVoice,
    voiceEvents,
    type Duration,
  } from '@gladoffice/music-core'
  import type { OpFailure } from '@gladoffice/platform/op-catalog'
  import { MP3_EXPORT_ENABLED } from './audio-encode'
  import ChordEditor from './ChordEditor.svelte'
  import Panel from './Panel.svelte'
  import ScoreView from './ScoreView.svelte'
  import { melodyIsEmpty } from './starter'
  import { formatIssue, trackName } from './names'
  import { fitOverlay } from './overlay'
  import {
    barsAt,
    barsOf,
    displayBars,
    loopRange,
    selectBar,
    type BarRange,
    type BarSelection,
  } from './loop'
  import type { Address, MusicController } from './controller.svelte'
  import { setHairpin, toggleSlur, type MarkOp, type MarkTarget } from './marks'
  import type { Player } from './player.svelte'
  import { translate, type MusicKey, type MusicMessage, type MusicStrings } from './strings'

  let {
    controller,
    player,
    strings,
    lang,
    onOpen,
    onSave,
    onSaveAs,
    onExport,
    onImport,
    audioFormats,
    exportAccompaniment = true,
    onExportAccompaniment,
    onOpenExample,
    view,
    onView,
    onMusicLibrary,
    aiAvailable = false,
    onAi,
  }: {
    controller: MusicController
    player: Player
    strings: MusicStrings
    lang: string
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
    onExport: (format: string, bits?: 16 | 24) => Promise<void>
    onImport: () => Promise<void>
    audioFormats: ('mp3' | 'ogg' | 'flac')[]
    /** score PDF and images include the accompaniment tracks */
    exportAccompaniment?: boolean
    onExportAccompaniment?: () => void
    onOpenExample: () => Promise<void>
    /** the score view: the melody score (editable) or the full score (read-only) */
    view: 'melody' | 'full'
    onView: (view: 'melody' | 'full') => void
    onMusicLibrary?: () => void
    aiAvailable?: boolean
    onAi?: () => void
  } = $props()
  let hint = $state<{ key: 'fullReadOnly' | 'fullAutoHint'; track?: string } | null>(null)

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  const shortcut = (keys: string) => platformShortcuts(keys, normalizeLang(lang))
  let message = $state<MusicMessage | null>(null)
  const statusMessage = $derived(player.error ?? message)
  let chord = $state<{
    section: string
    bar: number
    beat: number
    at: { x: number; y: number }
  } | null>(null)
  let menu = $state<{ section: string; bar: number; at: { x: number; y: number } } | null>(null)
  let looping = $state(false)

  /** What a refused edit says, in the user's language. */
  function explain(failure: OpFailure): MusicMessage {
    const error = failure.error
    const symbol = /unknown chord symbol "([^"]*)"/.exec(error)?.[1]
    if (symbol !== undefined) return { key: 'unknownChord', params: { symbol } }
    if (/crosses the bar line/.test(error)) return { key: 'crossesBarLine' }
    if (/at least one bar/.test(error)) return { key: 'lastBar' }
    if (/at least one section/.test(error)) return { key: 'lastSection' }
    if (/form would be empty/.test(error)) return { key: 'formEmpty' }
    if (/MIDI 0-127/.test(error)) return { key: 'pitchOutOfRange' }
    if (/dot is allowed/.test(error)) return { key: 'noDotted64th' }
    return { key: 'editRefused' }
  }

  function apply(ops: unknown[]): boolean {
    const result = controller.apply(ops)
    if ('failure' in result) {
      message = explain(result.failure)
      return false
    }
    message = null
    return true
  }

  const selected = $derived.by(() => {
    void controller.revision
    return controller.selected()
  })
  const first = $derived(selected[0])

  function describe(address: Address): string {
    const event = controller.event(address)
    const section = controller.doc.sections.find((s) => s.id === address.section)
    if (!event || !section) return ''
    const key =
      parseKey(sectionContexts(controller.doc, section)[address.bar - 1]!.key) ??
      parseKey('C major')!
    return t('selectionInfo', {
      section: section.name,
      bar: address.bar,
      note: address.note,
      pitch: event.pitch === null ? t('rest') : pitchName(event.pitch, key),
      duration: t(durationKey(event.dur)),
    })
  }
  function durationKey(d: Duration): MusicKey {
    const plain = (
      {
        1: 'durWhole',
        2: 'durHalf',
        4: 'durQuarter',
        8: 'durEighth',
        16: 'dur16th',
        32: 'dur32nd',
        64: 'dur64th',
      } as const
    )[d.base]
    return d.dots === 2
      ? (`${plain}DoubleDotted` as MusicKey)
      : d.dots
        ? (`${plain}Dotted` as MusicKey)
        : plain
  }

  const track = () => controller.track
  /** set_note on every selected event (or only the first) */
  function eachSelected(build: (a: Address) => Record<string, unknown>, onlyFirst = false): void {
    const list = onlyFirst ? selected.slice(0, 1) : selected
    if (!list.length) return
    apply(list.map((a) => ({ ...a, track: track(), ...build(a) })))
  }

  function transpose(event: KeyboardEvent, up: boolean): void {
    if (!selected.length) return
    const sign = up ? 1 : -1
    const by =
      event.ctrlKey || event.metaKey
        ? { semitones: 12 * sign }
        : event.shiftKey
          ? { semitones: sign }
          : { steps: sign }
    // one transpose op per section of the selection
    const ops: Record<string, unknown>[] = []
    for (const section of new Set(selected.map((a) => a.section))) {
      const inSection = selected.filter((a) => a.section === section)
      const a = inSection[0]!
      const z = inSection.at(-1)!
      ops.push({
        op: 'transpose',
        section,
        bar: a.bar,
        note: a.note,
        toBar: z.bar,
        toNote: z.note,
        track: track(),
        voice: a.voice ?? 1,
        ...by,
      })
    }
    apply(ops)
  }

  function setDuration(base: Duration['base']): void {
    eachSelected(() => ({ op: 'set_note', dur: { base } }), true)
  }
  function toggleDot(): void {
    const a = first
    const event = a && controller.event(a)
    if (!a || !event) return
    if (event.dur.base === 64) {
      message = { key: 'noDotted64th' }
      return
    }
    eachSelected(
      () => ({
        op: 'set_note',
        dur: event.dur.dots ? { base: event.dur.base } : { base: event.dur.base, dots: 1 },
      }),
      true,
    )
  }
  function rest(): void {
    eachSelected(() => ({ op: 'delete_note' }))
  }

  /** N: a copy of the selected note after it, selected. */
  function stepInput(): void {
    const a = first
    const event = a && controller.event(a)
    if (!a || !event) return
    const section = controller.doc.sections.find((s) => s.id === a.section)!
    const count = controller
      .addresses()
      .filter((x) => x.section === a.section && x.bar === a.bar).length
    const pitch = event.pitch ?? 72
    if (a.note < count) {
      if (
        apply([
          {
            op: 'insert_note',
            section: a.section,
            bar: a.bar,
            note: a.note + 1,
            voice: a.voice ?? 1,
            track: track(),
            pitch,
            dur: event.dur,
          },
        ])
      )
        controller.select({ ...a, note: a.note + 1 })
      return
    }
    const ops: unknown[] = []
    const newBar = a.bar === section.bars.length
    if (newBar) ops.push({ op: 'add_bar', section: a.section })
    ops.push({
      op: newBar ? 'set_note' : 'insert_note',
      section: a.section,
      bar: a.bar + 1,
      voice: a.voice ?? 1,
      note: 1,
      track: track(),
      pitch,
      dur: event.dur,
    })
    if (apply(ops)) controller.select({ ...a, bar: a.bar + 1, note: 1 })
  }

  const DURATION_KEYS: Record<string, Duration['base']> = {
    '1': 64,
    '2': 32,
    '3': 16,
    '4': 8,
    '5': 4,
    '6': 2,
    '7': 1,
  }

  let panelTab = $state<'tracks' | 'master' | 'song' | 'marks'>('tracks')
  /** What the Marks tools edit: the selected notes, else the first event of the selected bar. */
  const markTarget = $derived.by<MarkTarget | null>(() => {
    void controller.revision
    if (view !== 'melody') return null
    const list = selected.length ? selected : currentBar ? [{ ...currentBar, note: 1 }] : []
    return list.length ? { doc: controller.doc, track: controller.track, selected: list } : null
  })
  /** Marks ops as one undoable step; null explains why nothing was changed. */
  function runMarks(ops: MarkOp[] | null, refused: MusicKey): void {
    if (!ops) message = { key: refused }
    else if (ops.length) apply(ops)
  }

  function keydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement
    if (
      target.closest(
        'button, input, select, textarea, summary, [contenteditable], [role="button"], [role="menu"], .music-panel, .music-popover',
      )
    )
      return
    if (!target.closest('.music-score') && !target.matches('.gladoffice-music, .music-body')) return
    const mod = event.ctrlKey || event.metaKey
    const key = event.key
    let handled = true
    if (mod && key.toLowerCase() === 'z') {
      if (event.shiftKey) controller.redo()
      else controller.undo()
    } else if (mod && key.toLowerCase() === 'y') controller.redo()
    else if (view === 'melody' && (key === 'ArrowUp' || key === 'ArrowDown')) {
      if (event.altKey && !mod) switchTrack(key === 'ArrowUp' ? -1 : 1)
      else transpose(event, key === 'ArrowUp')
    } else if (mod) handled = false
    else if (view === 'full' && key !== ' ' && key !== 'Escape') handled = false
    else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      if (!first && currentBar) controller.select({ ...currentBar, note: 1 })
      else controller.step(key === 'ArrowLeft' ? -1 : 1)
      barSelection = null
    } else if (key in DURATION_KEYS) setDuration(DURATION_KEYS[key]!)
    else if (key === '.') toggleDot()
    else if (key === '0' || key === 'Delete' || key === 'Backspace') rest()
    else if (key === 'n' || key === 'N') stepInput()
    else if (key === 'c' || key === 'C') openSelectedChord()
    else if ((key === 's' || key === 'S') && markTarget)
      runMarks(toggleSlur(markTarget), 'slurNeedsTwo')
    else if ((key === '<' || key === '>') && markTarget)
      runMarks(setHairpin(markTarget, key === '<' ? 'cresc' : 'dim'), 'editRefused')
    else if (key === ' ') togglePlay()
    else if (key === 'Escape') {
      controller.select(null)
      barSelection = null
      pickedBar = null
      menu = null
    } else handled = false
    if (handled) event.preventDefault()
  }

  /** bars clicked on the score (or its bar-number strip), in the shown view */
  let barSelection = $state<BarSelection | null>(null)
  let pickedBar = $state<{ section: string; bar: number } | null>(null)
  /** the bars the loop covers in the shown view, while it is on */
  let loopBars = $state<BarRange | null>(null)

  /** The selected bars: bars clicked, else (melody score) the bars of the selected notes. */
  function selectedBars(): BarRange | null {
    const bars = barsOf(barSelection)
    if (bars) return bars
    if (!selected.length || view !== 'melody') return null
    const list = displayBars(controller.doc, 'melody')
    const index = (a: Address) => list.findIndex((b) => b.section === a.section && b.bar === a.bar)
    return { from: index(selected[0]!), to: index(selected.at(-1)!) }
  }

  /** Loop the selected bars, or the whole song; `keepPosition` after an edit. */
  function applyLoop(keepPosition = false): void {
    const bars = selectedBars()
    const count = displayBars(controller.doc, view).length
    loopBars = bars ?? { from: 0, to: count - 1 }
    player.setLoop(loopRange(controller.doc, view, bars), keepPosition)
  }

  function togglePlay(): void {
    if (player.playing) player.stop()
    else
      void player.play().catch((error) => {
        if (!player.error)
          message = {
            key: 'renderFailed',
            params: { reason: error instanceof Error ? error.message : String(error) },
          }
      })
  }
  /** Move playback (docs/spec/music.md, Seeking): playing on there, or where Play starts. */
  function seek(seconds: number): void {
    player.seek(seconds)
    now = player.position()
  }
  const SCRUB_KEYS: Record<string, number> = {
    ArrowLeft: -1,
    ArrowDown: -1,
    ArrowRight: 1,
    ArrowUp: 1,
    PageDown: -10,
    PageUp: 10,
  }
  function scrubKey(event: KeyboardEvent): void {
    const step = SCRUB_KEYS[event.key]
    const to =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? player.duration
          : step === undefined
            ? null
            : player.position() + step
    if (to === null) return
    event.preventDefault()
    seek(to)
  }
  function toggleLoop(): void {
    if (looping) {
      looping = false
      loopBars = null
      player.setLoop(null)
      return
    }
    looping = true
    applyLoop()
  }

  /** A click on a bar (Shift extends); the loop follows the selection while it is on. */
  function selectBars(index: number, extend: boolean): void {
    controller.select(null)
    barSelection = selectBar(barSelection, index, extend)
    pickedBar = displayBars(controller.doc, view)[index] ?? null
    if (looping) applyLoop()
  }

  // an edit can move the bars in time (tempo, bars added): the loop follows, playing on
  $effect(() => {
    void controller.revision
    untrack(() => {
      if (looping) applyLoop(true)
    })
  })

  /** The explicitly selected bar, shared by the score and the toolbar. */
  const currentBar = $derived.by(() => {
    const address = first ?? pickedBar
    return address &&
      controller.doc.sections.find((s) => s.id === address.section)?.bars[address.bar - 1]
      ? { section: address.section, bar: address.bar }
      : null
  })

  function editBar(op: 'add_bar' | 'duplicate_bar' | 'delete_bar'): void {
    if (!currentBar) return
    const { section, bar } = currentBar
    if (apply([op === 'add_bar' ? { op, section, at: bar + 1 } : { op, section, bar }])) {
      controller.select(null)
      barSelection = null
      pickedBar = null
    }
  }

  function switchTrack(by: -1 | 1): void {
    const tracks = notesTracks(controller.doc)
    const next = tracks[tracks.findIndex((t) => t.id === controller.track) + by]
    if (!next) return
    const address =
      controller.selection?.focus ??
      (currentBar && { ...currentBar, note: 1 }) ??
      controller.addresses()[0]
    if (!address) return
    const bar = controller.doc.sections.find((s) => s.id === address.section)!.bars[
      address.bar - 1
    ]!
    const tick = barEvents(controller.doc, bar, controller.track)
      .slice(0, address.note - 1)
      .reduce((sum, e) => sum + durationTicks(e.dur), 0)
    controller.track = next.id
    let start = 0
    const events = barEvents(controller.doc, bar, next.id)
    const note = events.findIndex((e) => (start += durationTicks(e.dur)) > tick) + 1
    controller.select({ ...address, note })
    barSelection = null
  }

  function openSelectedChord(): void {
    if (view !== 'melody' || !currentBar) return
    const section = controller.doc.sections.find((s) => s.id === currentBar.section)!
    const bar = section.bars[currentBar.bar - 1]!
    const context = sectionContexts(controller.doc, section)[currentBar.bar - 1]!
    const tick = first
      ? (timeVoice(
          voiceEvents(
            barEvents(controller.doc, bar, controller.track, context.ticks),
            first.voice ?? 1,
          ),
        )[first.note - 1]?.start ?? 0)
      : 0
    const anchor = (editor.querySelector('.music-selected') ??
      editor.querySelector('.music-bar-number.selected') ??
      editor.querySelector('.music-score'))!.getBoundingClientRect()
    chord = {
      ...currentBar,
      beat: 1 + Math.floor(tick / (TICKS_PER_WHOLE / context.timeSig[1])),
      at: { x: anchor.left, y: anchor.bottom },
    }
  }

  let editor: HTMLDivElement
  function closeChord(): void {
    chord = null
    editor.querySelector<HTMLElement>('.music-score')!.focus()
  }

  const clock = (seconds: number) =>
    `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
  let now = $state(0)
  $effect(() => {
    void player.at
    if (!player.playing || player.waiting) {
      now = player.position()
      return
    }
    const timer = setInterval(() => (now = player.position()), 250)
    return () => clearInterval(timer)
  })

  const issueText = $derived(
    controller.issues.map((i) => formatIssue(i, controller.doc, strings)).join('\n'),
  )
  const hintText = $derived.by(() => {
    const current = hint
    if (!current) return ''
    const track = controller.doc.tracks.find((track) => track.id === current.track)
    return t(current.key, { track: track ? trackName(track, strings) : t('role_drums') })
  })
  const chordSymbol = (section: string, bar: number, beat: number) =>
    controller.doc.sections
      .find((s) => s.id === section)
      ?.bars[bar - 1]?.chords?.find((c) => c.beat === beat)?.symbol ?? ''

  // a press outside the context menu closes it
  $effect(() => {
    if (!menu) return
    const close = (event: Event) => {
      if (!(event.target as Element).closest('.music-menu')) menu = null
    }
    window.addEventListener('pointerdown', close, true)
    return () => window.removeEventListener('pointerdown', close, true)
  })

  const durations: { base: Duration['base']; key: MusicKey; digit: string }[] = [
    { base: 64, key: 'dur64th', digit: '1' },
    { base: 32, key: 'dur32nd', digit: '2' },
    { base: 16, key: 'dur16th', digit: '3' },
    { base: 8, key: 'durEighth', digit: '4' },
    { base: 4, key: 'durQuarter', digit: '5' },
    { base: 2, key: 'durHalf', digit: '6' },
    { base: 1, key: 'durWhole', digit: '7' },
  ]
  const selectedDuration = $derived.by(() => {
    void controller.revision
    return first ? controller.event(first)?.dur : undefined
  })
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="gladoffice-music" bind:this={editor} onkeydown={keydown}>
  <div class="music-toolbar">
    <div
      title={[
        MP3_EXPORT_ENABLED && !audioFormats.includes('mp3') ? t('mp3Unavailable') : '',
        !audioFormats.includes('ogg') ? t('opusUnavailable') : '',
        !audioFormats.includes('flac') ? t('flacUnavailable') : '',
      ]
        .filter(Boolean)
        .join(' ') || undefined}
    >
      <FileMenu
        {lang}
        {onOpen}
        {onSave}
        {onSaveAs}
        extraItems={[
          { label: t('importScore'), separatorBefore: true, onSelect: () => void onImport() },
          { label: t('exportGroup'), separatorBefore: true, disabled: true, onSelect: () => {} },
          { label: t('exportMusicXml'), onSelect: () => void onExport('musicxml') },
          { label: t('exportMidi'), onSelect: () => void onExport('mid') },
          { label: t('exportAbc'), onSelect: () => void onExport('abc') },
          { label: t('exportWav16Item'), onSelect: () => void onExport('wav', 16) },
          { label: t('exportWav24Item'), onSelect: () => void onExport('wav', 24) },
          ...(MP3_EXPORT_ENABLED
            ? [
                {
                  label: t('exportMp3'),
                  disabled: !audioFormats.includes('mp3'),
                  onSelect: () => void onExport('mp3'),
                },
              ]
            : []),
          {
            label: t('exportOgg'),
            disabled: !audioFormats.includes('ogg'),
            onSelect: () => void onExport('ogg'),
          },
          {
            label: t('exportFlac'),
            disabled: !audioFormats.includes('flac'),
            onSelect: () => void onExport('flac'),
          },
          { label: t('exportPdf'), onSelect: () => void onExport('pdf') },
          { label: t('exportSvg'), onSelect: () => void onExport('svg') },
          { label: t('exportPng'), onSelect: () => void onExport('png') },
          ...(onExportAccompaniment
            ? [
                {
                  label: t('exportAccompaniment'),
                  checked: exportAccompaniment,
                  onSelect: onExportAccompaniment,
                },
              ]
            : []),
          { label: t('openExample'), separatorBefore: true, onSelect: () => void onOpenExample() },
          ...(onMusicLibrary ? [{ label: t('musicLibrary'), onSelect: onMusicLibrary }] : []),
        ]}
      />
    </div>
    <div class="music-group music-views" role="group" aria-label={t('scoreView')}>
      {#each [['melody', 'viewMelody'], ['full', 'viewFull']] as const as [id, key] (id)}
        <button
          type="button"
          class="music-tool"
          aria-pressed={view === id}
          onclick={() => {
            if (view === id) return
            controller.select(null)
            chord = null
            menu = null
            message = null
            hint = null
            barSelection = null
            pickedBar = null
            onView(id)
            // the loop keeps its time; its band moves to the new view's bars
            if (looping && player.loop) loopBars = barsAt(controller.doc, id, player.loop)
          }}><span>{t(key)}</span></button
        >
      {/each}
    </div>
    <div class="music-group" role="group" aria-label={t('transport')}>
      <button
        type="button"
        class="music-tool music-play"
        class:busy={player.waiting}
        aria-pressed={player.playing}
        aria-busy={player.waiting}
        title={`${player.waiting ? t('preparingSound') : player.playing ? t('stop') : t('play')} (${t('spaceKey')})`}
        onclick={togglePlay}
      >
        {#if player.waiting}
          <svg class="music-spinner" viewBox="0 0 16 16" aria-hidden="true"
            ><path d="M8 2.5a5.5 5.5 0 1 1-5.5 5.5" /></svg
          >
        {:else if player.playing}
          <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="8" height="8" /></svg
          >
        {:else}
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9l7-4.5z" /></svg>
        {/if}
        <span>{player.waiting ? t('preparingSound') : player.playing ? t('stop') : t('play')}</span>
      </button>
      <button
        type="button"
        class="music-tool"
        aria-pressed={looping}
        title={t('loopTooltip')}
        onclick={toggleLoop}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path
            d="M3 9V7a3 3 0 0 1 3-3h7m0 0-2-2m2 2-2 2M13 7v2a3 3 0 0 1-3 3H3m0 0 2 2m-2-2 2-2"
          /></svg
        >
        <span class="music-tool-label">{t('loop')}</span>
      </button>
      <input
        class="music-scrubber"
        type="range"
        min="0"
        max={Math.max(0, player.duration)}
        step="any"
        value={Math.min(now, player.duration)}
        aria-label={t('seekPosition')}
        aria-valuetext={t('positionOf', { at: clock(now), total: clock(player.duration) })}
        disabled={!player.duration}
        oninput={(event) => seek(Number((event.currentTarget as HTMLInputElement).value))}
        onkeydown={scrubKey}
      />
      <span class="music-clock" aria-label={t('position')}
        >{clock(now)} / {clock(player.duration)}</span
      >
      <label class="music-tempo">
        <span>{t('tempo')}</span>
        <input
          type="number"
          min="20"
          max="300"
          value={controller.doc.global.bpm}
          onchange={(event) =>
            apply([
              { op: 'set_global', bpm: Number((event.currentTarget as HTMLInputElement).value) },
            ])}
        />
      </label>
    </div>
    <div class="music-group" role="group" aria-label={t('edit')}>
      <button
        type="button"
        class="music-tool"
        title={`${t('undo')} (${shortcut('⌘Z')})`}
        disabled={!controller.canUndo}
        onclick={() => controller.undo()}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path d="M4 6h6a3 3 0 0 1 0 6H7M4 6l2.5-2.5M4 6l2.5 2.5" /></svg
        >
      </button>
      <button
        type="button"
        class="music-tool"
        title={`${t('redo')} (${shortcut('⇧⌘Z')})`}
        disabled={!controller.canRedo}
        onclick={() => controller.redo()}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path d="M12 6H6a3 3 0 0 0 0 6h3m3-6L9.5 3.5M12 6 9.5 8.5" /></svg
        >
      </button>
    </div>
    <div class="music-group" role="group" aria-label={t('duration')}>
      {#each durations as d (d.base)}
        <button
          type="button"
          class="music-tool music-duration"
          aria-pressed={selectedDuration?.base === d.base}
          title={`${t(d.key)} (${d.digit})`}
          disabled={!first}
          onclick={() => setDuration(d.base)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <ellipse cx="6" cy="12" rx="3" ry="2.2" class:filled={d.base >= 4} />
            {#if d.base > 1}<path d="M9 12V2" />{/if}
            {#if d.base >= 8}<path d="M9 2c2 1 3 2.5 3 4" />{/if}
            {#if d.base >= 16}<path d="M9 5c2 1 3 2.5 3 4" />{/if}
            {#if d.base >= 32}<path d="M9 7c2 1 3 2.5 3 4" />{/if}
            {#if d.base >= 64}<path d="M9 9c2 1 3 2.5 3 4" />{/if}
          </svg>
        </button>
      {/each}
      <button
        type="button"
        class="music-tool"
        aria-pressed={!!selectedDuration?.dots}
        title={`${t('dot')} (.)`}
        disabled={!first}
        onclick={toggleDot}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><circle cx="8" cy="8" r="2" class="filled" /></svg
        >
      </button>
      <button
        type="button"
        class="music-tool"
        title={`${t('makeRest')} (0)`}
        disabled={!first}
        onclick={rest}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2l4 4-3 3 4 4c-2-1-4 0-3 2" /></svg>
      </button>
      <button
        type="button"
        class="music-tool"
        title={`${t('insertNote')} (N)`}
        disabled={!first}
        onclick={stepInput}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
      </button>
    </div>
    <div class="music-group" role="group" aria-label={t('marks')}>
      <button
        type="button"
        class="music-tool"
        aria-pressed={panelTab === 'marks'}
        aria-label={t('marks')}
        title={t('marksTooltip')}
        onclick={() => (panelTab = panelTab === 'marks' ? 'tracks' : 'marks')}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 10.5c3-5 8-5 11 0" /></svg>
        <span class="music-tool-label">{t('marks')}</span>
      </button>
    </div>
    <div class="music-group" role="group" aria-label={t('bars')}>
      <button
        type="button"
        class="music-tool"
        title={`${t('addEditChord')} (C)`}
        disabled={view === 'full' || !currentBar}
        aria-label={t('addEditChord')}
        onclick={openSelectedChord}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><ellipse cx="6.5" cy="12" rx="2.2" ry="1.6" /><ellipse
            cx="6.5"
            cy="8.5"
            rx="2.2"
            ry="1.6"
          /><ellipse cx="6.5" cy="5" rx="2.2" ry="1.6" /><path d="M8.7 12V1.5" /></svg
        >
        <span class="music-tool-label">{t('addEditChord')}</span>
      </button>
      <button
        type="button"
        class="music-tool"
        title={t('addBarAfter')}
        disabled={!currentBar}
        aria-label={t('addBar')}
        onclick={() => editBar('add_bar')}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path d="M2 3.5v9M8 3.5v9M2 6h6M2 10h6M12 6v4M10 8h4" /></svg
        >
        <span class="music-tool-label">{t('addBar')}</span>
      </button>
      <button
        type="button"
        class="music-tool"
        title={t('duplicateBar')}
        disabled={!currentBar}
        aria-label={t('duplicate')}
        onclick={() => editBar('duplicate_bar')}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><rect x="5.5" y="5.5" width="8" height="8" rx="1" /><path
            d="M3.5 10.5h-.5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.5"
          /></svg
        >
        <span class="music-tool-label">{t('duplicate')}</span>
      </button>
      <button
        type="button"
        class="music-tool"
        title={t('deleteBar')}
        disabled={!currentBar}
        aria-label={t('delete')}
        onclick={() => editBar('delete_bar')}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path
            d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9L12 4M6.8 6.5v5M9.2 6.5v5"
          /></svg
        >
        <span class="music-tool-label">{t('delete')}</span>
      </button>
    </div>
    {#if aiAvailable}
      <button
        type="button"
        class="music-tool"
        title={t('aiOpenAssistant')}
        aria-label={t('aiOpenAssistant')}
        onclick={onAi}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <rect x="3" y="3.76" width="10.01" height="8.47" rx="0.62" />
          <path d="M9.39 3.76v8.47" />
          <path
            d="m10.31 6.61.39 1 1 .39-1 .39-.38 1-.38-1-1-.38 1-.38Z"
            class="filled"
            stroke="none"
          />
        </svg>
        <span class="music-tool-label">{t('ai')}</span>
      </button>
    {/if}
    <span
      class="music-render-state"
      aria-live="polite"
      data-render-ms={player.lastRender?.ms}
      data-render-full={player.lastRender?.full}
      >{player.rendering ? t('rendering') : player.lastRender ? t('ready') : ''}</span
    >
  </div>

  {#if notesTracks(controller.doc).length && melodyIsEmpty(controller.doc)}
    <div class="music-banner" role="status">
      <span>{t('emptyMelody')}</span>
      <button type="button" class="music-tool" onclick={() => void onOpenExample()}
        >{t('openExample')}</button
      >
      <!-- TODO(music): "Music library…" here once feat/music-library's entry is on this branch -->
    </div>
  {/if}
  <div class="music-body">
    <ScoreView
      {controller}
      {player}
      {strings}
      onChord={(section, bar, beat, at) => (chord = { section, bar, beat, at })}
      onBarMenu={(section, bar, at) => (menu = { section, bar, at })}
      onFill={(address, pitch) => apply([{ op: 'set_note', ...address, track: track(), pitch }])}
      onFailure={(key) => (message = { key })}
      {view}
      bars={barsOf(barSelection)}
      {loopBars}
      onBar={selectBars}
      onReadOnly={(track) => {
        message = null
        hint = { key: track ? 'fullAutoHint' : 'fullReadOnly', track }
      }}
    />
    <Panel
      {controller}
      {strings}
      {apply}
      bind:tab={panelTab}
      {markTarget}
      marksReadOnly={view !== 'melody'}
      {runMarks}
    />
  </div>

  <div class="music-status">
    <span
      >{view === 'full'
        ? t('fullReadOnly')
        : first
          ? `${trackName(
              controller.doc.tracks.find((t) => t.id === controller.track)!,
              strings,
            )}: ${describe(first)}`
          : t('hintSelect')}</span
    >
    {#if statusMessage}<span class="music-message" role="status"
        >{t(statusMessage.key, statusMessage.params)}</span
      >
    {:else if hint}<span class="music-hint" role="status">{hintText}</span>{/if}
    <span class="music-status-end">
      {#if controller.issues.length}
        <span class="music-issues" title={issueText}
          >{t('issueCount', { count: controller.issues.length })}</span
        >
      {/if}
      <span
        >{t(controller.doc.global.key.endsWith('minor') ? 'keyMinor' : 'keyMajor', {
          tonic: controller.doc.global.key.split(' ')[0] ?? '',
        })}</span
      >
      <span>{controller.doc.global.timeSig.join('/')}</span>
    </span>
  </div>

  {#if chord}
    {@const c = chord}
    <ChordEditor
      {strings}
      keyName={controller.doc.global.key}
      bar={c.bar}
      beat={c.beat}
      current={chordSymbol(c.section, c.bar, c.beat)}
      at={c.at}
      onSet={(symbol) => {
        const result = controller.apply([
          { op: 'set_chord', section: c.section, bar: c.bar, beat: c.beat, symbol },
        ])
        return 'failure' in result ? explain(result.failure) : null
      }}
      onClose={closeChord}
    />
  {/if}

  {#if menu}
    {@const m = menu}
    <div class="music-menu" role="menu" use:fitOverlay={m.at}>
      {#each [['addBarBefore', () => apply( [{ op: 'add_bar', section: m.section, at: m.bar }] )], ['addBarAfter', () => apply( [{ op: 'add_bar', section: m.section, at: m.bar + 1 }] )], ['duplicateBar', () => apply( [{ op: 'duplicate_bar', section: m.section, bar: m.bar }] )], ['deleteBar', () => apply( [{ op: 'delete_bar', section: m.section, bar: m.bar }] )], ['editChord', () => (chord = { section: m.section, bar: m.bar, beat: 1, at: m.at })]] as const as [key, run] (key)}
        <button
          type="button"
          role="menuitem"
          onclick={() => {
            menu = null
            run()
          }}>{t(key)}</button
        >
      {/each}
    </div>
  {/if}
</div>
