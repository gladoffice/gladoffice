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
import { clone, type MusicDoc } from './model'
import { keepSounds, keepsSounds } from './played-track'
import type { MusicOp } from './ops/schemas'
import { musicOpCatalogBody, parseOp } from './ops/catalog'
import { barSigs, refillChanged } from './ops/helpers'
import { applyNoteOp } from './ops/apply-notes'
import { applyStructureOp } from './ops/apply-structure'
import { applyEditOp } from './ops/apply-edits'
import { setBarNotes } from './ops/apply-bar-notes'
export { MUSIC_OP_NAMES } from './ops/schemas'
export type { MusicOpName, MusicOp } from './ops/schemas'
export { musicOpCatalogBody, usageOf } from './ops/catalog'
export { parseDuration, describeDuration, nudgePitch, chordNote } from './ops/helpers'

// ── applying ──────────────────────────────────────────────────────────

function applyOne(doc: MusicDoc, op: MusicOp): string {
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
    case 'setLyric':
    case 'setLyrics':
    case 'harmonize':
    case 'transposePiece':
      return applyEditOp(doc, op)
  }
}

export type MusicOpsResult = { doc: MusicDoc; summary: string[] } | { failure: OpFailure }

/** Runs a batch on a copy of `doc`. Atomic: the first rejected op returns its index. */
export function applyMusicOps(doc: MusicDoc, ops: unknown[]): MusicOpsResult {
  // another casing or an alias is read as the canonical op (docs/spec/agent-editors.md, Op aliases)
  const rawOps = normalizeOps(opAliasIndex(musicOpCatalogBody().ops), ops)
  const copy = clone(doc)
  const summary: string[] = []
  // whether the song keeps its sounds: as before the batch, unless setMaster says otherwise
  let keep = keepsSounds(copy)
  for (let index = 0; index < rawOps.length; index++) {
    const name = String((rawOps[index] as { op?: unknown } | null)?.op ?? '?')
    try {
      const sigs = barSigs(copy)
      const op = parseOp(rawOps[index])
      summary.push(applyOne(copy, op))
      if (op.op === 'setMaster' && op.keepSounds !== undefined) keep = op.keepSounds
      refillChanged(copy, sigs)
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return { failure: { index, op: name, error: err.message, reason: err.reason, ...err.extra } }
    }
  }
  // a song that keeps its sounds keeps every track's: a new track's, a new preset's (format-ops.md, Op catalog)
  if (keep) keepSounds(copy, true)
  return { doc: copy, summary }
}
