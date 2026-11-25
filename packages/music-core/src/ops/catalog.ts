// SPDX-License-Identifier: Apache-2.0
// The music op catalog body, its groups and examples, and op parsing (../ops.ts).
import { z } from 'zod'
import {
  didYouMean,
  OpError,
  schemaFieldError,
  signatureOf,
  type JsonSchema,
  type OpCatalogBody,
} from '@gladoffice/platform/op-catalog'
import { OP_SCHEMAS, type MusicOpName, MUSIC_OP_NAMES, type MusicOp } from './schemas'

const GROUPS: { name: string; summary: string; ops: MusicOpName[] }[] = [
  {
    name: 'notes',
    summary:
      'pitches, durations, rests, transposing, moving notes, tuplets, grace notes, voices; bars stay full',
    ops: [
      'set_bar_notes',
      'set_note',
      'insert_note',
      'delete_note',
      'transpose',
      'move_notes',
      'add_tuplet',
      'remove_tuplet',
      'insert_grace',
      'delete_voice',
    ],
  },
  {
    name: 'expression',
    summary: 'dynamics, hairpins, sustain pedal, articulations',
    ops: ['set_expression'],
  },
  {
    name: 'lyrics',
    summary: 'sung syllables per note and verse',
    ops: ['set_lyric', 'set_lyrics'],
  },
  {
    name: 'clipboard',
    summary: 'pasting clipboard payloads, deleting ranges and bars (cut = copy + delete)',
    ops: ['paste', 'delete_notes', 'clear_bars'],
  },
  {
    name: 'harmony',
    summary: 'chord symbols per beat, chords suggested from the melody',
    ops: ['set_chord', 'harmonize'],
  },
  {
    name: 'structure',
    summary: 'key, time and tempo changes, repeats, bars, sections and the form',
    ops: [
      'set_bar',
      'add_bar',
      'delete_bar',
      'duplicate_bar',
      'add_section',
      'rename_section',
      'delete_section',
      'duplicate_section',
      'set_form',
    ],
  },
  {
    name: 'tracks',
    summary:
      'adding, deleting, copying, ordering and renaming tracks; freezing an auto track into notes',
    ops: [
      'add_track',
      'delete_track',
      'duplicate_track',
      'move_track',
      'set_track_name',
      'set_track_clef',
      'freeze_track',
    ],
  },
  {
    name: 'sound',
    summary: 'instruments, mix, accompaniment patterns, master',
    ops: [
      'set_track_instrument',
      'set_track_mix',
      'set_section_mix',
      'set_track_pattern',
      'set_master',
    ],
  },
  {
    name: 'song',
    summary: 'tempo, key, time signature, title, transposing the whole piece',
    ops: ['set_global', 'set_meta', 'transpose_piece'],
  },
]

const EXAMPLES: Partial<Record<MusicOpName, string[]>> = {
  set_bar_notes: [
    '{"op":"set_bar_notes","section":"a","bar":1,"notes":"G4/4;mf B4/4 D5/4 B4/4 | C5/2. r/4 | E5/8;(1 D5/8;1) C5+E5/4~ C5+E5/2 | E5/8;3:2/8 D5/8 C5/8 B4/4 r/2 v2: G4/1"}',
    '{"op":"set_bar_notes","section":"a","bar":3,"track":"melody","voice":2,"notes":"C4/2 G3/2"}',
  ],
  set_note: ['{"op":"set_note","section":"a","bar":1,"note":2,"pitch":"F#5","dur":"8"}'],
  transpose: ['{"op":"transpose","section":"a","steps":2}'],
  add_tuplet: ['{"op":"add_tuplet","section":"a","bar":2,"note":1,"n":3}'],
  set_expression: [
    '{"op":"set_expression","section":"a","bar":1,"note":1,"dyn":"p","hairpin":"cresc"}',
  ],
  set_bar: [
    '{"op":"set_bar","section":"a","bar":1,"timeSig":[3,4],"tempo":72}',
    '{"op":"set_bar","section":"a","bar":4,"repeatEnd":2}',
  ],
  set_chord: ['{"op":"set_chord","section":"a","bar":3,"beat":3,"symbol":"Em7"}'],
  set_track_pattern: ['{"op":"set_track_pattern","track":"kick","section":"a","pattern":null}'],
  set_track_instrument: ['{"op":"set_track_instrument","track":"pad","params":{"attack":1.2}}'],
  set_track_mix: ['{"op":"set_track_mix","track":"pad","gainDb":-12,"pan":-0.5,"reverbSend":0.6}'],
  set_master: ['{"op":"set_master","compression":1,"reverb":{"decay":3,"wet":0.8}}'],
  set_section_mix: [
    '{"op":"set_section_mix","section":"a","track":"kick","mute":true}',
    '{"op":"set_section_mix","section":"a","track":"pad","gainDb":4}',
  ],
  add_track: [
    '{"op":"add_track","role":"bass","name":"Bass line"}',
    '{"op":"add_track","kind":"auto","role":"drums","drum":"snare"}',
  ],
  set_track_name: ['{"op":"set_track_name","track":"melody","name":"Violin I"}'],
  set_track_clef: ['{"op":"set_track_clef","track":"melody","clef":"tenor"}'],
  freeze_track: ['{"op":"freeze_track","track":"arp"}'],
  move_notes: [
    '{"op":"move_notes","section":"a","notes":[{"bar":1,"note":2},{"bar":1,"note":3}],"steps":1}',
  ],
  paste: [
    '{"op":"paste","section":"a","bar":5,"clip":{"format":"gladmusic-clip","version":1,"kind":"notes","events":[{"pitch":"D5","dur":"4"},{"pitch":"E5","dur":"2"}]}}',
  ],
  set_lyrics: ['{"op":"set_lyrics","section":"a","bar":1,"text":"Hel-lo my friend"}'],
  harmonize: ['{"op":"harmonize","section":"a"}'],
  transpose_piece: ['{"op":"transpose_piece","semitones":-2}'],
}

const opSchemaJson = (name: MusicOpName) =>
  z.toJSONSchema(OP_SCHEMAS[name], { io: 'input' }) as JsonSchema

let cached: OpCatalogBody | undefined

/** The music catalog: one entry per op with its JSON schema (the agent's tool schema, the guide). */
export function musicOpCatalogBody(): OpCatalogBody {
  cached ??= {
    domain: 'music',
    groups: GROUPS.map((g) => ({ name: g.name, summary: g.summary, ops: [...g.ops] })),
    ops: GROUPS.flatMap((g) =>
      g.ops.map((op) => {
        const schema = opSchemaJson(op)
        return {
          op,
          group: g.name,
          signature: signatureOf(schema),
          note: OP_SCHEMAS[op].description,
          schema,
          ...(EXAMPLES[op] ? { examples: EXAMPLES[op] } : {}),
        }
      }),
    ),
  }
  return cached
}

export const usageOf = (name: MusicOpName) => `Usage: ${name} ${signatureOf(opSchemaJson(name))}`

export function parseOp(raw: unknown): MusicOp {
  const name = (raw as { op?: unknown } | null)?.op
  if (typeof name !== 'string' || !(name in OP_SCHEMAS)) {
    const guess = typeof name === 'string' ? didYouMean(name, MUSIC_OP_NAMES) : undefined
    throw new OpError(
      `unknown op "${String(name)}". Supported ops: [${MUSIC_OP_NAMES.join(', ')}]`,
      'unknown_op',
      { supported: [...MUSIC_OP_NAMES], ...(guess ? { did_you_mean: guess } : {}) },
    )
  }
  // a misspelt field is named as such, with the closest field (docs/spec/agent-editors.md, Op aliases and unknown fields)
  const entry = musicOpCatalogBody().ops.find((e) => e.op === name)!
  const unknown = schemaFieldError(raw as Record<string, unknown>, entry.schema!, {
    usage: usageOf(name as MusicOpName),
  })
  if (unknown) throw unknown
  const parsed = OP_SCHEMAS[name as MusicOpName].safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!
    throw new OpError(`${issue.path.join('.') || name}: ${issue.message}`, 'op_rejected', {
      usage: usageOf(name as MusicOpName),
    })
  }
  return parsed.data as MusicOp
}

// ── helpers ───────────────────────────────────────────────────────────

export const rejected = (message: string, op: MusicOpName) =>
  new OpError(message, 'op_rejected', { usage: usageOf(op) })
