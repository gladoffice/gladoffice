// SPDX-License-Identifier: Apache-2.0
// The music op catalog body, its groups and examples, and op parsing (../ops.ts).
import { z } from 'zod'
import {
  closestOp,
  normalizeOp,
  opAliasIndex,
  OpError,
  schemaFieldError,
  signatureOf,
  snakeCase,
  type JsonSchema,
  type OpCatalogBody,
  type OpFailure,
} from '@gladoffice/platform/op-catalog'
import { OP_SCHEMAS, type MusicOpName, MUSIC_OP_NAMES, type MusicOp } from './schemas'

const GROUPS: { name: string; summary: string; ops: MusicOpName[] }[] = [
  {
    name: 'notes',
    summary:
      'pitches, durations, rests, transposing, moving notes, tuplets, grace notes, voices; bars stay full',
    ops: [
      'setBarNotes',
      'setNote',
      'insertNote',
      'deleteNote',
      'transpose',
      'moveNotes',
      'addNotesAt',
      'reshapeNotes',
      'respellNotes',
      'addTuplet',
      'removeTuplet',
      'insertGrace',
      'deleteVoice',
    ],
  },
  {
    name: 'expression',
    summary: 'dynamics, hairpins, sustain pedal, articulations',
    ops: ['setExpression'],
  },
  {
    name: 'lyrics',
    summary: 'sung syllables per note and verse, and lyric versions (languages)',
    ops: [
      'setLyric',
      'setLyrics',
      'addLyricVersion',
      'renameLyricVersion',
      'deleteLyricVersion',
      'selectLyricVersion',
    ],
  },
  {
    name: 'clipboard',
    summary: 'pasting clipboard payloads, deleting ranges and bars (cut = copy + delete)',
    ops: ['paste', 'deleteNotes', 'clearBars', 'transcribeAudio'],
  },
  {
    name: 'harmony',
    summary: 'chord symbols per beat, chords suggested from the melody',
    ops: ['setChord', 'harmonize'],
  },
  {
    name: 'structure',
    summary: 'key, time and tempo changes, repeats, bars, sections and the form',
    ops: [
      'setBar',
      'addBar',
      'deleteBar',
      'duplicateBar',
      'addSection',
      'renameSection',
      'deleteSection',
      'duplicateSection',
      'setForm',
    ],
  },
  {
    name: 'tracks',
    summary:
      'adding, deleting, copying, ordering and renaming tracks; freezing an auto track into notes. Two neighbouring tracks of one preset named "Right hand" and "Left hand" (or "Piano RH" and "Piano LH") are the two staves of one instrument, braced',
    ops: [
      'addTrack',
      'deleteTrack',
      'duplicateTrack',
      'moveTrack',
      'setTrackName',
      'setTrackClef',
      'setTrackTranspose',
      'setTrackTab',
      'freezeTrack',
    ],
  },
  {
    name: 'sound',
    summary: 'instruments, mix, volume and pan over time, accompaniment patterns, master',
    ops: [
      'setTrackInstrument',
      'setTrackMix',
      'setSectionMix',
      'setTrackCurve',
      'setTrackPattern',
      'setAccompanimentStyle',
      'setMaster',
    ],
  },
  {
    name: 'song',
    summary:
      'tempo (written tempos follow), key, time signature, title, transposing the whole piece, doubling or halving note values',
    ops: ['setGlobal', 'setMeta', 'transposePiece', 'stretchRhythm', 'importScore'],
  },
  {
    name: 'reference',
    summary:
      "the song's one reference recording (listened to while writing, never stored in the file): where bar 1 starts in it, its volume and mute, and the tempo heard in it",
    ops: ['setReference', 'clearReference', 'detectTempo'],
  },
]

const EXAMPLES: Partial<Record<MusicOpName, string[]>> = {
  importScore: ['{"op":"importScore","file":"attachment:0"}'],
  transcribeAudio: [
    '{"op":"transcribeAudio","file":"hum.wav","section":"a","bar":1,"track":"melody","toKey":true}',
  ],
  setReference: [
    '{"op":"setReference","name":"take.wav","hash":"f2f81ff677488c9a148f83a5f9787f5e3e655b7b681a030e7a2ade07dd78fcbc","size":144044,"offsetMs":1250,"volume":0.7}',
  ],
  detectTempo: ['{"op":"detectTempo","file":"take.wav"}'],
  setBarNotes: [
    '{"op":"setBarNotes","section":"a","bar":1,"notes":"G4/4;mf B4/4 D5/4 B4/4 | C5/2. r/4 | E5/8;(1 D5/8;1) C5+E5/4~ C5+E5/2 | E5/8;3:2/8 D5/8 C5/8 B4/4 r/2 v2: G4/1"}',
    '{"op":"setBarNotes","section":"a","bar":3,"track":"melody","voice":2,"notes":"C4/2 G3/2"}',
  ],
  setNote: ['{"op":"setNote","section":"a","bar":1,"note":2,"pitch":"F#5","dur":"8"}'],
  transpose: ['{"op":"transpose","section":"a","steps":2}'],
  addTuplet: ['{"op":"addTuplet","section":"a","bar":2,"note":1,"n":3}'],
  setExpression: [
    '{"op":"setExpression","section":"a","bar":1,"note":1,"dyn":"p","hairpin":"cresc"}',
  ],
  setBar: [
    '{"op":"setBar","section":"a","bar":1,"timeSig":[3,4],"tempo":72}',
    '{"op":"setBar","section":"a","bar":4,"repeatEnd":2}',
    '{"op":"setBar","section":"a","bar":7,"ramp":{"bpm":60,"bars":2}}',
  ],
  setChord: ['{"op":"setChord","section":"a","bar":3,"beat":3,"symbol":"Em7"}'],
  addSection: ['{"op":"addSection","name":"Intro","generate":"intro"}'],
  setTrackPattern: ['{"op":"setTrackPattern","track":"kick","section":"a","pattern":null}'],
  setAccompanimentStyle: [
    '{"op":"setAccompanimentStyle","style":"bossa"}',
    '{"op":"setAccompanimentStyle","style":"none"}',
    '{"op":"setAccompanimentStyle","style":"rock","section":"a"}',
  ],
  setTrackInstrument: ['{"op":"setTrackInstrument","track":"pad","params":{"attack":1.2}}'],
  setTrackMix: ['{"op":"setTrackMix","track":"pad","gainDb":-12,"pan":-0.5,"reverbSend":0.6}'],
  setMaster: ['{"op":"setMaster","compression":1,"reverb":{"decay":3,"wet":0.8}}'],
  setSectionMix: [
    '{"op":"setSectionMix","section":"a","track":"kick","mute":true}',
    '{"op":"setSectionMix","section":"a","track":"pad","gainDb":4}',
  ],
  setTrackCurve: [
    '{"op":"setTrackCurve","track":"pad","param":"volume","section":"a","bar":1,"toBar":2,"points":[{"value":-60},{"bar":2,"at":96,"value":0}]}',
    '{"op":"setTrackCurve","track":"pad","param":"pan","section":"a","bar":1,"points":[]}',
  ],
  addTrack: [
    '{"op":"addTrack","role":"bass","name":"Bass line"}',
    '{"op":"addTrack","kind":"auto","role":"drums","drum":"snare"}',
  ],
  setTrackName: ['{"op":"setTrackName","track":"melody","name":"Violin I"}'],
  setTrackClef: [
    '{"op":"setTrackClef","track":"melody","clef":"tenor"}',
    '{"op":"setTrackClef","track":"melody","clef":"bass","section":"a","bar":3}',
  ],
  respellNotes: ['{"op":"respellNotes","section":"a","bar":1,"toBar":4,"track":"melody"}'],
  setTrackTranspose: ['{"op":"setTrackTranspose","track":"melody","semitones":-2}'],
  setTrackTab: ['{"op":"setTrackTab","track":"melody","strings":"guitar","capo":2}'],
  freezeTrack: ['{"op":"freezeTrack","track":"arp"}'],
  moveNotes: [
    '{"op":"moveNotes","section":"a","notes":[{"bar":1,"note":2},{"bar":1,"note":3}],"steps":1}',
  ],
  addNotesAt: [
    '{"op":"addNotesAt","section":"a","notes":[{"bar":1,"at":24,"pitch":"E4","ticks":48}]}',
  ],
  reshapeNotes: [
    '{"op":"reshapeNotes","section":"a","notes":[{"bar":1,"note":1}],"moveTicks":12,"vel":0.8}',
  ],
  paste: [
    '{"op":"paste","section":"a","bar":5,"clip":{"format":"gladmusic-clip","version":1,"kind":"notes","events":[{"pitch":"D5","dur":"4"},{"pitch":"E5","dur":"2"}]}}',
  ],
  setLyrics: ['{"op":"setLyrics","section":"a","bar":1,"text":"Hel-lo my friend"}'],
  addLyricVersion: ['{"op":"addLyricVersion","lang":"de","copyFrom":"en"}'],
  selectLyricVersion: ['{"op":"selectLyricVersion","version":"de"}'],
  harmonize: ['{"op":"harmonize","section":"a"}'],
  transposePiece: ['{"op":"transposePiece","semitones":-2}'],
  stretchRhythm: [
    '{"op":"stretchRhythm","factor":2}',
    '{"op":"stretchRhythm","factor":0.5,"section":"a","bar":1,"toBar":2}',
  ],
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
        const previous = snakeCase(op)
        return {
          op,
          ...(previous === op ? {} : { aliases: [previous] }),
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

/** Only a validated standalone import may ask the host to read a file. */
export function scoreImportFile(ops: unknown[]): string | undefined {
  if (ops.length !== 1) return
  const op = normalizeOp(opAliasIndex(musicOpCatalogBody().ops), ops[0])
  if ((op as { op?: unknown } | null)?.op !== 'importScore') return
  return OP_SCHEMAS.importScore.safeParse(op).data?.file
}

/** A validated standalone op of the ones a host resolves by hearing a recording. */
function standaloneOp<N extends 'transcribeAudio' | 'detectTempo'>(
  ops: unknown[],
  name: N,
): Extract<MusicOp, { op: N }> | undefined {
  if (ops.length !== 1) return
  const op = normalizeOp(opAliasIndex(musicOpCatalogBody().ops), ops[0])
  if ((op as { op?: unknown } | null)?.op !== name) return
  return OP_SCHEMAS[name].safeParse(op).data as Extract<MusicOp, { op: N }> | undefined
}

/** The ops a host resolves from a file, each sent alone, and the file each names. */
const SENT_ALONE: Record<string, string> = {
  importScore: 'a score file',
  transcribeAudio: 'an audio file',
  detectTempo: 'an audio file',
}

/**
 * The refusal of a batch of several ops that holds an op sent alone, naming the first such
 * op, so the editor, the CLI and MCP name the same one (music/hum.md, In the editor's AI panel)
 */
export function sentAloneFailure(ops: unknown[]): OpFailure | undefined {
  if (ops.length < 2) return
  const names = ops.map(
    (op) => (normalizeOp(opAliasIndex(musicOpCatalogBody().ops), op) as { op?: unknown })?.op,
  )
  const index = names.findIndex(
    (name) => typeof name === 'string' && Object.hasOwn(SENT_ALONE, name),
  )
  if (index < 0) return
  const op = names[index] as string
  return { index, op, reason: 'op_rejected', error: `Send ${op} alone with ${SENT_ALONE[op]}.` }
}

/** A validated standalone transcribeAudio op, for the host to read its file and resolve. */
export const audioTranscribeOp = (ops: unknown[]) => standaloneOp(ops, 'transcribeAudio')
/** A validated standalone detectTempo op, for the host to hear its recording and resolve. */
export const tempoDetectOp = (ops: unknown[]) => standaloneOp(ops, 'detectTempo')

export const usageOf = (name: MusicOpName) => `Usage: ${name} ${signatureOf(opSchemaJson(name))}`

export function parseOp(raw: unknown): MusicOp {
  const name = (raw as { op?: unknown } | null)?.op
  if (typeof name !== 'string' || !(name in OP_SCHEMAS)) {
    const guess = typeof name === 'string' ? closestOp(name, MUSIC_OP_NAMES) : undefined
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
