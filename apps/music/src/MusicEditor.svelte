<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { LIBRARY_ICON } from './music-library-icon'
  import { normalizeLang, platformShortcuts, type Params } from '@gladoffice/i18n'
  import { onDestroy, untrack } from 'svelte'
  import {
    BPM_RANGE,
    PRESETS,
    TICKS_PER_WHOLE,
    barEvents,
    deleteSelectionOp,
    durationTicks,
    notesTracks,
    parseClip,
    parseKey,
    pitchName,
    sectionContexts,
    timeVoice,
    voiceEvents,
    type Duration,
    type Issue,
    type MusicClip,
    type MusicDoc,
    type VoiceNo,
  } from '@gladoffice/music-core'
  import {
    addChordNote,
    entryAction,
    letterPitch,
    moveChordNote,
    movePitch,
    previousPitch,
    setValues,
    toggleTie,
    toggleTriplet,
    voiceView,
    walkChord,
    writeNote,
    type EditResult,
  } from './entry'
  import { clipSelection, copyClip, pasteOp, readClip, writeClip } from './clipboard'
  import { clefFor } from './layout'
  import { staffStepPitch } from './staff-events'
  import { NotePreview, readPlayOnEntry, writePlayOnEntry } from './preview'
  import type { OpFailure } from '@gladoffice/platform/op-catalog'
  import { MP3_EXPORT_ENABLED, type AudioFormat } from './audio-encode'
  import ChordEditor from './ChordEditor.svelte'
  import Panel from './Panel.svelte'
  import PianoKeyboard from './PianoKeyboard.svelte'
  import ScoreView from './ScoreView.svelte'
  /** the shared zoom group, loaded after the editor's first open (quality.md, Budgets) */
  const zoomGroup = import('@gladoffice/ui/svelte/ZoomGroup.svelte')
  import { ZOOM_MAX, ZOOM_MIN, isTextField, zoomKey, zoomStep, zoomTo } from './zoom'
  import Transpose from './Transpose.svelte'
  import { readMetronome, writeMetronome, type MetronomeSettings } from './metronome'
  import { previewChords, suggestOps, type BarSpan, type ChordPreview } from './suggest'
  import { isSilent, melodyIsEmpty } from './starter'
  import { formatIssue, trackName } from './names'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import { fitOverlay, showPopover } from './overlay'
  import {
    barsOf,
    displayBars,
    loopRange,
    selectBar,
    type BarRange,
    type BarSelection,
  } from './loop'
  import { sameAddress, type Address, type MusicController } from './controller.svelte'
  import { lyricStart, sungNotes, type LyricField } from './lyrics'
  import LyricsField from './LyricsField.svelte'
  import { setHairpin, toggleSlur, type MarkOp, type MarkTarget } from './marks'
  import type { Player } from './player.svelte'
  import { translate, type MusicKey, type MusicMessage, type MusicStrings } from './strings'
  import { canCopyEditorError, copyEditorError } from '@gladoffice/platform/error-report'

  let {
    controller,
    player,
    strings,
    lang,
    onOpen,
    onSave,
    onSaveAs,
    unsaved = false,
    onExport,
    onCancel,
    onImport,
    audioFormats,
    onOpenExample,
    accompaniment,
    onAccompaniment,
    showTempo = false,
    onShowTempo = () => {},
    musicLibrary,
    aiAvailable = false,
    onAi,
    failure = null,
    busy = null,
  }: {
    controller: MusicController
    player: Player
    strings: MusicStrings
    lang: string
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
    /** a score no save holds yet: quick access's Save is enabled (docs/spec/shell.md) */
    unsaved?: boolean
    onExport: (format: string, bits?: 16 | 24) => Promise<void>
    /** stops the running export or import: no file, no change, no error (music.md, Interchange) */
    onCancel?: () => void
    onImport: () => Promise<void>
    audioFormats: AudioFormat[]
    onOpenExample: () => Promise<void>
    /** whether the score shows the accompaniment (auto tracks), and its toggle */
    accompaniment: boolean
    onAccompaniment: (show: boolean) => void
    /** whether the score shows the opening tempo mark, and its toggle (off by default) */
    showTempo?: boolean
    onShowTempo?: (show: boolean) => void
    /**
     * the shell's music library: its address (the controls are links to it, so a middle,
     * Ctrl or ⌘ click opens it in a new tab) and what a plain click does
     */
    musicLibrary?: { href: string; open: () => void }
    aiAvailable?: boolean
    onAi?: () => void
    /** a failed import, export or example from the host: shown in the status line */
    failure?: MusicMessage | null
    /** an export or import in progress: the status line shows it until it ends (shell.md, Long actions) */
    busy?: MusicMessage | null
  } = $props()
  /** an accompaniment note was clicked: its track ("drums" for the kit) */
  let hint = $state<{ track: string } | null>(null)
  /** Convert to notes: the core `freeze_track` op (a drum kit freezes every drum track). */
  function freeze(trackId: string): void {
    const tracks =
      trackId === 'drums'
        ? controller.doc.tracks.filter((t) => t.kind === 'auto' && t.role === 'drums')
        : controller.doc.tracks.filter((t) => t.id === trackId)
    if (apply(tracks.map((t) => ({ op: 'freeze_track', track: t.id })))) hint = null
  }

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  const shortcut = (keys: string) => platformShortcuts(keys, normalizeLang(lang))
  /** a share done as a percentage in the UI language ("40%", "40 %") */
  const percent = (share: number) =>
    new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 }).format(share)
  /** a library link: the shell opens a plain click; any other click is the browser's */
  function openMusicLibrary(event: MouseEvent): void {
    if (!musicLibrary || !plainClick(event)) return
    event.preventDefault()
    musicLibrary.open()
  }
  let message = $state<MusicMessage | null>(null)
  const statusMessage = $derived(busy ?? player.error ?? message)
  $effect(() => {
    if (failure) message = failure
  })
  // a new export replaces whatever the line said before; its failure comes back as `failure`
  $effect(() => {
    if (busy) message = null
  })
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
    if (/same pitch/.test(error)) return { key: 'tieNeedsSamePitch' }
    if (/already has pitch/.test(error)) return { key: 'chordHasPitch' }
    if (/tuplet is in the way/.test(error)) return { key: 'tupletInTheWay' }
    if (/does not divide into/.test(error)) return { key: 'tripletTooShort' }
    return { key: 'editRefused' }
  }

  function apply(ops: unknown[], accept?: (before: MusicDoc, after: MusicDoc) => boolean): boolean {
    const result = controller.apply(ops, accept)
    if ('refused' in result) {
      message = { key: 'pitchOutOfRange' }
      return false
    }
    if ('failure' in result) {
      message = explain(result.failure)
      return false
    }
    message = null
    hint = null
    summary = result.summary
    return true
  }
  /** what the last applied batch did, as the core describes it */
  let summary: string[] = []

  const selected = $derived.by(() => {
    void controller.revision
    return controller.selected()
  })
  const first = $derived(selected[0])
  /** one note of a chord selected alone (docs/spec/music.md, Single notes in chords) */
  const chordPitch = $derived(controller.selection?.pitch)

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
      pitch: event.pitch === null ? t('rest') : pitchName(chordPitch ?? event.pitch, key),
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

  /** The palette's input value and voice; entered notes sound unless turned off. */
  let inputDur = $state<Duration>({ base: 4 })
  let inputVoice = $state<VoiceNo>(1)
  let playOnEntry = $state(readPlayOnEntry())
  let moreValues = $state(false)
  const preview = new NotePreview()
  onDestroy(() => preview.dispose())

  /** Sound pitches with the edited track's instrument, when play on entry is on. */
  function sound(pitches: number[] | undefined): void {
    if (playOnEntry && pitches?.length) preview.play(controller.doc, controller.track, pitches)
  }

  /**
   * Whether a move keeps the moved notes playable: a note inside its instrument's range
   * may not leave it (one already outside may move, so it can come back).
   */
  const staysInRange =
    (addresses: Address[]) =>
    (before: MusicDoc, after: MusicDoc): boolean => {
      const preset = after.tracks.find((t) => t.id === track())?.instrument.preset
      const range = preset && PRESETS[preset]?.range
      if (!range) return true
      const pitches = (doc: MusicDoc, a: Address) => {
        const event = voiceView(doc, track(), a.section, a.bar, a.voice ?? 1)?.events[a.note - 1]
        return event && event.pitch !== null ? [event.pitch, ...(event.chord ?? [])] : []
      }
      const outside = (pitch: number) => pitch < range[0] || pitch > range[1]
      return !addresses.some(
        (a) => !pitches(before, a).some(outside) && pitches(after, a).some(outside),
      )
    }

  /** An entry edit as one history step, then its selection and sound. */
  function run(edit: EditResult, moved?: Address[]): boolean {
    if (!edit) return false
    if ('failure' in edit) {
      message = explain(edit.failure)
      return false
    }
    if (!apply(edit.ops, moved && staysInRange(moved))) return false
    if (edit.select) {
      controller.select(edit.select, false, edit.chordNote)
      if (edit.range) controller.select(edit.range, true)
    }
    sound(edit.pitches)
    return true
  }

  // selecting a note shows its value in the palette
  $effect(() => {
    void controller.revision
    const focus = controller.selection?.focus
    untrack(() => {
      const event = focus && controller.event(focus)
      if (event && event.pitch !== null && !event.grace && !event.tuplet)
        inputDur = { ...event.dur }
      if (focus) inputVoice = (focus.voice ?? 1) as VoiceNo
    })
  })

  /** Move the selected notes (one transpose per section of the selection), sounding the first. */
  function transposeBy(by: { steps?: number; semitones?: number }): void {
    if (!selected.length) return
    if (chordPitch !== undefined && first) {
      run(moveChordNote(controller.doc, track(), first, chordPitch, by), [first])
      return
    }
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
    if (!apply(ops, staysInRange(selected))) return
    const moved = selected.map((a) => controller.event(a)).find((e) => e && e.pitch !== null)
    if (moved) sound([moved.pitch!, ...(moved.chord ?? [])])
  }

  /** A value: for the selection when there is one, and for the next entry. */
  function pickValue(dur: Duration): void {
    moreValues = false
    inputDur = { ...dur }
    if (selected.length) run(setValues(controller.doc, track(), selected, dur))
  }
  function toggleDot(): void {
    const event = first && controller.event(first)
    const base = event && event.pitch !== null && !event.grace ? event.dur : inputDur
    if (base.base === 64) {
      message = { key: 'noDotted64th' }
      return
    }
    pickValue(base.dots ? { base: base.base } : { base: base.base, dots: 1 })
  }
  /**
   * The selected notes become rests of the same length; a selected chord note goes alone.
   * Selected bars are cleared as a cut clears them, without copying.
   */
  function rest(): void {
    if (!selected.length && barSelection) {
      const spans = selectedSpans() ?? []
      apply(spans.map((span) => deleteSelectionOp({ kind: 'bars', ...span })))
      return
    }
    if (chordPitch !== undefined && first) {
      apply([{ op: 'delete_note', ...first, track: track(), pitch: chordPitch }])
      return
    }
    const notes = selected.filter((a) => controller.event(a)?.pitch !== null)
    if (notes.length) apply(notes.map((a) => ({ op: 'delete_note', ...a, track: track() })))
  }
  /** The selection, or the track's first event when nothing is selected. */
  function cursor(): Address | undefined {
    if (first) return first
    const start = controller.addresses(inputVoice)[0]
    if (start) controller.select(start)
    return start
  }
  /** Write at the selected event: a rest takes the input value, a note only the pitch. */
  function write(address: Address, pitch: number): void {
    const event = controller.event(address)
    if (!event) return
    run(
      writeNote(
        controller.doc,
        track(),
        address,
        { pitch },
        event.pitch === null ? inputDur : event.dur,
      ),
    )
  }
  /**
   * Where a track's first letter lands: the bass clef's or the treble's middle, or the
   * middle of a low instrument's range (its centre below middle C: a cello, a bass).
   */
  function startPitch(): number {
    const preset = controller.doc.tracks.find((t) => t.id === track())?.instrument.preset
    const range = preset && PRESETS[preset]?.range
    const centre = range ? Math.round((range[0] + range[1]) / 2) : 71
    const clef = clefFor(controller.doc, track())
    // a clef set by the user: its middle line; else a low instrument's centre
    if (centre < 60 && !controller.doc.tracks.find((t) => t.id === track())?.clef) return centre
    return staffStepPitch(clef, 4, parseKey('C major')!)
  }
  /** A–G: the letter in the key, in the octave nearest the previous note. */
  function letter(index: number, chord: boolean): void {
    const at = cursor()
    if (!at) return
    const view = voiceView(controller.doc, track(), at.section, at.bar, at.voice ?? 1)
    const event = view?.events[at.note - 1]
    if (!view || !event) return
    if (chord) {
      if (event.pitch === null) return
      const top = Math.max(event.pitch, ...(event.chord ?? []))
      run(addChordNote(controller.doc, track(), at, letterPitch(index, top + 4, view.key)))
      return
    }
    const near = previousPitch(controller.doc, track(), at) ?? event.pitch ?? startPitch()
    write(at, letterPitch(index, near, view.key))
  }
  /** The voice toggle: the selection moves to the same time in the other voice. */
  function setVoice(next: VoiceNo): void {
    if (next === inputVoice) return
    inputVoice = next
    const focus = controller.selection?.focus
    if (!focus) return
    const from = voiceView(controller.doc, track(), focus.section, focus.bar, focus.voice ?? 1)
    const to = voiceView(controller.doc, track(), focus.section, focus.bar, next)
    const tick = from?.timed[focus.note - 1]?.start ?? 0
    let note = 1
    for (const t of to?.timed ?? []) if (!t.event.grace && t.start <= tick) note = t.index + 1
    controller.select({
      section: focus.section,
      bar: focus.bar,
      note,
      ...(next !== 1 ? { voice: next } : {}),
    })
  }
  /** The last clip copied here: pasting works even where the system clipboard is blocked. */
  let lastClip: MusicClip | undefined
  let clipboardTarget: HTMLTextAreaElement
  /** The selected bars, inside the first one's section, for a bars copy. */
  function barRange(): { section: string; bar: number; toBar: number } | null {
    const range = barsOf(barSelection)
    if (!range) return null
    const list = displayBars(controller.doc)
    const from = list[range.from]
    if (!from) return null
    let to = from.bar
    for (let i = range.from; i <= range.to; i++)
      if (list[i]?.section === from.section) to = list[i]!.bar
    return { section: from.section, bar: from.bar, toBar: to }
  }
  /** Copy, cut and paste (docs/spec/music.md, Clipboard): the system clipboard's events. */
  function clipboardEvent(event: ClipboardEvent): void {
    if (listening) return
    const target = event.target as HTMLElement
    if (
      target !== clipboardTarget &&
      target.closest('input, textarea, select, [contenteditable], .music-panel, .music-popover')
    )
      return
    if (!editable) return
    if (event.type === 'paste') {
      const asBars = pasteAsBars
      pasteAsBars = false
      const clip = readClip(event.clipboardData) ?? lastClip
      const at = first ?? (currentBar && { ...currentBar, note: 1 })
      if (!clip || !at) return
      event.preventDefault()
      if (asBars) {
        pasteNewBars(clip)
        return
      }
      const section = controller.doc.sections.find((s) => s.id === at.section)
      const room = (section?.bars.length ?? 0) - at.bar + 1
      if (!apply([pasteOp(clip, track(), at)])) return
      // what ran past the section's end was left out: say so (Clipboard)
      if (
        clip.kind === 'bars'
          ? clip.bars.length > room
          : /cut at the section's end/.test(summary.join())
      )
        message = { key: 'pasteCut' }
      return
    }
    const selection = clipSelection(track(), selected, selected.length ? null : barRange())
    if (!selection) return
    event.preventDefault()
    try {
      const copied = copyClip(controller.doc, selection, chordPitch)
      lastClip = copied.clip
      if (event.clipboardData) writeClip(event.clipboardData, copied)
      if (event.type === 'cut') apply([copied.cut])
    } catch (error) {
      console.warn(error)
      message = { key: 'editRefused', error }
    }
  }

  /** the next paste event inserts new bars: Ctrl/⌘+Shift+V */
  let pasteAsBars = false
  /**
   * Paste as new bars (docs/spec/music.md, Clipboard): empty bars after `after` (else the
   * last selected bar), as many as the clip needs, then the clip into them; one step.
   */
  function pasteNewBars(clip: MusicClip, after?: { section: string; bar: number }): void {
    const range = selectedBars()
    const at = after ?? (range ? displayBars(controller.doc)[range.to] : currentBar)
    const section = at && controller.doc.sections.find((s) => s.id === at.section)
    if (!at || !section) return
    const ticks = sectionContexts(controller.doc, section)[at.bar - 1]!.ticks
    const length = timeVoice(clip.kind === 'notes' ? clip.events : []).reduce(
      (sum, timed) => sum + timed.ticks,
      0,
    )
    const count = clip.kind === 'bars' ? clip.bars.length : Math.max(1, Math.ceil(length / ticks))
    const ops: object[] = Array.from({ length: count }, () => ({
      op: 'add_bar',
      section: at.section,
      at: at.bar + 1,
    }))
    const voice = clip.kind === 'notes' ? first?.voice : undefined
    ops.push(
      pasteOp(clip, track(), {
        section: at.section,
        bar: at.bar + 1,
        note: 1,
        ...(voice ? { voice } : {}),
      }),
    )
    if (!apply(ops)) return
    const start = displayBars(controller.doc).findIndex(
      (b) => b.section === at.section && b.bar === at.bar + 1,
    )
    controller.select(null)
    barSelection = { anchor: start, focus: start + count - 1 }
    pickedBar = displayBars(controller.doc)[start] ?? null
  }
  /** The bar menu's Paste as new bars: the system clipboard where readable, else the last copy. */
  async function pasteFromMenu(section: string, bar: number): Promise<void> {
    let clip: MusicClip | undefined
    try {
      const text = await navigator.clipboard?.readText?.()
      clip = text ? parseClip(text) : undefined
    } catch {
      // reading refused: the editor's own last copy
    }
    clip ??= lastClip
    if (clip) pasteNewBars(clip, { section, bar })
    else message = { key: 'pasteNothing' }
  }

  function setPlayOnEntry(on: boolean): void {
    playOnEntry = on
    writePlayOnEntry(on)
  }

  /**
   * The phone listen layout (docs/spec/music.md, Phone listen layout): a phone-sized window
   * opens a score with notes for listening; Edit switches to editing for the session.
   */
  let listening = $state(
    typeof matchMedia === 'function' &&
      matchMedia('(max-width: 639px)').matches &&
      // decided once, when the editor opens
      !untrack(() => melodyIsEmpty(controller.doc)),
  )

  /** narrow screens: the panel's bottom sheet starts collapsed, so the score gets the room */
  let panelSheet = $state(false)
  let panelTab = $state<'tracks' | 'master' | 'song' | 'marks'>('tracks')
  /** What the Marks tools edit: the selected notes, else the first event of the selected bar. */
  const markTarget = $derived.by<MarkTarget | null>(() => {
    void controller.revision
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
    // listening: only Space (play and pause) works
    if (listening) {
      if (event.key === ' ') {
        event.preventDefault()
        togglePlay()
      }
      return
    }
    // an open popover (Transpose, the chord editor) takes Escape itself, even with focus back
    // on the score after a toolbar click: preventing it here would keep the popover open
    if (event.key === 'Escape' && editor.querySelector('.music-popover:popover-open')) return
    const mod = event.ctrlKey || event.metaKey
    const key = event.key
    // Select all: every bar, never the page's text
    if (mod && !event.altKey && !event.shiftKey && key.toLowerCase() === 'a') {
      event.preventDefault()
      const last = displayBars(controller.doc).length - 1
      selectBars(0, false, false)
      selectBars(last, true, false)
      return
    }
    // Firefox and WebKit need an editable target to dispatch native clipboard events.
    if (editable && currentBar && mod && ['c', 'x', 'v'].includes(key.toLowerCase())) {
      // Ctrl/⌘+Shift+V pastes as new bars (Clipboard › Paste as new bars)
      pasteAsBars = key.toLowerCase() === 'v' && event.shiftKey
      clipboardTarget.value = ' '
      clipboardTarget.focus({ preventScroll: true })
      clipboardTarget.select()
      return
    }
    const action = notesTracks(controller.doc).length ? entryAction(event) : undefined
    let handled = true
    if (event.altKey && !event.shiftKey && !mod && (key === 'ArrowUp' || key === 'ArrowDown'))
      switchTrack(key === 'ArrowUp' ? -1 : 1)
    // Ctrl/⌘+C, X and V: the browser fires copy, cut and paste (clipboardEvent below)
    else if (action?.kind === 'pitch')
      transposeBy(
        action.steps !== undefined ? { steps: action.steps } : { semitones: action.semitones },
      )
    else if (mod && action?.kind !== 'triplet') handled = false
    else if (action) {
      switch (action.kind) {
        case 'move':
          if (!first && currentBar) controller.select({ ...currentBar, note: 1 })
          else controller.step(action.by, action.extend)
          barSelection = null
          break
        case 'letter':
          letter(action.letter, action.chord)
          break
        case 'duration':
          pickValue({ base: action.base })
          break
        case 'dot':
          toggleDot()
          break
        case 'rest':
          rest()
          break
        case 'accidental':
          transposeBy({ semitones: action.semitones })
          break
        case 'tie':
          if (first) run(toggleTie(controller.doc, track(), first))
          break
        case 'triplet':
          if (first) run(toggleTriplet(controller.doc, track(), first))
          break
        case 'voice':
          setVoice(inputVoice === 1 ? 2 : 1)
          break
        case 'chordSymbol':
          openSelectedChord()
          break
        case 'lyrics':
          openLyrics()
          break
        case 'chordWalk': {
          const event = first && controller.event(first)
          const to = event ? walkChord(event, chordPitch, action.by) : undefined
          if (first && to !== undefined) {
            controller.select(first, false, to)
            sound([to])
          }
          break
        }
      }
    } else if ((key === 's' || key === 'S') && markTarget)
      runMarks(toggleSlur(markTarget), 'slurNeedsTwo')
    else if ((key === '<' || key === '>') && markTarget)
      runMarks(setHairpin(markTarget, key === '<' ? 'cresc' : 'dim'), 'editRefused')
    else if (key === ' ') togglePlay()
    else if (key === 'Escape') clearSelection()
    else handled = false
    if (handled) event.preventDefault()
  }

  /**
   * A pointer click on a toolbar or palette button gives focus back to the score, so the
   * note keys and Space work at once; a keyboard press (detail 0) keeps focus on the
   * button, and a button that moved focus itself (a menu, a popover) keeps that.
   */
  function backToScore(event: MouseEvent): void {
    if (event.detail === 0) return
    const button = (event.target as Element).closest('button')
    if (!button?.closest('.music-toolbar, .music-palette')) return
    // a menu's own buttons place focus themselves
    if (button.matches('[aria-haspopup], [role="menuitem"], [role="menuitemcheckbox"]')) return
    queueMicrotask(() => {
      const now = document.activeElement
      if (now === button || now === document.body || now === null)
        editor.querySelector<HTMLElement>('.music-score')?.focus({ preventScroll: true })
    })
  }

  /** the score's zoom and whether Fit width & height holds (docs/spec/music.md, Zoom) */
  let zoom = $state(1)
  let fitted = $state(true)
  const zoomBy = (next: number) => {
    fitted = false
    zoom = next
  }
  /** The zoom keys wherever focus is in the editor; never the browser's page zoom. */
  function zoomKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || !editor?.isConnected || editor.checkVisibility?.() === false)
      return
    const target = event.target
    if (target instanceof Node && target !== document.body && !editor.contains(target)) return
    if (target instanceof HTMLElement && target.closest('[aria-modal="true"]')) return
    const action = zoomKey(event)
    if (!action) return
    event.preventDefault()
    if (action === 'fit') fitted = true
    else zoomBy(action === 'actual' ? 1 : zoomStep(zoom, action === 'in' ? 1 : -1))
  }

  /**
   * Undo and redo wherever focus is in the editor, or on nothing (body), as the Undo and
   * Redo buttons do (docs/spec/music.md, Keyboard); a text field keeps the keys for its
   * own text, and a hidden editor (another tab in front) or a modal dialog leaves them.
   */
  function historyKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey)) return
    const key = event.key.toLowerCase()
    const redo = key === 'y' || (key === 'z' && event.shiftKey)
    if (key !== 'z' && !redo) return
    if (!editor?.isConnected || editor.checkVisibility?.() === false) return
    const target = event.target
    if (target instanceof Node && target !== document.body && !editor.contains(target)) return
    if (
      target instanceof HTMLElement &&
      (isTextField(target) || target.closest('[aria-modal="true"]'))
    )
      return
    event.preventDefault()
    if (redo) controller.redo()
    else controller.undo()
  }

  /** bars clicked on the score (or its bar-number strip) */
  let barSelection = $state<BarSelection | null>(null)
  let pickedBar = $state<{ section: string; bar: number } | null>(null)
  /**
   * The loop range, its own state (owner, 2026-10-25): the bars it took when Loop was
   * turned on or bars were selected while on; null loops the whole song.
   */
  let loopSpan = $state<BarRange | null>(null)
  /** the bars the loop covers, while it is on, kept inside the score */
  const loopBars = $derived.by<BarRange | null>(() => {
    if (!looping) return null
    const last = displayBars(controller.doc).length - 1
    return loopSpan
      ? { from: Math.min(loopSpan.from, last), to: Math.min(loopSpan.to, last) }
      : { from: 0, to: last }
  })

  /** Escape, a press on an empty part of the page: no notes and no bars selected. */
  function clearSelection(): void {
    controller.select(null)
    barSelection = null
    pickedBar = null
    menu = null
  }

  // notes and bars are never selected at once: a note selection clears the bars
  $effect(() => {
    if (!controller.selection) return
    untrack(() => {
      barSelection = null
      pickedBar = null
    })
  })

  /** The selected bars: bars clicked, else the bars of the selected notes. */
  function selectedBars(): BarRange | null {
    const bars = barsOf(barSelection)
    if (bars) return bars
    if (!selected.length) return null
    const list = displayBars(controller.doc)
    const index = (a: Address) => list.findIndex((b) => b.section === a.section && b.bar === a.bar)
    return { from: index(selected[0]!), to: index(selected.at(-1)!) }
  }

  /** Play the loop range; `keepPosition` after an edit. */
  function applyLoop(keepPosition = false): void {
    player.setLoop(loopRange(controller.doc, loopSpan && loopBars), keepPosition)
  }

  function togglePlay(): void {
    if (player.playing) player.pause()
    else if (isSilent(controller.doc)) message = { key: 'nothingToPlay' }
    else
      void player.play().catch((error) => {
        if (!player.error)
          message = {
            key: 'renderFailed',
            params: { reason: error instanceof Error ? error.message : String(error) },
            error,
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
      loopSpan = null
      player.setLoop(null)
      return
    }
    // Loop takes the selected bars (or the notes' bars), else the whole song
    loopSpan = selectedBars()
    looping = true
    applyLoop()
  }

  /**
   * A click on a bar (Shift extends); a second plain click on a selected bar clears the
   * selection (`toggle`). A new bar selection moves the loop while it is on.
   */
  function selectBars(index: number, extend: boolean, toggle = true): void {
    const range = barsOf(barSelection)
    if (toggle && !extend && range && index >= range.from && index <= range.to) {
      clearSelection()
      return
    }
    controller.select(null)
    barSelection = selectBar(barSelection, index, extend)
    pickedBar = displayBars(controller.doc)[index] ?? null
    if (looping) {
      loopSpan = barsOf(barSelection)
      applyLoop()
    }
  }

  // an edit can move the bars in time (tempo, bars added): the loop follows, playing on
  $effect(() => {
    void controller.revision
    untrack(() => {
      if (looping) applyLoop(true)
    })
  })

  /** The lyrics field on the score (docs/spec/music.md, Lyrics entry), and its last verse. */
  let lyrics = $state<LyricField | null>(null)
  let lyricVerse = 1
  /** L or the Marks tab's Lyrics: the field at the selected note, or the next sung one. */
  function openLyrics(): void {
    const from = first ?? (currentBar ? { ...currentBar, note: 1 } : undefined)
    const at = lyricStart(controller.doc, track(), from?.voice ?? inputVoice, from)
    if (!at) message = { key: 'lyricsNoNotes' }
    else moveLyrics({ at, verse: lyricVerse })
  }
  function moveLyrics(next: LyricField | null): void {
    lyrics = next
    if (next) {
      lyricVerse = next.verse
      controller.select(next.at)
    } else editor.querySelector<HTMLElement>('.music-score')?.focus({ preventScroll: true })
  }
  // a note selected with the mouse or a tap moves the open field there; anything else closes it
  $effect(() => {
    const focus = controller.selection?.focus
    untrack(() => {
      if (!lyrics || (focus && sameAddress(focus, lyrics.at))) return
      const sung =
        focus &&
        sungNotes(controller.doc, track(), focus.voice ?? 1).some((a) => sameAddress(a, focus))
      lyrics = sung ? { at: focus, verse: lyrics.verse } : null
    })
  })
  const lyricLabel = (field: LyricField) =>
    t('lyricField', { verse: field.verse, bar: field.at.bar, note: field.at.note })

  /** The explicitly selected bar, shared by the score and the toolbar. */
  const currentBar = $derived.by(() => {
    const address = first ?? pickedBar
    return address &&
      controller.doc.sections.find((s) => s.id === address.section)?.bars[address.bar - 1]
      ? { section: address.section, bar: address.bar }
      : null
  })

  /**
   * Add bar, Duplicate and Delete on the selected bars (the whole range, one step), then
   * select the new bars, or the bar that took the deleted ones' place.
   */
  function editBar(op: 'add_bar' | 'duplicate_bar' | 'delete_bar'): void {
    const spans: BarSpan[] | null = barSelection
      ? selectedSpans()
      : currentBar && [{ ...currentBar, toBar: currentBar.bar }]
    if (!spans?.length) return
    const head = spans[0]!
    const start = displayBars(controller.doc).findIndex(
      (b) => b.section === head.section && b.bar === head.bar,
    )
    // the last span first, so the bars of the earlier ones keep their numbers
    const ops = [...spans].reverse().flatMap(({ section, bar, toBar }): object[] => {
      const count = toBar - bar + 1
      if (op === 'duplicate_bar') return [{ op, section, bar, ...(toBar > bar ? { toBar } : {}) }]
      return Array.from({ length: count }, (_, i) =>
        op === 'add_bar' ? { op, section, at: toBar + 1 } : { op, section, bar: toBar - i },
      )
    })
    if (!apply(ops)) return
    const count = head.toBar - head.bar + 1
    const last = displayBars(controller.doc).length - 1
    const from = op === 'delete_bar' ? Math.min(start, last) : start + count
    controller.select(null)
    barSelection = { anchor: from, focus: op === 'delete_bar' ? from : from + count - 1 }
    pickedBar = displayBars(controller.doc)[from] ?? null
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
    if (!currentBar) return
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
    const away = document.activeElement
    chord = null
    // a press outside that took the focus to another control keeps it there
    if (!away || away === document.body || away.closest('.music-popover'))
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

  /** a prefix for the ids this editor's elements refer to */
  const uid = $props.id()
  const issueText = $derived(
    controller.issues.map((i) => formatIssue(i, controller.doc, strings)).join('\n'),
  )
  /** the problems list, open above the count (docs/spec/music.md, Problems list) */
  let issuesAt = $state<{ x: number; y: number; gap: number } | null>(null)
  /** the keyboard shortcuts help, open below its toolbar button */
  let shortcutsAt = $state<{ x: number; y: number } | null>(null)
  /** the shortcut summary as rows: split at its semicolons (Latin, CJK, Arabic) */
  const shortcutRows = $derived(
    t('keyboardShortcuts')
      .split(/\s*[;；؛]\s*/u)
      .map((row) => row.replace(/[.。．]\s*$/u, ''))
      .filter(Boolean),
  )
  /** A problem's row: its note or bar is selected, a setting opens its panel tab. */
  function goToIssue(issue: Issue): void {
    issuesAt = null
    editor.querySelector<HTMLElement>('.music-score')?.focus({ preventScroll: true })
    if (issue.section && issue.bar) {
      if (
        issue.note &&
        issue.track &&
        notesTracks(controller.doc).some((t) => t.id === issue.track)
      ) {
        controller.track = issue.track
        controller.select({
          section: issue.section,
          bar: issue.bar,
          note: issue.note,
          ...(issue.voice ? { voice: issue.voice } : {}),
        })
        return
      }
      const index = displayBars(controller.doc).findIndex(
        (b) => b.section === issue.section && b.bar === issue.bar,
      )
      if (index >= 0) selectBars(index, false, false)
    } else if (issue.scope === 'master' || issue.scope === 'reverb') {
      panelTab = 'master'
      panelSheet = true
    } else if (issue.scope === 'instrument' || issue.scope === 'mix') {
      panelTab = 'tracks'
      panelSheet = true
    }
  }
  const hintText = $derived.by(() => {
    const current = hint
    if (!current) return ''
    const track = controller.doc.tracks.find((track) => track.id === current.track)
    return t('accompanimentHint', { track: track ? trackName(track, strings) : t('role_drums') })
  })
  const chordSymbol = (section: string, bar: number, beat: number) =>
    controller.doc.sections
      .find((s) => s.id === section)
      ?.bars[bar - 1]?.chords?.find((c) => c.beat === beat)?.symbol ?? ''

  // the bar menu focuses its first item as it opens
  $effect(() => {
    if (!menu) return
    editor.querySelector<HTMLElement>('.music-menu [role="menuitem"]')?.focus()
  })
  /** ↑/↓ (wrapping), Home and End move through the bar menu; Escape closes it. */
  function menuKeydown(event: KeyboardEvent): void {
    const items = [...editor.querySelectorAll<HTMLElement>('.music-menu [role="menuitem"]')]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const to = (
      {
        ArrowDown: (at + 1) % items.length,
        ArrowUp: (at - 1 + items.length) % items.length,
        Home: 0,
        End: items.length - 1,
      } as Record<string, number>
    )[event.key]
    if (event.key === 'Escape') {
      event.preventDefault()
      menu = null
      editor.querySelector<HTMLElement>('.music-score')?.focus({ preventScroll: true })
    } else if (to !== undefined) {
      event.preventDefault()
      items[to]?.focus()
    }
  }
  // "Shorter notes" closes on Escape and on a press outside it
  $effect(() => {
    if (!moreValues) return
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      moreValues = false
    }
    const press = (event: Event) => {
      if (!(event.target as Element).closest('.music-more')) moreValues = false
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', press, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointerdown', press, true)
    }
  })

  // a press outside the context menu closes it
  $effect(() => {
    if (!menu) return
    const close = (event: Event) => {
      if (!(event.target as Element).closest('.music-menu')) menu = null
    }
    window.addEventListener('pointerdown', close, true)
    return () => window.removeEventListener('pointerdown', close, true)
  })

  /** The palette's values (MuseScore's number keys); 32nd and 64th sit in the overflow. */
  const VALUES: { base: Duration['base']; key: MusicKey; digit: string }[] = [
    { base: 1, key: 'durWhole', digit: '7' },
    { base: 2, key: 'durHalf', digit: '6' },
    { base: 4, key: 'durQuarter', digit: '5' },
    { base: 8, key: 'durEighth', digit: '4' },
    { base: 16, key: 'dur16th', digit: '3' },
  ]
  const MORE_VALUES: typeof VALUES = [
    { base: 32, key: 'dur32nd', digit: '2' },
    { base: 64, key: 'dur64th', digit: '1' },
  ]
  const firstEvent = $derived.by(() => {
    void controller.revision
    return first ? controller.event(first) : undefined
  })
  const editable = $derived(notesTracks(controller.doc).length > 0)

  /** The metronome and count-in: this browser's preferences (Metronome in the transport). */
  let metronome = $state<MetronomeSettings>(readMetronome())
  // svelte-ignore state_referenced_locally
  player.setMetronome(metronome)
  function setMetronome(next: MetronomeSettings): void {
    metronome = next
    writeMetronome(next)
    player.setMetronome(next)
  }

  /** The transport's tempo: a value out of range is refused and the field shows the tempo. */
  function setTempo(field: HTMLInputElement): void {
    const bpm = field.value.trim() === '' ? NaN : Number(field.value)
    if (!(bpm >= BPM_RANGE.min && bpm <= BPM_RANGE.max)) {
      field.value = String(controller.doc.global.bpm)
      message = { key: 'tempoRange', params: { min: BPM_RANGE.min, max: BPM_RANGE.max } }
      return
    }
    if (!apply([{ op: 'set_global', bpm }])) field.value = String(controller.doc.global.bpm)
  }

  /** The selected bars as spans per section: bars clicked, else the bars of the selected notes. */
  function selectedSpans(): BarSpan[] | null {
    const range = selectedBars()
    if (!range) return null
    const spans: BarSpan[] = []
    for (const b of displayBars(controller.doc).slice(range.from, range.to + 1)) {
      const last = spans.at(-1)
      if (last?.section === b.section && b.bar === last.toBar + 1) last.toBar = b.bar
      else spans.push({ section: b.section, bar: b.bar, toBar: b.bar })
    }
    return spans.length ? spans : null
  }

  /** Suggest chords (rule-based): a preview in colour, then Accept (one step) or Cancel. */
  let suggestion = $state.raw<ChordPreview | null>(null)
  // also for a melody without accompaniment tracks: it writes chord symbols (Suggest chords)
  const canSuggest = $derived(editable)
  function suggest(): void {
    suggestion = previewChords(
      controller.doc,
      suggestOps(controller.doc, controller.track, selectedSpans()),
    )
    if (!suggestion) message = { key: 'noSuggestion' }
  }
  function acceptSuggestion(): void {
    if (suggestion) apply(suggestion.ops)
    suggestion = null
  }
  // an edit outdates a preview
  $effect(() => {
    void controller.revision
    untrack(() => (suggestion = null))
  })

  /** Transpose: the whole song (`transpose_piece`) or the selection, as one step. */
  let transposeAt = $state<{ x: number; y: number } | null>(null)
  function transpose(scope: 'piece' | 'selection', semitones: number): void {
    transposeAt = null
    if (scope === 'piece') apply([{ op: 'transpose_piece', semitones }])
    else if (selected.length) transposeBy({ semitones })
    else {
      const spans = selectedSpans() ?? []
      apply(
        spans.flatMap((span) =>
          notesTracks(controller.doc).map((t) => ({
            op: 'transpose',
            ...span,
            track: t.id,
            semitones,
          })),
        ),
      )
    }
  }

  /** The on-screen piano: a key writes its note at the cursor; Shift adds it to the chord. */
  const PIANO_KEY = 'gladoffice-music-piano'
  let piano = $state(
    (() => {
      try {
        return localStorage.getItem(PIANO_KEY) === 'on'
      } catch {
        return false
      }
    })(),
  )
  function togglePiano(): void {
    piano = !piano
    try {
      localStorage.setItem(PIANO_KEY, piano ? 'on' : 'off')
    } catch {
      // storage blocked: the choice lasts while the tab is open
    }
  }
  function pianoKey(pitch: number, chord: boolean): void {
    const at = cursor()
    if (!at) return
    const event = controller.event(at)
    if (chord && event?.pitch != null) run(addChordNote(controller.doc, track(), at, pitch))
    else write(at, pitch)
  }
  const pianoKeyInfo = $derived(parseKey(controller.doc.global.key) ?? parseKey('C major')!)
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

<svelte:window
  onkeydown={(event) => {
    historyKeydown(event)
    zoomKeydown(event)
  }}
/>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div
  class="gladoffice-music"
  class:listening
  bind:this={editor}
  onkeydown={keydown}
  onclick={backToScore}
  oncopy={clipboardEvent}
  oncut={clipboardEvent}
  onpaste={clipboardEvent}
>
  <textarea
    class="music-clipboard"
    bind:this={clipboardTarget}
    aria-hidden="true"
    tabindex="-1"
    onkeyup={() =>
      editor.querySelector<HTMLElement>('.music-score')!.focus({ preventScroll: true })}></textarea>
  <div class="music-toolbar gladoffice-file-row">
    <div>
      <FileMenu
        {lang}
        {onOpen}
        {onSave}
        {onSaveAs}
        extraItems={[
          { label: t('importScore'), separatorBefore: true, onSelect: () => void onImport() },
          // File › Export ▸: the shared menu's one submenu level (docs/spec/music.md, Editor wiring)
          {
            label: t('exportGroup'),
            onSelect: () => {},
            children: [
              { label: t('exportMusicXml'), onSelect: () => void onExport('musicxml') },
              { label: t('exportMidi'), onSelect: () => void onExport('mid') },
              { label: t('exportAbc'), onSelect: () => void onExport('abc') },
              { label: t('exportWav16Item'), onSelect: () => void onExport('wav', 16) },
              { label: t('exportWav24Item'), onSelect: () => void onExport('wav', 24) },
              // a compressed format this browser cannot encode is left out (owner, 2026-10-27)
              ...(MP3_EXPORT_ENABLED && audioFormats.includes('mp3')
                ? [{ label: t('exportMp3'), onSelect: () => void onExport('mp3') }]
                : []),
              ...(audioFormats.includes('ogg')
                ? [{ label: t('exportOgg'), onSelect: () => void onExport('ogg') }]
                : []),
              ...(audioFormats.includes('m4a')
                ? [{ label: t('exportM4a'), onSelect: () => void onExport('m4a') }]
                : []),
              ...(audioFormats.includes('flac')
                ? [{ label: t('exportFlac'), onSelect: () => void onExport('flac') }]
                : []),
              { label: t('exportPdf'), onSelect: () => void onExport('pdf') },
              { label: t('exportSvg'), onSelect: () => void onExport('svg') },
              { label: t('exportPng'), onSelect: () => void onExport('png') },
              // the score PDF and images follow the score's own accompaniment toggle
              {
                label: t('exportAccompaniment'),
                checked: accompaniment,
                onSelect: () => onAccompaniment(!accompaniment),
              },
            ],
          },
          { label: t('openExample'), separatorBefore: true, onSelect: () => void onOpenExample() },
          ...(musicLibrary
            ? [{ label: t('musicLibrary'), href: musicLibrary.href, onSelect: musicLibrary.open }]
            : []),
        ]}
      />
    </div>
    <QuickAccess
      {lang}
      canSave={unsaved}
      canUndo={controller.canUndo}
      canRedo={controller.canRedo}
      {onSave}
      onUndo={() => controller.undo()}
      onRedo={() => controller.redo()}
    />
    {#if musicLibrary}
      <a
        class="music-tool music-library-button"
        href={musicLibrary.href}
        aria-label={t('libraryTooltip')}
        title={t('libraryTooltip')}
        onclick={openMusicLibrary}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">{@html trustedHtml(LIBRARY_ICON)}</svg>
        <span class="music-tool-label">{t('libraryShort')}</span>
      </a>
    {/if}
    <div class="music-group" role="group" aria-label={t('scoreView')}>
      <button
        type="button"
        class="music-tool music-accompaniment"
        aria-pressed={accompaniment}
        aria-label={t('showAccompaniment')}
        title={t('showAccompanimentTooltip')}
        onclick={() => {
          hint = null
          onAccompaniment(!accompaniment)
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path d="M2 4h12M2 7h12M2 10h12" /><path d="M2 13h12" class="faint" /></svg
        >
        <span class="music-tool-label">{t('showAccompaniment')}</span>
      </button>
    </div>
    {#if listening}
      <button
        type="button"
        class="music-tool music-edit-score"
        aria-label={t('editScore')}
        title={t('editScore')}
        onclick={() => (listening = false)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path d="M10.5 2.5l3 3-8 8H2.5v-3z" /><path d="M9 4l3 3" /></svg
        >
        <span class="music-tool-label">{t('editScore')}</span>
      </button>
    {/if}
    <div class="music-group music-transport" role="group" aria-label={t('transport')}>
      <button
        type="button"
        class="music-tool music-play"
        class:busy={player.waiting}
        aria-pressed={player.playing}
        aria-busy={player.waiting}
        aria-label={player.waiting ? t('preparingSound') : player.playing ? t('pause') : t('play')}
        title={`${player.waiting ? t('preparingSound') : player.playing ? t('pause') : t('play')} (${t('spaceKey')})`}
        onclick={togglePlay}
      >
        {#if player.waiting}
          <svg class="music-spinner" viewBox="0 0 16 16" aria-hidden="true"
            ><path d="M8 2.5a5.5 5.5 0 1 1-5.5 5.5" /></svg
          >
        {:else if player.playing}
          <svg viewBox="0 0 16 16" aria-hidden="true"
            ><rect x="4" y="3" width="3" height="10" /><rect
              x="9"
              y="3"
              width="3"
              height="10"
            /></svg
          >
        {:else}
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9l7-4.5z" /></svg>
        {/if}
        <span>{player.waiting ? t('preparingSound') : player.playing ? t('pause') : t('play')}</span
        >
      </button>
      <button
        type="button"
        class="music-tool"
        aria-label={t('stop')}
        title={t('stop')}
        onclick={() => player.stop()}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><rect class="filled" x="4" y="4" width="8" height="8" /></svg
        >
        <span class="music-tool-label">{t('stop')}</span>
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
      <!-- a time reads "position / length" left to right in every language -->
      <span class="music-clock" dir="ltr" aria-label={t('position')}
        >{clock(now)} / {clock(player.duration)}</span
      >
      <button
        type="button"
        class="music-tool music-metronome"
        aria-pressed={metronome.on}
        aria-label={t('metronome')}
        title={t('metronomeTooltip')}
        onclick={() => setMetronome({ ...metronome, on: !metronome.on })}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2h4l2.5 12h-9zM8 10.5 12 4" /></svg>
        <span class="music-tool-label">{t('metronome')}</span>
      </button>
      <select
        class="music-count-in"
        aria-label={t('countIn')}
        title={t('countIn')}
        value={String(metronome.countIn)}
        onchange={(event) =>
          setMetronome({
            ...metronome,
            countIn: Number((event.currentTarget as HTMLSelectElement).value) as 0 | 1 | 2,
          })}
      >
        <option value="0">{t('countInOff')}</option>
        <option value="1">{t('countInOne')}</option>
        <option value="2">{t('countInTwo')}</option>
      </select>
      <label class="music-tempo" title={t('tempo')}>
        <span>{t('bpm')}</span>
        <input
          type="number"
          min={BPM_RANGE.min}
          max={BPM_RANGE.max}
          aria-label={t('tempo')}
          value={controller.doc.global.bpm}
          onchange={(event) => setTempo(event.currentTarget as HTMLInputElement)}
        />
      </label>
    </div>
    <div class="music-group" role="group" aria-label={t('marks')}>
      <button
        type="button"
        class="music-tool"
        aria-pressed={panelTab === 'marks'}
        aria-label={t('marks')}
        title={t('marksTooltip')}
        onclick={() => {
          panelTab = panelTab === 'marks' ? 'tracks' : 'marks'
          panelSheet = panelTab === 'marks'
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path d="M3 2.5l10 3.5-10 3.5" /><circle cx="8" cy="13.5" r="1.4" class="filled" /></svg
        >
        <span class="music-tool-label">{t('marks')}</span>
      </button>
    </div>
    <div class="music-group" role="group" aria-label={t('bars')}>
      <button
        type="button"
        class="music-tool"
        title={`${t('addEditChord')} (K)`}
        disabled={!currentBar}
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
      {#if canSuggest}
        <button
          type="button"
          class="music-tool music-suggest"
          aria-pressed={!!suggestion}
          aria-label={t('suggestChords')}
          title={t('suggestChordsTooltip')}
          onclick={() => (suggestion ? (suggestion = null) : suggest())}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"
            ><path
              d="M3 13V6m0 0h3.5M10 13V3m0 0h3M8 1.5l.6 1.4 1.4.6-1.4.6L8 5.5l-.6-1.4L6 3.5l1.4-.6z"
            /></svg
          >
          <span class="music-tool-label">{t('suggestChords')}</span>
        </button>
      {/if}
      <button
        type="button"
        class="music-tool music-transpose-button"
        aria-expanded={!!transposeAt}
        aria-label={t('transpose')}
        title={t('transposeTooltip')}
        disabled={!editable}
        onclick={(event) => {
          const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
          transposeAt = transposeAt ? null : { x: box.left, y: box.bottom }
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path d="M4 13V3m0 0L1.5 5.5M4 3l2.5 2.5M12 3v10m0 0-2.5-2.5M12 13l2.5-2.5" /></svg
        >
        <span class="music-tool-label">{t('transpose')}</span>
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
    <button
      type="button"
      class="music-tool music-shortcuts-button"
      aria-haspopup="dialog"
      aria-expanded={!!shortcutsAt}
      aria-label={t('shortcutsHelp')}
      title={t('shortcutsHelp')}
      onclick={(event) => {
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
        shortcutsAt = shortcutsAt ? null : { x: box.left, y: box.bottom }
      }}>?</button
    >
    <span
      class="music-render-state"
      aria-live="polite"
      data-render-ms={player.lastRender?.ms}
      data-render-full={player.lastRender?.full}
      >{player.rendering ? t('rendering') : player.lastRender ? t('ready') : ''}</span
    >
  </div>

  <div class="music-palette" role="toolbar" aria-label={t('notePalette')}>
    <div class="music-group" role="group" aria-label={t('voice')}>
      {#each [1, 2] as const as v (v)}
        <button
          type="button"
          class="music-tool music-voice"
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
        title={`${t('dot')} (.)`}
        disabled={!editable}
        onclick={toggleDot}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><circle cx="8" cy="8" r="2" class="filled" /></svg
        >
      </button>
      <button
        type="button"
        class="music-tool"
        aria-pressed={!!firstEvent && firstEvent.pitch === null}
        aria-label={t('makeRest')}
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
        title={t('pianoKeyboardTooltip')}
        onclick={togglePiano}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><rect x="1.5" y="3" width="13" height="10" rx="1" /><path
            d="M5.5 3v10M10.5 3v10M4.5 3v5M6.5 3v5M9.5 3v5M11.5 3v5"
          /></svg
        >
      </button>
    </div>
  </div>

  <div class="music-body">
    <!-- the banners lie over the score's top edge: the staff never moves (Editor, New song) -->
    <div class="music-score-area">
      <div class="music-banners">
        {#if notesTracks(controller.doc).length && melodyIsEmpty(controller.doc)}
          <div class="music-banner" role="status">
            <span>{t('emptyMelody')}</span>
            <button type="button" class="music-tool" onclick={() => void onOpenExample()}
              >{t('openExample')}</button
            >
            {#if musicLibrary}
              <a class="music-tool" href={musicLibrary.href} onclick={openMusicLibrary}
                >{t('musicLibrary')}</a
              >
            {/if}
          </div>
        {/if}
        {#if suggestion}
          <div class="music-banner music-suggestion" role="status">
            <span>{t('suggestPreview')}</span>
            <button type="button" class="music-primary" onclick={acceptSuggestion}
              >{t('accept')}</button
            >
            <button type="button" class="music-tool" onclick={() => (suggestion = null)}
              >{t('cancel')}</button
            >
          </div>
        {/if}
      </div>
      <ScoreView
        {controller}
        {player}
        {strings}
        onChord={(section, bar, beat, at) => {
          if (!listening) chord = { section, bar, beat, at }
        }}
        onBarMenu={(section, bar, at) => {
          if (!listening) menu = { section, bar, at }
        }}
        onWrite={(address, pitch) => {
          if (!listening) write(address, pitch)
        }}
        onChordNote={(address, pitch) => {
          if (!listening) run(addChordNote(controller.doc, track(), address, pitch))
        }}
        onMove={(address, steps, pitch) => {
          if (!listening) run(movePitch(controller.doc, track(), address, steps, pitch), [address])
        }}
        voice={inputVoice}
        onVoice={(v) => (inputVoice = v)}
        {inputDur}
        onFailure={(key) => (message = { key })}
        {accompaniment}
        {showTempo}
        previewChords={suggestion?.chords ?? null}
        bars={barsOf(barSelection)}
        {loopBars}
        onBar={selectBars}
        onClear={clearSelection}
        onRename={(title) => apply([{ op: 'set_meta', title }])}
        bind:zoom
        bind:fitted
        onAccompaniment={(track) => {
          if (listening) return
          message = null
          hint = { track }
        }}
        lyricField={lyrics}
      >
        {#snippet lyricInput(spot: { x: number; y: number; size: number })}
          {#if lyrics}
            <LyricsField
              {controller}
              field={lyrics}
              label={lyricLabel(lyrics)}
              x={spot.x}
              y={spot.y}
              size={spot.size}
              {apply}
              onMove={moveLyrics}
            />
          {/if}
        {/snippet}
      </ScoreView>
    </div>
    <Panel
      {controller}
      {strings}
      {apply}
      bind:tab={panelTab}
      bind:sheet={panelSheet}
      {markTarget}
      {runMarks}
      {currentBar}
      {showTempo}
      {onShowTempo}
      say={(next) => (message = next)}
      onLyrics={openLyrics}
    />
  </div>
  {#if piano}
    <PianoKeyboard
      keyInfo={pianoKeyInfo}
      label={t('pianoKeyboard')}
      disabled={!editable}
      onKey={pianoKey}
    />
  {/if}

  <div class="music-status">
    <span
      >{lyrics
        ? lyricLabel(lyrics)
        : first
          ? `${trackName(
              controller.doc.tracks.find((t) => t.id === controller.track)!,
              strings,
            )}: ${describe(first)}`
          : t('hintSelect')}</span
    >
    <!-- the live region is there before its first message (shell.md, Long actions) -->
    <span class="music-live" role="status">
      {#if statusMessage}<span class="music-message" class:music-busy={statusMessage === busy}
          >{t(
            statusMessage.key,
            statusMessage.params,
          )}{#if statusMessage.progress !== undefined}{' '}{percent(
              statusMessage.progress,
            )}{/if}{#if statusMessage.error !== undefined && canCopyEditorError()}
            {@const failed = statusMessage}<button
              type="button"
              class="music-tool"
              onclick={() => copyEditorError(failed.error, 'music')}>{t('copyErrorDetails')}</button
            >{/if}</span
        >
      {:else if hint}
        {@const h = hint}
        <span class="music-hint"
          >{hintText}
          <button type="button" class="music-tool" onclick={() => freeze(h.track)}
            >{t('convertToNotes')}</button
          >
        </span>
      {/if}
    </span>
    {#if busy && onCancel}
      <!-- beside the live region, so the progress it reads is the status alone -->
      <button type="button" class="music-tool music-cancel" onclick={onCancel}>{t('cancel')}</button
      >
    {/if}
    <span class="music-status-end">
      {#if controller.issues.length}
        <!-- a button: keyboard and screen-reader users reach the list (Problems list) -->
        <button
          type="button"
          class="music-issues"
          title={issueText}
          aria-describedby="{uid}-issues"
          aria-haspopup="dialog"
          aria-expanded={!!issuesAt}
          onclick={(event) => {
            const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
            // below the count when there is room, else above it
            issuesAt = issuesAt
              ? null
              : { x: box.left, y: (box.top + box.bottom) / 2, gap: box.height / 2 + 4 }
          }}>{t('issueCount', { count: controller.issues.length })}</button
        >
        <span id="{uid}-issues" hidden>{issueText}</span>
      {/if}
      <span
        >{t(controller.doc.global.key.endsWith('minor') ? 'keyMinor' : 'keyMajor', {
          tonic: controller.doc.global.key.split(' ')[0] ?? '',
        })}</span
      >
      <span>{controller.doc.global.timeSig.join('/')}</span>
      {#await zoomGroup then { default: ZoomGroup }}
        <ZoomGroup
          {zoom}
          min={ZOOM_MIN}
          max={ZOOM_MAX}
          labels={{
            zoom: t('zoomSlider'),
            zoomOut: t('zoomOut'),
            zoomIn: t('zoomIn'),
            zoomLevel: t('zoomLevel'),
            fitPage: t('fitWidthHeight'),
          }}
          tip={(label, keys) => ({ title: keys ? `${label} (${shortcut(keys)})` : label })}
          onZoomTo={(next) => zoomBy(zoomTo(next))}
          onZoomOut={() => zoomBy(zoomStep(zoom, -1))}
          onZoomIn={() => zoomBy(zoomStep(zoom, 1))}
          onFitPage={() => (fitted = true)}
          fit={fitted ? 'page' : null}
          class="music-zoom"
          buttonClass="music-zoom-button"
          pressedClass="pressed"
          sliderClass="music-zoom-slider"
          percentClass="music-zoom-percent"
          fieldClass="music-zoom-percent music-zoom-field"
        />
      {/await}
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

  {#if transposeAt}
    <Transpose
      {strings}
      hasSelection={selected.length > 0 || !!selectedSpans()}
      at={transposeAt}
      onApply={transpose}
      onClose={() => (transposeAt = null)}
    />
  {/if}

  {#if issuesAt}
    <!-- an auto popover: Escape and a press outside close it -->
    <div
      class="music-popover music-issue-list"
      popover="auto"
      role="dialog"
      aria-label={t('issuesList')}
      tabindex="-1"
      use:showPopover
      use:fitOverlay={issuesAt}
      ontoggle={(event) => event.newState === 'closed' && (issuesAt = null)}
    >
      <ul>
        {#each controller.issues as issue, index (index)}
          <li>
            <button type="button" onclick={() => goToIssue(issue)}
              >{formatIssue(issue, controller.doc, strings)}</button
            >
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if shortcutsAt}
    <div
      class="music-popover music-shortcuts"
      popover="auto"
      role="dialog"
      aria-label={t('shortcutsHelp')}
      tabindex="-1"
      use:showPopover
      use:fitOverlay={shortcutsAt}
      ontoggle={(event) => event.newState === 'closed' && (shortcutsAt = null)}
    >
      <ul>
        {#each shortcutRows as row, index (index)}
          <li>{row}</li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if menu}
    {@const m = menu}
    <div
      class="music-menu"
      role="menu"
      tabindex="-1"
      {@attach menuAt(m.at)}
      onkeydown={menuKeydown}
    >
      {#each [['addBarBefore', () => apply( [{ op: 'add_bar', section: m.section, at: m.bar }] )], ['addBarAfter', () => apply( [{ op: 'add_bar', section: m.section, at: m.bar + 1 }] )], ['duplicateBar', () => apply( [{ op: 'duplicate_bar', section: m.section, bar: m.bar }] )], ['deleteBar', () => apply( [{ op: 'delete_bar', section: m.section, bar: m.bar }] )], ['editChord', () => (chord = { section: m.section, bar: m.bar, beat: 1, at: m.at })], ['pasteAsNewBars', () => void pasteFromMenu(m.section, m.bar)]] as const as [key, run] (key)}
        <button
          type="button"
          role="menuitem"
          onclick={() => {
            // the item reads the menu's bar before the menu closes
            run()
            menu = null
          }}>{t(key)}</button
        >
      {/each}
    </div>
  {/if}
</div>
