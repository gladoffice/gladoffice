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
import { clone, type MusicDoc } from './model'
import { keepSounds, keepsSounds } from './played-track'
import type { MusicOp } from './ops/schemas'
import { musicOpCatalogBody, parseOp, rejected } from './ops/catalog'
import { barSigs, refillChanged } from './ops/helpers'
import { applyNoteOp } from './ops/apply-notes'
import { applyStructureOp } from './ops/apply-structure'
import { applyEditOp } from './ops/apply-edits'
import { applyLyricsOp } from './ops/apply-lyrics'
import { setBarNotes } from './ops/apply-bar-notes'
import { loadVoiceCheck, MusicFileError, serializeReadable } from './file'

/**
 * The stretchRhythm engine, not in Music's first open (editor.md, Transpose): loaded on use,
 * in the Transpose dialog's chunk. The dialog, the AI panel and the command line load it
 * before they send the op; an op sent before is refused, to be sent again. The check of kept
 * voices loads with it: the stretched score is read back, and a song whose sounds were kept
 * in this session never loaded it on open.
 */
let stretchRhythm: (typeof import('./ops/stretch'))['stretchRhythm'] | undefined
export async function loadStretchRhythm(): Promise<void> {
  // a song without kept sounds stretches when the check cannot load (one with them is refused)
  const [stretch] = await Promise.all([import('./ops/stretch'), loadVoiceCheck().catch(() => {})])
  stretchRhythm ??= stretch.stretchRhythm
}

/** The score must still open as a file (format-ops.md, Song ops › stretchRhythm). */
function scoreOpens(doc: MusicDoc): void {
  try {
    serializeReadable(doc)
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
    case 'freezeTrack':
      return applyStructureOp(doc, op)
    case 'moveNotes':
    case 'deleteNotes':
    case 'clearBars':
    case 'paste':
    case 'harmonize':
    case 'transposePiece':
      return applyEditOp(doc, op)
    case 'setLyric':
    case 'setLyrics':
    case 'addLyricVersion':
    case 'renameLyricVersion':
    case 'deleteLyricVersion':
    case 'selectLyricVersion':
      return applyLyricsOp(doc, op)
    case 'stretchRhythm':
      if (!stretchRhythm)
        throw new OpError('stretchRhythm is still loading; send it again.', 'op_rejected')
      return stretchRhythm(doc, op)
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
  const done = { doc: result.doc, summary: result.summary, retired: result.retired }
  if (!result.stretches.length) return done
  // a batch with stretchRhythm must leave a score that opens, read once at its end
  // (format-ops.md, Song ops › stretchRhythm); else the stretch after which it no longer
  // opens is refused (only on that rare path is each stretch's result read)
  const opens = (score: MusicDoc) => {
    try {
      scoreOpens(score)
      return null
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return err
    }
  }
  const error = opens(result.doc)
  if (!error) return done
  // the blamed stretch's own error, which names the bar it broke
  let said = error
  const blamed =
    result.stretches.find((at) => {
      const prefix = runOps(doc, rawOps.slice(0, at + 1), ops.length, imported)
      const broken = 'doc' in prefix ? opens(prefix.doc) : null
      if (broken) said = broken
      return broken !== null
    }) ?? result.stretches.at(-1)!
  return {
    failure: { index: blamed, op: 'stretchRhythm', error: said.message, reason: said.reason },
  }
}

/** The batch's ops one by one on a copy; where each stretchRhythm was, for the file check. */
function runOps(
  doc: MusicDoc,
  rawOps: unknown[],
  sent: number,
  imported?: ImportResult,
): (MusicOpsResult & { stretches: number[] }) | { failure: OpFailure } {
  const copy = clone(doc)
  const summary: string[] = []
  // whether the song keeps its sounds: as before the batch, unless setMaster says otherwise
  let keep = keepsSounds(copy)
  const retired: string[] = []
  const stretches: number[] = []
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
          stretches,
        }
      }
      if (op.op === 'transcribeAudio' || op.op === 'detectTempo')
        throw new OpError(`Send ${op.op} alone with an audio file.`, 'op_rejected')
      const sigs = barSigs(copy)
      const tracks = copy.tracks.map((t) => t.id)
      summary.push(applyOne(copy, op))
      if (op.op === 'setMaster' && op.keepSounds !== undefined) keep = op.keepSounds
      for (const id of tracks) if (!copy.tracks.some((t) => t.id === id)) retired.push(id)
      refillChanged(copy, sigs)
      if (op.op === 'stretchRhythm') stretches.push(index)
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return { failure: { index, op: name, error: err.message, reason: err.reason, ...err.extra } }
    }
  }
  // a song that keeps its sounds keeps every track's: a new track's, a new preset's (format-ops.md, Op catalog)
  if (keep) keepSounds(copy, true)
  return { doc: copy, summary, retired, stretches }
}
