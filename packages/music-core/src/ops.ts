// SPDX-License-Identifier: Apache-2.0
/**
 * The music op catalog (docs/spec/music.md, Op catalog): the only way to change a score.
 * Shared by the editor's UI, its agent and the phase 2 CLI and MCP server. Pure: no DOM,
 * no Node APIs. A batch is atomic; the first rejected op comes back with its index.
 */
import {
  normalizeOps,
  opAliasIndex,
  OpError,
  type OpFailure,
} from '@gladoffice/platform/op-catalog'
import type { ImportResult } from './interchange/report'
import { heldClefs } from './clefs'
import { clone, type Bar, type MusicDoc } from './model'
import { keepSounds, keepsSounds } from './played-track'
import type { MusicOp } from './ops/schemas'
import { musicOpCatalogBody, parseOp, rejected } from './ops/catalog'
import { barSigs, loosePairs, refillChanged } from './ops/helpers'
import { applyNoteOp } from './ops/apply-notes'
import { applyStructureOp } from './ops/apply-structure'
import { applyEditOp } from './ops/apply-edits'
import { applyLyricsOp } from './ops/apply-lyrics'
import { keepClefs } from './ops/keep-clefs'
import { setBarNotes } from './ops/apply-bar-notes'
import { MusicFileError, serializeReadable } from './file'

/**
 * The ops of the piano roll, the MIDI keyboard, the Transpose dialog and respelling, not in
 * Music's first open (editor.md, Late ops): loaded on use, in those parts' chunk. Whoever sends
 * one loads them before; an op sent before is refused, to be sent again.
 */
let lateOps: (typeof import('./ops/late'))['lateOps'] | undefined
export async function loadLateOps(): Promise<void> {
  lateOps ??= (await import('./ops/late')).lateOps
}
const late = (op: string) => {
  if (!lateOps) throw new OpError(`${op} is still loading; send it again.`, 'op_rejected')
  return lateOps
}

/**
 * The bars that are not `asBefore` the batch must still open as a file (format-ops.md,
 * Every op ends with a score that opens). The others are read without their notes, so an edit
 * of a long score stays quick; no op writes a kept voice, so none is read.
 */
function changedBarsOpen(doc: MusicDoc, asBefore: (bar: Bar) => boolean): void {
  let changed = false
  const sections = doc.sections.map((section) => ({
    ...section,
    bars: section.bars.map((bar) => {
      if (asBefore(bar)) return { ...bar, notes: {} }
      changed = true
      return bar
    }),
  }))
  if (!changed) return
  const tracks = doc.tracks.map((track) => ({
    ...track,
    instrument: { preset: track.instrument.preset, params: track.instrument.params },
  }))
  try {
    serializeReadable({ ...doc, sections, tracks })
  } catch (err) {
    if (!(err instanceof MusicFileError)) throw err
    throw new OpError(
      `the result would not open as a score (${err.message}); nothing was changed`,
      'op_rejected',
    )
  }
}
export { MUSIC_OP_NAMES } from './ops/schemas'
export type { MusicOpName, MusicOp } from './ops/schemas'
export {
  audioTranscribeOp,
  musicOpCatalogBody,
  scoreImportFile,
  sentAloneFailure,
  tempoDetectOp,
  usageOf,
} from './ops/catalog'
export { parseDuration, describeDuration, nudgePitch, chordNote } from './ops/helpers'

// ── applying ──────────────────────────────────────────────────────────

function applyOne(
  doc: MusicDoc,
  op: Exclude<MusicOp, { op: 'importScore' | 'transcribeAudio' | 'detectTempo' }>,
): string {
  switch (op.op) {
    case 'setBarNotes':
      return setBarNotes(doc, op)
    case 'setNote':
    case 'insertNote':
    case 'deleteNote':
    case 'transpose':
    case 'addTuplet':
    case 'removeTuplet':
    case 'insertGrace':
    case 'deleteVoice':
    case 'setExpression':
    case 'setBar':
    case 'setChord':
      return applyNoteOp(doc, op)
    case 'addBar':
    case 'deleteBar':
    case 'duplicateBar':
    case 'addSection':
    case 'renameSection':
    case 'duplicateSection':
    case 'deleteSection':
    case 'setForm':
    case 'setGlobal':
    case 'setTrackInstrument':
    case 'setTrackMix':
    case 'setSectionMix':
    case 'setTrackPattern':
    case 'setAccompanimentStyle':
    case 'setMaster':
    case 'setMeta':
    case 'addTrack':
    case 'deleteTrack':
    case 'duplicateTrack':
    case 'moveTrack':
    case 'setTrackName':
    case 'setTrackClef':
    case 'setTrackTranspose':
    case 'setTrackTab':
    case 'freezeTrack':
      return applyStructureOp(doc, op)
    case 'addNotesAt':
    case 'reshapeNotes':
      return late(op.op).applyPlayedOp(doc, op)
    case 'moveNotes':
    case 'deleteNotes':
    case 'clearBars':
    case 'paste':
    case 'harmonize':
    case 'transposePiece':
      return applyEditOp(doc, op)
    case 'respellNotes':
      return late(op.op).respellNotes(doc, op)
    case 'setLyric':
    case 'setLyrics':
    case 'addLyricVersion':
    case 'renameLyricVersion':
    case 'deleteLyricVersion':
    case 'selectLyricVersion':
      return applyLyricsOp(doc, op)
    case 'stretchRhythm':
      return late(op.op).stretchRhythm(doc, op)
    case 'setTrackCurve':
      return late(op.op).setTrackCurve(doc, op)
    case 'setReference': {
      const { op: _op, ...fields } = op
      const { name, hash, size } = { ...doc.reference, ...fields }
      if (name === undefined || hash === undefined || size === undefined)
        throw rejected('the song has no reference yet: give its name, hash and size', op.op)
      doc.reference = {
        offsetMs: 0,
        volume: 1,
        muted: false,
        ...doc.reference,
        ...fields,
        name,
        hash,
        size,
      }
      return 'reference recording'
    }
    case 'clearReference':
      if (!doc.reference) throw rejected('the song has no reference recording', op.op)
      delete doc.reference
      return 'reference recording removed'
  }
}

export type MusicOpsResult =
  | {
      doc: MusicDoc
      summary: string[]
      /** the ids of the tracks an op removed, even when a later op made one with that id */
      retired: string[]
    }
  | { failure: OpFailure }

/** Runs a batch on a copy of `doc`. Atomic: the first rejected op returns its index. */
export function applyMusicOps(
  doc: MusicDoc,
  ops: unknown[],
  imported?: ImportResult,
): MusicOpsResult {
  // another casing or an alias is read as the canonical op (docs/spec/agent-editors.md, Op aliases)
  const rawOps = normalizeOps(opAliasIndex(musicOpCatalogBody().ops), ops)
  const result = runOps(doc, rawOps, ops.length, imported)
  if ('failure' in result) return result
  const edited = withKeptBars(doc, result.doc, result.before)
  // a score an importer made is checked by the importer and by the save
  if (edited !== imported?.doc)
    try {
      const were = new Set(doc.sections.flatMap((s) => s.bars))
      changedBarsOpen(edited, (bar) => were.has(bar))
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      // once more with a read after each op, which refuses the op that broke a bar
      return runOps(doc, rawOps, ops.length, imported, true)
    }
  return { doc: edited, summary: result.summary, retired: result.retired }
}

/**
 * A bar the batch left as it was is the very bar of `doc`: what was worked out from it still
 * holds, and the undo steps of a long score share it (format-ops.md, Op catalog).
 */
function withKeptBars(doc: MusicDoc, result: MusicDoc, before: Map<Bar, string>): MusicDoc {
  // `before` has the copies in the order of the bars they are of
  const copies = [...before.keys()]
  const were = new Map(doc.sections.flatMap((s) => s.bars).map((bar, i) => [copies[i]!, bar]))
  for (const section of result.sections)
    section.bars = section.bars.map((bar) =>
      before.get(bar) === JSON.stringify(bar) ? were.get(bar)! : bar,
    )
  return result
}

/** The batch's ops one by one on a copy; `before`: the copy's bars as they were. */
function runOps(
  doc: MusicDoc,
  rawOps: unknown[],
  sent: number,
  imported?: ImportResult,
  readEach = false,
):
  | { doc: MusicDoc; summary: string[]; retired: string[]; before: Map<Bar, string> }
  | { failure: OpFailure } {
  const before = new Map<Bar, string>()
  const copy = clone({ ...doc, sections: doc.sections.map((s) => ({ ...s, bars: [] as Bar[] })) })
  // the text is needed anyway, and reading it back copies a long score in a third of the time
  doc.sections.forEach(({ bars }, i) => {
    copy.sections[i]!.bars = bars.map((bar) => {
      const text = JSON.stringify(bar)
      const own = JSON.parse(text) as Bar
      before.set(own, text)
      return own
    })
  })
  const summary: string[] = []
  // whether the song keeps its sounds: as before the batch, unless setMaster says otherwise
  let keep = keepsSounds(copy)
  const retired: string[] = []
  for (let index = 0; index < rawOps.length; index++) {
    const name = String((rawOps[index] as { op?: unknown } | null)?.op ?? '?')
    try {
      const op = parseOp(rawOps[index])
      if (op.op === 'importScore') {
        if (sent !== 1 || !imported)
          throw new OpError('Send importScore alone with a score file.', 'op_rejected')
        return {
          doc: imported.doc,
          summary: [
            `Imported ${imported.doc.tracks.length} track(s), ${imported.report.length} import note(s).`,
          ],
          retired: doc.tracks.map((t) => t.id),
          before,
        }
      }
      if (op.op === 'transcribeAudio' || op.op === 'detectTempo')
        throw new OpError(`Send ${op.op} alone with an audio file.`, 'op_rejected')
      const sigs = barSigs(copy)
      const tracks = copy.tracks.map((t) => t.id)
      const clefs = heldClefs(copy)
      const loose = loosePairs(copy)
      const did = [applyOne(copy, op)]
      if (op.op === 'setMaster' && op.keepSounds !== undefined) keep = op.keepSounds
      for (const id of tracks) if (!copy.tracks.some((t) => t.id === id)) retired.push(id)
      // stretched bars are new ones that carry their clefs themselves
      if (op.op !== 'setTrackClef' && op.op !== 'stretchRhythm') keepClefs(copy, clefs, tracks)
      refillChanged(copy, sigs)
      // a two-note tremolo that lost its second note is a plain note of its length, as the
      // MusicXML import reads one; one an op asks for wrongly stays, for the read to refuse
      if (op.op !== 'setExpression')
        for (const [event, where] of loosePairs(copy)) {
          if (loose.has(event)) continue
          delete event.trem
          did.push(`${where} is a plain note now: its two-note tremolo lost the second note`)
        }
      summary.push(did.join('; '))
      if (readEach) changedBarsOpen(copy, (bar) => before.get(bar) === JSON.stringify(bar))
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return { failure: { index, op: name, error: err.message, reason: err.reason, ...err.extra } }
    }
  }
  // a song that keeps its sounds keeps every track's: a new track's, a new preset's (format-ops.md, Op catalog)
  if (keep) keepSounds(copy, true)
  return { doc: copy, summary, retired, before }
}
