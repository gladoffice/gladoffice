// SPDX-License-Identifier: Apache-2.0
/**
 * The music editor's state (docs/spec/music.md, Editor): the score, its history and the
 * selection. Every change goes through `applyMusicOps`; one batch is one history step.
 */
import {
  applyMusicOps,
  notesTracks,
  sectionContexts,
  type VoiceNo,
  type Issue,
  type ImportResult,
  type MusicDoc,
  type NoteEvent,
} from '@gladoffice/music-core'
import { COMPARED, documentEdits } from '@gladoffice/platform/document-edits'
import type { OpFailure } from '@gladoffice/platform/op-catalog'
import { voiceOf } from './entry'
import { scoreIssues } from './score-issues'

/** One event of a notes track: section id, 1-based bar and note. */
export interface Address {
  section: string
  bar: number
  note: number
  voice?: VoiceNo
}
interface Selection {
  anchor: Address
  focus: Address
  /** one pitch of a chord: the single selected event's note under the click (owner, 2026-10-25) */
  pitch?: number
}

interface Step {
  id: number
  before: MusicDoc
  after: MusicDoc
  /** the ids of the tracks the step deleted: their serials are renewed by Undo and Redo too */
  retired: string[]
}

/** A batch kept as one history step. */
interface Applied {
  step: number
  summary: string[]
}

export const sameAddress = (a: Address, b: Address) =>
  a.section === b.section &&
  a.bar === b.bar &&
  a.note === b.note &&
  (a.voice ?? 1) === (b.voice ?? 1)

/** The refusal of an edit to a file of a newer minor version, until Save As. */
export const READ_ONLY =
  'read-only: the file was made by a newer GladOffice; save a copy with Save As to edit it'
/** The refusal of an edit while the file is edited in another window (shell.md). */
export const RECORDING = 'the song is being recorded into: stop the recording first'
const LOCKED_ELSEWHERE = 'read-only: the file is open in another window'

export class MusicController {
  doc = $state.raw<MusicDoc>(undefined as unknown as MusicDoc)
  selection = $state.raw<Selection | null>(null)
  /** the notes track the staff shows */
  track = $state('')
  pianoRoll = $state(false)
  midiKeyboard = $state(false)
  /** a take from the MIDI keyboard runs: its key times need the song as it plays, so every edit waits */
  recording = $state(false)
  /** one more with every other document: a take of the one before is dropped */
  opened = 0
  issues = $derived.by<Issue[]>(() => scoreIssues(this.doc))
  /** bumps on every change, for the views that depend on the score */
  revision = $state(0)
  private undoStack: Step[] = []
  private redoStack: Step[] = []
  private nextStep = 1
  canUndo = $state(false)
  canRedo = $state(false)
  onChange: (doc: MusicDoc) => void = () => {}
  /** Undo or Redo went from one score to the other */
  onStep: (from: MusicDoc, to: MusicDoc) => void = () => {}
  /** The song's changes; the mount gives the ones it tells the shell. */
  edits = documentEdits({ onDirty() {} })
  /**
   * A file of a newer minor version opens read-only until Save As (docs/spec/music/editor.md,
   * Files of a newer version): every edit is refused, the AI's included.
   */
  readOnly = $state(false)
  /**
   * Why it is read-only: a newer file's notice, or a sampled-instruments package's
   * (docs/spec/music.md, Instrument sounds as data).
   */
  notice: 'newerFile' | 'sampledFile' = 'newerFile'
  /**
   * The file is edited in another window (docs/spec/shell.md, Same file in several windows):
   * every edit is refused, Undo and Redo included, until Edit here.
   */
  lockedElsewhere = $state(false)
  /** a melody take not yet in the song, in words: closing the tab would drop it */
  taking = $state<string | null>(null)
  /** keeps the reference recording's stored bytes in step with the song (reference/recording.ts) */
  referenceWatch: { changed(before?: string, after?: string): void; close(): void } | undefined

  /**
   * each track's serial, from a counter that only grows: a deleted track's is retired (in
   * a batch too), so a track made later with its id gets a new one
   */
  private trackSerials = new Map<string, number>()
  private nextTrackSerial = 1

  constructor(doc: MusicDoc) {
    this.doc = doc
    this.track = notesTracks(doc)[0]?.id ?? ''
    this.countTracks(doc)
  }

  /**
   * Where a Record melody take goes (docs/spec/music/hum.md, Insert): the selected note's
   * bar, else the form's first section's first bar, in the staff's track, with that track's
   * serial. Taken when the button is pressed, so nothing done while the dialog loads moves it.
   */
  recordTarget(): { section: string; bar: number; track: string; serial: number | undefined } {
    const focus = this.selection?.focus
    return {
      section: focus?.section ?? this.doc.form[0] ?? this.doc.sections[0]!.id,
      bar: focus?.bar ?? 1,
      track: this.track,
      serial: this.trackSerial(this.track),
    }
  }

  /** The serial of the track with this id now, so a holder can tell it from a later one. */
  trackSerial(id: string): number | undefined {
    return this.trackSerials.get(id)
  }

  private countTracks(doc: MusicDoc): void {
    const ids = new Set(doc.tracks.map((t) => t.id))
    for (const id of [...this.trackSerials.keys()]) if (!ids.has(id)) this.trackSerials.delete(id)
    for (const id of ids)
      if (!this.trackSerials.has(id)) this.trackSerials.set(id, this.nextTrackSerial++)
  }

  /**
   * Apply a batch as one history step: the step id, or the failure. `accept` may refuse
   * the result before it is kept (`{ refused: true }`, nothing changes).
   */
  apply(
    ops: unknown[],
    accept?: undefined,
    imported?: ImportResult,
  ): Applied | { failure: OpFailure }
  apply(
    ops: unknown[],
    accept?: (before: MusicDoc, after: MusicDoc) => boolean,
  ): Applied | { failure: OpFailure } | { refused: true }
  apply(
    ops: unknown[],
    accept?: (before: MusicDoc, after: MusicDoc) => boolean,
    imported?: ImportResult,
  ): Applied | { failure: OpFailure } | { refused: true } {
    if (this.readOnly || this.lockedElsewhere || this.recording)
      return {
        failure: {
          index: 0,
          op: String((ops[0] as { op?: unknown } | undefined)?.op ?? ''),
          error: this.readOnly ? READ_ONLY : this.recording ? RECORDING : LOCKED_ELSEWHERE,
          reason: 'op_rejected',
        },
      }
    const result = applyMusicOps(this.doc, ops, imported)
    if ('failure' in result) return result
    if (accept && !accept(this.doc, result.doc)) return { refused: true }
    const step: Step = {
      id: this.nextStep++,
      before: this.doc,
      after: result.doc,
      retired: result.retired,
    }
    this.undoStack.push(step)
    if (this.undoStack.length > 200) this.undoStack.shift()
    this.redoStack = []
    // a track deleted in the batch is never the one made with its id later in it
    this.retire(step)
    this.set(result.doc)
    return { step: step.id, summary: result.summary }
  }

  /** The ids of the history steps, latest last. */
  latestSteps(count: number): number[] {
    return this.undoStack.slice(-count).map((s) => s.id)
  }

  /** the step Redo would bring back */
  get nextRedo(): number | undefined {
    return this.redoStack.at(-1)?.id
  }

  /** the latest `count` steps become one (docs/spec/ai.md, Hear an AI edit before it is kept) */
  join(count: number): void {
    const steps = this.undoStack.splice(-count)
    const retired = [...new Set(steps.flatMap((s) => s.retired))]
    this.undoStack.push({ ...steps.at(-1)!, before: steps[0]!.before, retired })
  }

  undo(): boolean {
    if (this.lockedElsewhere || this.recording) return false
    const step = this.undoStack.pop()
    if (!step) return false
    this.redoStack.push(step)
    // the track Undo brings back is not the one that held its id since
    this.retire(step)
    this.go(step.before)
    return true
  }

  /** New serials for the tracks a step deleted, whichever way it is taken. */
  private retire(step: Step): void {
    for (const id of step.retired) this.trackSerials.delete(id)
  }

  redo(): boolean {
    if (this.lockedElsewhere || this.recording) return false
    const step = this.redoStack.pop()
    if (!step) return false
    this.undoStack.push(step)
    this.retire(step)
    this.go(step.after)
    return true
  }

  private go(to: MusicDoc): void {
    const from = this.doc
    this.set(to)
    this.onStep(from, to)
  }

  /** Replace the whole score (opening the example), clearing the history. */
  replace(doc: MusicDoc): void {
    this.undoStack = []
    this.redoStack = []
    this.selection = null
    this.pianoRoll = false
    this.midiKeyboard = false
    this.opened++
    this.track = notesTracks(doc)[0]?.id ?? ''
    // another document: none of its tracks is one held before
    this.trackSerials.clear()
    this.set(doc)
  }

  private set(doc: MusicDoc): void {
    const before = this.doc.reference?.hash
    this.doc = doc
    if (before !== doc.reference?.hash) this.referenceWatch?.changed(before, doc.reference?.hash)
    this.countTracks(doc)
    this.canUndo = this.undoStack.length > 0
    this.canRedo = this.redoStack.length > 0
    if (!doc.tracks.some((t) => t.id === this.track && t.kind === 'notes'))
      this.track = notesTracks(doc)[0]?.id ?? ''
    if (!this.track) this.pianoRoll = false
    this.selection = this.selection && this.clamp(this.selection)
    this.revision++
    this.edits.changed(COMPARED)
    this.onChange(doc)
  }

  /** Every event of the shown track, in score order. */
  addresses(voice: VoiceNo = this.selection?.focus.voice ?? 1): Address[] {
    const out: Address[] = []
    for (const section of this.doc.sections) {
      const contexts = sectionContexts(this.doc, section)
      section.bars.forEach((bar, b) => {
        voiceOf(this.doc, bar, this.track, contexts[b]!.ticks, voice).forEach((_, n) =>
          out.push({
            section: section.id,
            bar: b + 1,
            note: n + 1,
            ...(voice !== 1 ? { voice } : {}),
          }),
        )
      })
    }
    return out
  }

  event(address: Address): NoteEvent | undefined {
    const section = this.doc.sections.find((s) => s.id === address.section)
    const bar = section?.bars[address.bar - 1]
    return bar && section
      ? voiceOf(
          this.doc,
          bar,
          this.track,
          sectionContexts(this.doc, section)[address.bar - 1]!.ticks,
          address.voice ?? 1,
        )[address.note - 1]
      : undefined
  }

  /** The selected events, in score order. */
  selected(): Address[] {
    if (!this.selection) return []
    const all = this.addresses()
    const a = all.findIndex((x) => sameAddress(x, this.selection!.anchor))
    const f = all.findIndex((x) => sameAddress(x, this.selection!.focus))
    if (a < 0 || f < 0) return []
    return all.slice(Math.min(a, f), Math.max(a, f) + 1)
  }

  /**
   * Select an event (`extend`: from the anchor to it). `pitch` selects that one note of a
   * chord; it is dropped when the event is not a chord holding it.
   */
  select(address: Address | null, extend = false, pitch?: number): void {
    if (!address) this.selection = null
    else if (
      extend &&
      this.selection &&
      (this.selection.anchor.voice ?? 1) === (address.voice ?? 1)
    )
      this.selection = { anchor: this.selection.anchor, focus: address }
    else this.selection = this.withPitch({ anchor: address, focus: address }, pitch)
  }

  /** The selected chord note, when one note of a chord is selected. */
  get pitch(): number | undefined {
    return this.selection?.pitch
  }

  /** A single event's selection with `pitch` when that event is a chord holding it. */
  private withPitch(selection: Selection, pitch: number | undefined): Selection {
    if (pitch === undefined || !sameAddress(selection.anchor, selection.focus)) return selection
    const event = this.event(selection.focus)
    return event && event.pitch !== null && event.chord?.length
      ? [event.pitch, ...event.chord].includes(pitch)
        ? { ...selection, pitch }
        : selection
      : selection
  }

  /** Move the selection to the previous or next event; `extend` moves only its focus. */
  step(by: -1 | 1, extend = false): void {
    const all = this.addresses()
    const at = this.selection ? all.findIndex((x) => sameAddress(x, this.selection!.focus)) : -1
    const next = all[Math.max(0, Math.min(all.length - 1, at < 0 ? 0 : at + by))]
    if (next) this.select(next, extend && at >= 0)
  }

  /** A selection still inside the score after an edit: clipped to the bar's events. */
  private clamp(selection: Selection): Selection | null {
    const fix = (address: Address): Address | null => {
      const section = this.doc.sections.find((s) => s.id === address.section)
      if (!section) return null
      const bar = Math.min(address.bar, section.bars.length)
      const events = voiceOf(
        this.doc,
        section.bars[bar - 1]!,
        this.track,
        sectionContexts(this.doc, section)[bar - 1]!.ticks,
        address.voice ?? 1,
      )
      return events.length ? { ...address, bar, note: Math.min(address.note, events.length) } : null
    }
    const anchor = fix(selection.anchor)
    const focus = fix(selection.focus)
    return anchor && focus ? this.withPitch({ anchor, focus }, selection.pitch) : null
  }
}
