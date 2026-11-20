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
    case 'set_bar_notes':
      return setBarNotes(doc, op)
    case 'set_note':
    case 'insert_note':
    case 'delete_note':
    case 'transpose':
    case 'add_tuplet':
    case 'remove_tuplet':
    case 'insert_grace':
    case 'delete_voice':
    case 'set_expression':
    case 'set_bar':
    case 'set_chord':
      return applyNoteOp(doc, op)
    case 'add_bar':
    case 'delete_bar':
    case 'duplicate_bar':
    case 'add_section':
    case 'rename_section':
    case 'duplicate_section':
    case 'delete_section':
    case 'set_form':
    case 'set_global':
    case 'set_track_instrument':
    case 'set_track_mix':
    case 'set_section_mix':
    case 'set_track_pattern':
    case 'set_master':
    case 'set_meta':
    case 'add_track':
    case 'delete_track':
    case 'duplicate_track':
    case 'move_track':
    case 'set_track_name':
    case 'set_track_clef':
    case 'freeze_track':
      return applyStructureOp(doc, op)
    case 'move_notes':
    case 'delete_notes':
    case 'clear_bars':
    case 'paste':
    case 'set_lyric':
    case 'set_lyrics':
    case 'harmonize':
    case 'transpose_piece':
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
  for (let index = 0; index < rawOps.length; index++) {
    const name = String((rawOps[index] as { op?: unknown } | null)?.op ?? '?')
    try {
      const sigs = barSigs(copy)
      summary.push(applyOne(copy, parseOp(rawOps[index])))
      refillChanged(copy, sigs)
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return { failure: { index, op: name, error: err.message, reason: err.reason, ...err.extra } }
    }
  }
  return { doc: copy, summary }
}
