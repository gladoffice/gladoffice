<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { normalizeLang, platformShortcuts, type Params } from '@gladoffice/i18n'
  import { onDestroy, untrack } from 'svelte'
  import {
    BPM_RANGE,
    PRESETS,
    TICKS_PER_WHOLE,
    barEvents,
    deleteSelectionOp,
    durationTicks,
    fittingStyles,
    notesTracks,
    parseClip,
    parseKey,
    pitchName,
    sectionContexts,
    timeVoice,
    voiceEvents,
    type Duration,
    type Issue,
    type AccompanimentStyleId,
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
  import type { AudioFormat } from './audio-encode'
  import ChordEditor from './ChordEditor.svelte'
  import Panel from './Panel.svelte'
  import PianoKeyboard from './PianoKeyboard.svelte'
  import ScoreView from './ScoreView.svelte'
  import ShortcutsButton from '@gladoffice/ui/svelte/ShortcutsButton.svelte'
  /** the shared zoom group and its keys, loaded after the editor's first open (quality.md, Budgets) */
  const zoomGroup = import('@gladoffice/ui/svelte/ZoomGroup.svelte')
  /** the group's late strings (Fit width), loaded with it, never in the first open */
  const zoomLate = import('./late/strings.svelte').then((late) => late.lateText)
  let zoomKeys = $state.raw<Awaited<typeof zoomGroup>>()
  void zoomGroup.then((group) => (zoomKeys = group))
  import { ZOOM_MAX, ZOOM_MIN, isTextField, zoomStep, zoomTo } from './zoom'
  import NotePalette from './NotePalette.svelte'
  import BarMenu, { BAR_MENU_KEYS, besideBarNumber, type BarMenuAt } from './BarMenu.svelte'
  import MusicToolbar from './MusicToolbar.svelte'
  import MusicBanners from './MusicBanners.svelte'
  import NewSongCard from './NewSongCard.svelte'
  import { readMetronome, writeMetronome, type MetronomeSettings } from './metronome'
  import { previewChords, suggestOps, type BarSpan, type ChordPreview } from './suggest'
  import { stretchFollower, stretchOps, stretchedSelection } from './note-values.svelte'
  import { isSilent, melodyIsEmpty } from './starter'
  import { durationKey, formatIssue, trackName } from './names'
  import { fitOverlay, showPopover } from './overlay'
  import {
    barsOf,
    displayBars,
    loopRange,
    scrubTarget,
    selectBar,
    type BarRange,
    type BarSelection,
  } from './loop'
  import { READ_ONLY, sameAddress, type Address, type MusicController } from './controller.svelte'
  import { lyricStart, sungNotes, type LyricField } from './lyrics'
  import { withFirstVersion } from './lyric-versions'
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
    failure = null,
    busy = null,
    newSong = false,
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
    /** a failed import, export or example from the host: shown in the status line */
    failure?: MusicMessage | null
    /** an export or import in progress: the status line shows it until it ends (shell.md, Long actions) */
    busy?: MusicMessage | null
    /** the starter of a new song: the new-song card shows (docs/spec/music/editor.md, New song) */
    newSong?: boolean
  } = $props()
  /** an accompaniment note was clicked: its track ("drums" for the kit) */
  let hint = $state<{ track: string } | null>(null)
  /** Convert to notes: the core `freezeTrack` op (a drum kit freezes every drum track). */
  function freeze(trackId: string): void {
    const tracks =
      trackId === 'drums'
        ? controller.doc.tracks.filter((t) => t.kind === 'auto' && t.role === 'drums')
        : controller.doc.tracks.filter((t) => t.id === trackId)
    if (apply(tracks.map((t) => ({ op: 'freezeTrack', track: t.id })))) hint = null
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
  let newSongCard = $state(untrack(() => newSong))
  /** focus goes back to the score only from the card, never from where the user went */
  function closeNewSong(): void {
    const focused = !!editor.querySelector('.music-new-song')?.contains(document.activeElement)
    newSongCard = false
    if (focused) editor.querySelector<HTMLElement>('.music-score')?.focus({ preventScroll: true })
  }
  function chooseNewSongStyle(style: AccompanimentStyleId | 'none'): void {
    // Pop is the starter's own band: choosing it changes nothing
    if (style !== 'pop') apply([{ op: 'setAccompanimentStyle', style }])
    closeNewSong()
  }
  // the first note written closes the card, as a choice would
  $effect(() => {
    if (newSongCard && !melodyIsEmpty(controller.doc)) untrack(closeNewSong)
  })
  let message = $state<MusicMessage | null>(null)
  const statusMessage = $derived(busy ?? player.error ?? message)
  $effect(() => {
    if (failure) message = failure
  })
  // the newer-version notice goes once the song is saved as this version's file (Save As)
  $effect(() => {
    if (!controller.readOnly && untrack(() => message?.key === controller.notice)) message = null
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
    if (error === READ_ONLY) return { key: controller.notice }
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
  /** one note of a chord selected alone (docs/spec/music/editor.md, Single notes in chords) */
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
  const track = () => controller.track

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
  /** Selected notes become rests (a chord note goes alone); selected bars clear, uncopied. */
  function rest(): void {
    if (!selected.length && barSelection) {
      const spans = selectedSpans() ?? []
      apply(spans.map((span) => deleteSelectionOp({ kind: 'bars', ...span })))
      return
    }
    if (chordPitch !== undefined && first) {
      apply([{ op: 'deleteNote', ...first, track: track(), pitch: chordPitch }])
      return
    }
    const notes = selected.filter((a) => controller.event(a)?.pitch !== null)
    if (notes.length) apply(notes.map((a) => ({ op: 'deleteNote', ...a, track: track() })))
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
    // a copy in a Select's field or open list (.menu-select) is not the score's, as in a select
    const fields = 'input, textarea, .menu-select, [contenteditable], .music-panel, .music-popover'
    if (target !== clipboardTarget && target.closest(fields)) return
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
      op: 'addBar',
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
  /** What the bar menu's rows do here (BarMenu.svelte); `open` is the command search's reveal. */
  const barMenu = {
    apply,
    editChord: (m: BarMenuAt) => (chord = { section: m.section, bar: m.bar, beat: 1, at: m.at }),
    paste: pasteFromMenu,
    open: () => {
      const bar = currentBar ?? { section: controller.doc.sections[0]!.id, bar: 1 }
      menu = { ...bar, at: besideBarNumber(editor) }
    },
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
        'button, input, select, textarea, summary, [contenteditable], [role="button"], [role="menu"], [role="combobox"], [role="listbox"], .music-panel, .music-popover',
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

  /** the score's zoom and whether Fit width (up to 100 %) holds (docs/spec/music.md, Zoom) */
  let zoom = $state(1)
  let fitted = $state(true)
  const zoomBy = (next: number) => {
    fitted = false
    zoom = next
  }
  /**
   * The zoom keys wherever focus is in the editor; never the browser's page zoom. On the
   * window's way down, so no control that keeps its keys on their way up swallows them.
   */
  function zoomKeydown(event: KeyboardEvent): void {
    const action = zoomKeys?.editorZoomKey(event, editor)
    if (!action) return
    event.preventDefault()
    // Ctrl/⌘+0 selects Fit width (up to 100 %); Ctrl/⌘+Alt+0, the others' Fit width, too
    if (action === 'fit' || action === 'fitWidth') fitted = true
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
  function scrubKey(event: KeyboardEvent): void {
    const to = scrubTarget(event.key, player.position(), player.duration)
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
  function editBar(op: 'addBar' | 'duplicateBar' | 'deleteBar'): void {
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
      if (op === 'duplicateBar') return [{ op, section, bar, ...(toBar > bar ? { toBar } : {}) }]
      return Array.from({ length: count }, (_, i) =>
        op === 'addBar' ? { op, section, at: toBar + 1 } : { op, section, bar: toBar - i },
      )
    })
    if (!apply(ops)) return
    const count = head.toBar - head.bar + 1
    const last = displayBars(controller.doc).length - 1
    const from = op === 'deleteBar' ? Math.min(start, last) : start + count
    controller.select(null)
    barSelection = { anchor: from, focus: op === 'deleteBar' ? from : from + count - 1 }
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
    if (!player.playing || player.waiting || !player.front) {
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
  /** the problems list, open above the count (docs/spec/music/editor.md, Problems list) */
  let issuesAt = $state<{ x: number; y: number; gap: number } | null>(null)
  /** the Keyboard shortcuts list, opened from the status bar (editors.md, Keyboard shortcuts button) */
  let shortcutsOpen = $state(false)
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
    window.addEventListener('keydown', key, true)
    const offPress = onPressOutside(
      () => null,
      () => (moreValues = false),
      { selector: '.music-more' },
    )
    return () => {
      window.removeEventListener('keydown', key, true)
      offPress()
    }
  })

  // a press outside the context menu closes it
  $effect(() => {
    if (!menu) return
    return onPressOutside(
      () => null,
      () => (menu = null),
      { selector: '.music-menu' },
    )
  })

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
    if (!apply([{ op: 'setGlobal', bpm }])) field.value = String(controller.doc.global.bpm)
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

  /** Transpose: the whole song (`transposePiece`) or the selection, as one step. */
  let transposeAt = $state<{ x: number; y: number } | null>(null)
  function transpose(scope: 'piece' | 'selection', semitones: number): void {
    transposeAt = null
    if (scope === 'piece') apply([{ op: 'transposePiece', semitones }])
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

  /** Note values ×2 or ×0.5 as one step, selected bars following; the refusal, or null. */
  function stretch(scope: 'piece' | 'selection', factor: 2 | 0.5): string | null {
    const [before, range] = [controller.doc, scope === 'selection' ? barsOf(barSelection) : null]
    const spans = scope === 'selection' ? (selectedSpans() ?? []) : []
    const result = controller.apply(stretchOps(spans, factor))
    if ('failure' in result) return result.failure.error
    ;[message, hint, summary, transposeAt] = [null, null, result.summary, null]
    clearSelection() // selected notes have moved: they are not selected any more
    if (!range) return null
    barSelection = stretchedSelection(range, spans, before, controller.doc)
    pickedBar = displayBars(controller.doc)[range.from] ?? null
    stretched.hold(result.step, barSelection)
    return null
  }
  // svelte-ignore state_referenced_locally
  const stretched = stretchFollower(controller, () => barSelection, clearSelection)

  /** The on-screen piano: a key writes its note at the cursor; Shift adds it to the chord. */
  const PIANO_KEY = 'gladoffice.music.piano'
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

<svelte:window onkeydown={historyKeydown} onkeydowncapture={zoomKeydown} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="gladoffice-music gladoffice-form"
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
  <MusicToolbar
    {controller}
    {player}
    {t}
    {lang}
    {onOpen}
    {onSave}
    {onSaveAs}
    {unsaved}
    {onExport}
    {onImport}
    {audioFormats}
    {onOpenExample}
    {accompaniment}
    {onAccompaniment}
    {musicLibrary}
    {openMusicLibrary}
    bind:hint
    bind:listening
    {looping}
    {now}
    {clock}
    {togglePlay}
    {toggleLoop}
    {seek}
    {scrubKey}
    {metronome}
    {setMetronome}
    {setTempo}
    bind:panelTab
    bind:panelSheet
    {currentBar}
    {openSelectedChord}
    {editBar}
    barMenu={{ keys: BAR_MENU_KEYS, open: barMenu.open }}
    {canSuggest}
    bind:suggestion
    {suggest}
    {editable}
    bind:transposeAt
  />

  <NotePalette
    {controller}
    {t}
    {shortcut}
    {editable}
    {inputVoice}
    {inputDur}
    bind:moreValues
    {first}
    {firstEvent}
    {playOnEntry}
    {piano}
    {track}
    {run}
    {setVoice}
    {pickValue}
    {toggleDot}
    {rest}
    {transposeBy}
    {setPlayOnEntry}
    {togglePiano}
  />

  <div class="music-body">
    <!-- the banners lie over the score's top edge: the staff never moves (Editor, New song) -->
    <div class="music-score-area">
      <MusicBanners
        {strings}
        suggesting={!!suggestion}
        onAccept={acceptSuggestion}
        onCancel={() => (suggestion = null)}
      />
      {#if newSongCard}
        <NewSongCard
          {strings}
          styles={fittingStyles(controller.doc).map((style) => style.id)}
          {musicLibrary}
          onChoose={chooseNewSongStyle}
          onOpenExample={() => {
            closeNewSong()
            void onOpenExample()
          }}
          onMusicLibrary={(event) => {
            if (plainClick(event)) closeNewSong()
            openMusicLibrary(event)
          }}
          onClose={closeNewSong}
        />
      {/if}
      <ScoreView
        {controller}
        {player}
        {strings}
        lang={normalizeLang(lang)}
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
        onRename={(title) => apply([{ op: 'setMeta', title }])}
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
              apply={(ops) => apply(withFirstVersion(controller.doc, ops, lang))}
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
      {lang}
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
          )}{#if statusMessage.progress !== undefined}{` ${percent(
              statusMessage.progress,
            )}`}{/if}{#if statusMessage.error !== undefined && canCopyEditorError()}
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
    <span class="music-status-end" role="group" aria-label={t('scoreView')}>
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
      <!-- the last control before Zoom out (docs/spec/editors.md, Keyboard shortcuts button) -->
      <ShortcutsButton label={t('shortcutsHelp')} onclick={() => (shortcutsOpen = true)} />
      {#await Promise.all([zoomGroup, zoomLate])}
        <!-- its room while it loads: the bar never grows under the score (zoom.css) -->
        <span class="music-zoom-room" aria-hidden="true"></span>
      {:then [{ default: ZoomGroup }, lateText]}
        <!-- Fit width (up to 100 %) is the group's fit toggle; its key is Ctrl/⌘+0 -->
        <ZoomGroup
          {zoom}
          min={ZOOM_MIN}
          max={ZOOM_MAX}
          labels={{
            zoom: t('zoomSlider'),
            zoomOut: t('zoomOut'),
            zoomIn: t('zoomIn'),
            zoomLevel: t('zoomLevel'),
            fitWidth: lateText(lang, 'fitWidthUpTo100'),
          }}
          tip={(label, keys) => ({ title: keys ? `${label} (${shortcut('⌘0')})` : label })}
          onZoomTo={(next) => zoomBy(zoomTo(next))}
          onZoomOut={() => zoomBy(zoomStep(zoom, -1))}
          onZoomIn={() => zoomBy(zoomStep(zoom, 1))}
          onFitWidth={() => (fitted = !fitted)}
          fit={fitted ? 'width' : null}
          class="music-zoom"
          buttonClass="music-zoom-button"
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
          { op: 'setChord', section: c.section, bar: c.bar, beat: c.beat, symbol },
        ])
        return 'failure' in result ? explain(result.failure) : null
      }}
      onClose={closeChord}
    />
  {/if}

  {#if transposeAt}
    <!-- the dialog loads when first opened, never in the first open (quality.md, Budgets) -->
    {#await import('./Transpose.svelte') then { default: Transpose }}
      <Transpose
        {strings}
        {lang}
        hasSelection={selected.length > 0 || !!selectedSpans()}
        at={transposeAt}
        onApply={transpose}
        onStretch={stretch}
        onClose={() => (transposeAt = null)}
      />
    {/await}
  {/if}

  {#if issuesAt}
    <!-- an auto popover: Escape and a press outside close it -->
    <div
      class="music-popover music-list-popover music-issue-list"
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

  {#if shortcutsOpen}
    <!-- the list loads when first opened, never in the first open (quality.md, Budgets) -->
    {#await import('./ShortcutsList.svelte') then { default: ShortcutsList }}
      <ShortcutsList
        title={t('shortcutsHelp')}
        closeLabel={t('close')}
        summary={shortcut(t('keyboardShortcuts'))}
        search={t('searchCommands')}
        {lang}
        onClose={() => (shortcutsOpen = false)}
      />
    {/await}
  {/if}

  {#if menu}
    <BarMenu {menu} env={barMenu} {t} onkeydown={menuKeydown} onclose={() => (menu = null)} />
  {/if}
</div>
