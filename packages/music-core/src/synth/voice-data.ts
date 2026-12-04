// SPDX-License-Identifier: Apache-2.0
/**
 * Instrument sounds as data (docs/spec/music.md, Instrument sounds as data): the voice
 * description a track may keep in its file, engine 1's node vocabulary with each field's
 * bounds, every preset's voice and whether this version can play a kept one. Pure data: the
 * interpreter is voice-render.ts, the strict check of a kept voice voice-check.ts (loaded on
 * use).
 */
import type { InstrumentPreset, ParamSpec } from '../model'
import { CLASSIC_KEYS } from './instruments'
import { VOICES } from './instruments/index'
import type { Voice } from './instruments/voice'
import { CORE_VOICES } from './core-voices'

/** The voice engine this version plays and writes (docs/format/gladmusic.md, Kept instrument sounds). */
export const ENGINE_VERSION = 1

/** A node's number: a constant or one of the voice's parameters. */
export type VoiceValue = number | { param: string }
interface VoiceNode {
  id: string
  type: string
  in?: string | string[]
  [field: string]: unknown
}
interface VoiceSeconds {
  hold?: number
  plus?: VoiceValue
  ring?: number
  per?: VoiceValue
}
export interface VoiceData {
  params: Record<string, ParamSpec>
  pitches?: 'each' | 'chord' | 'once'
  seconds?: VoiceSeconds
  nodes: VoiceNode[]
}

/** A field's bounds and default; `fixed`: a plain number, never a parameter. */
interface Field {
  min: number
  max: number
  default?: number
  fixed?: true
}
const f = (min: number, max: number, def?: number, fixed?: true): Field => ({
  min,
  max,
  ...(def !== undefined ? { default: def } : {}),
  ...(fixed ? { fixed } : {}),
})

/** Engine 1's node types: sources have no `in`; `mix` takes a list (docs/format/gladmusic.md). */
export const NODE_TYPES: Record<string, { source: boolean; fields: Record<string, Field> }> = {
  partials: { source: true, fields: { count: f(1, 64), slope: f(0, 100), rolloff: f(0, 8, 1) } },
  table: {
    source: true,
    fields: { count: f(1, 64), rolloff: f(0, 8), unison: f(1, 16), detune: f(0, 100) },
  },
  saw: { source: true, fields: { unison: f(1, 16), detune: f(0, 100) } },
  pulse: {
    source: true,
    fields: { width: f(0.01, 0.99), vibratoDepth: f(0, 1200), vibratoRate: f(0, 50) },
  },
  sine: { source: true, fields: { ratio: f(0.125, 32), gain: f(0, 16, 1), fall: f(0, 1000, 0) } },
  sweep: {
    source: true,
    fields: { freq: f(0, 20000), sweep: f(0, 20000), sweepDecay: f(0, 1000) },
  },
  partial: { source: true, fields: { freq: f(0, 20000), gain: f(0, 16), decay: f(0, 1000) } },
  noise: { source: true, fields: { diff: f(0, 2, undefined, true), gain: f(0, 16, 1) } },
  envelope: {
    source: false,
    fields: {
      attack: f(0, 30),
      hold: f(0, 4, 1, true),
      release: f(0, 30),
      decay: f(0, 1000, 0),
    },
  },
  decay: { source: false, fields: { rate: f(0, 1000), gain: f(0, 16, 1) } },
  lowpass: { source: false, fields: { cutoff: f(1, 24000) } },
  gain: { source: false, fields: { gain: f(0, 16) } },
  mix: { source: false, fields: {} },
}

export const MODEL_PREFIX = 'model:'

/** The ids a node reads. */
export const inputsOf = (node: { in?: unknown }): string[] =>
  node.in === undefined ? [] : Array.isArray(node.in) ? (node.in as string[]) : [node.in as string]

/**
 * How many nodes' samples live while each node runs: its own and every earlier one a later
 * node still reads (the engine drops a node's samples after their last reader).
 */
export function liveBuffers(nodes: readonly { id: string; in?: unknown }[]): number[] {
  const lastUse = new Map<string, number>()
  nodes.forEach((node, i) => {
    for (const id of inputsOf(node)) lastUse.set(id, i)
  })
  let live = 0
  return nodes.map((node, i) => {
    live++
    const peak = live
    for (const id of new Set(inputsOf(node))) if (lastUse.get(id) === i) live--
    return peak
  })
}

/** One note's samples at most: 2^25 over the most buffers its voice needs at once (music.md). */
export const NOTE_SAMPLE_BUDGET = 2 ** 25

/** The built-in model a `model:NAME` node names (the presets other than the core graphs). */
export function modelOf(name: string): Voice | undefined {
  const own = <T>(table: Record<string, T>) =>
    Object.hasOwn(table, name) ? table[name] : undefined
  return own(CLASSIC_KEYS as Record<string, Voice>) ?? own(VOICES as Record<string, Voice>)
}

/** The model node of a voice, if any (at most one). */
export const modelNode = (voice: VoiceData): Voice | undefined => {
  const node = voice.nodes.find((n) => n.type.startsWith(MODEL_PREFIX))
  return node && modelOf(node.type.slice(MODEL_PREFIX.length))
}

const presetVoices = new Map<string, VoiceData>()

/**
 * The preset's voice as data: a core graph, or a `model:` node with the model's parameter
 * specs (the same objects the preset table holds: one definition).
 */
export function presetVoice(preset: InstrumentPreset): VoiceData {
  let voice = presetVoices.get(preset)
  if (!voice) {
    const core = (CORE_VOICES as Record<string, VoiceData>)[preset]
    const model = modelOf(preset)
    if (core) voice = core
    else if (model)
      voice = { params: model.params, nodes: [{ id: 'out', type: `${MODEL_PREFIX}${preset}` }] }
    else throw new Error(`no voice for preset "${preset}"`)
    presetVoices.set(preset, voice)
  }
  return voice
}

/** A kept voice's own copy, as a file holds it. */
export const resolvedVoice = (preset: InstrumentPreset): VoiceData =>
  structuredClone(presetVoice(preset))

export type VoiceProblem = 'sampler' | 'node' | 'engine'
/** Whether this version plays a (valid) kept voice: undefined when it can, else why not. */
export function voiceProblem(
  engine: number,
  voice: VoiceData,
): { reason: VoiceProblem; detail: string } | undefined {
  if (engine > ENGINE_VERSION) return { reason: 'engine', detail: String(engine) }
  for (const node of voice.nodes) {
    if (node.type === 'sampler') return { reason: 'sampler', detail: node.type }
    if (!known(node.type)) return { reason: 'node', detail: node.type }
  }
  return undefined
}

const known = (type: string) =>
  Object.hasOwn(NODE_TYPES, type) ||
  (type.startsWith(MODEL_PREFIX) && !!modelOf(type.slice(MODEL_PREFIX.length)))
