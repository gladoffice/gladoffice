// SPDX-License-Identifier: Apache-2.0
import {
  MASTER_RANGES,
  MIX_RANGES,
  REVERB_RANGES,
  paramSpecs,
  type MusicDoc,
  type ParamSpec,
  type Track,
} from './model'
import { clampTo, effectiveParams, fallbackPreset, knownPreset } from './preset-compat'
import type { Params } from './synth/instruments/voice'
import {
  ENGINE_VERSION,
  modelNode,
  presetVoice,
  resolvedVoice,
  voiceProblem,
  type VoiceData,
  type VoiceProblem,
} from './synth/voice-data'

/**
 * The track as it plays: a preset this version does not know (removed, or a newer
 * GladOffice's, kept in the file with its parameters: docs/format/README.md, Names from a
 * growing list) plays as its fallback with the fallback's defaults (format-ops.md, File
 * format › Renamed and removed instruments).
 */
export function playedTrack<T extends Pick<Track, 'instrument'> & Partial<Pick<Track, 'role'>>>(
  track: T,
): T {
  return knownPreset(track.instrument.preset)
    ? track
    : { ...track, instrument: { preset: fallbackPreset(track), params: {} } }
}

/** Whether the song keeps its instrument sounds: a track keeps a voice (music.md, Instrument sounds as data). */
export const keepsSounds = (doc: Pick<MusicDoc, 'tracks'>): boolean =>
  doc.tracks.some((t) => t.instrument.voice)

/**
 * Keeps every track's sound in the song (`keep`), giving each track of a known preset that
 * keeps none its preset's resolved voice, or removes every kept voice.
 */
export function keepSounds(doc: Pick<MusicDoc, 'tracks'>, keep: boolean): void {
  for (const track of doc.tracks) {
    const instrument = track.instrument
    if (!keep) {
      delete instrument.engine
      delete instrument.voice
    } else if (!instrument.voice && knownPreset(instrument.preset)) {
      instrument.engine = ENGINE_VERSION
      instrument.voice = resolvedVoice(instrument.preset)
    }
  }
}

/** Why a track's kept voice does not play, if it keeps one this version cannot play. */
export function keptVoiceProblem(
  track: Pick<Track, 'instrument'>,
): { reason: VoiceProblem; detail: string } | undefined {
  const { voice, engine } = track.instrument
  return voice && engine !== undefined ? voiceProblem(engine, voice) : undefined
}

/**
 * The values a kept voice plays with: the track's, defaults for any it leaves out, each
 * clamped to the voice's range and a model's parameter also to the model's own.
 */
function keptParams(voice: VoiceData, params: Record<string, number>): Params {
  const model = modelNode(voice)
  const out: Params = {}
  if (model) for (const [name, spec] of Object.entries(model.params)) out[name] = spec.default
  for (const [name, spec] of Object.entries(voice.params)) {
    let value = clampTo(Object.hasOwn(params, name) ? params[name]! : spec.default, spec)
    const own = model && Object.hasOwn(model.params, name) ? model.params[name] : undefined
    if (own) value = clampTo(value, own)
    out[name] = value
  }
  return out
}

interface TrackVoice {
  /** the track that plays: the kept voice's as written, else `playedTrack`'s */
  track: Track
  voice: VoiceData
  params: Params
  /** what a render cache tells this voice by: the preset, or the kept voice itself */
  key: string
  /** a percussion voice renders one hit per event */
  drum: boolean
  legato: boolean
  pizzicato: boolean
}

/**
 * The parameters a track's sound takes: its playable kept voice's, else its preset's (none
 * for a preset this version does not know). What the panel shows and `setTrackInstrument`
 * accepts.
 */
export function instrumentSpecs(track: Pick<Track, 'instrument'>): Record<string, ParamSpec> {
  const { preset, voice } = track.instrument
  if (voice && !keptVoiceProblem(track)) return voice.params
  return knownPreset(preset) ? paramSpecs(preset) : {}
}

/** The voice a track plays (`trackVoice`'s), from its instrument alone. */
export const playedVoice = (
  track: Pick<Track, 'instrument'> & Partial<Pick<Track, 'role'>>,
): VoiceData =>
  track.instrument.voice && !keptVoiceProblem(track)
    ? track.instrument.voice
    : presetVoice(playedTrack(track).instrument.preset)

/** Whether a track sings its words (docs/spec/music/singer.md). */
export const sings = (track: Pick<Track, 'instrument'> & Partial<Pick<Track, 'role'>>): boolean =>
  !!modelNode(playedVoice(track))?.sings

/**
 * What a track plays (format-ops.md, File format › Kept instrument sounds): its kept voice
 * when this version can play it, else its preset's (or the preset's fallback's).
 */
export function trackVoice(own: Track): TrackVoice {
  const kept = own.instrument.voice
  if (kept && !keptVoiceProblem(own)) {
    const model = modelNode(kept)
    return {
      track: own,
      voice: kept,
      params: keptParams(kept, own.instrument.params),
      key: `${own.instrument.preset}#${JSON.stringify(kept)}`,
      drum: model ? !!model.drum : kept.pitches === 'once',
      legato: !!model?.legato,
      pizzicato: !!model?.pizzicato,
    }
  }
  const track = playedTrack(own)
  const voice = presetVoice(track.instrument.preset)
  const model = modelNode(voice)
  return {
    track: kept
      ? {
          ...track,
          instrument: { preset: track.instrument.preset, params: track.instrument.params },
        }
      : track,
    voice,
    params: effectiveParams(track),
    key: track.instrument.preset,
    drum: model ? !!model.drum : voice.pitches === 'once',
    legato: !!model?.legato,
    pizzicato: !!model?.pizzicato,
  }
}

/**
 * The score's mix, reverb and master as they play: each value held inside its range, the
 * score itself unchanged (format-ops.md, File format › Renamed and removed instruments).
 * The arranger holds the tempo the same way; instrument parameters `effectiveParams`, a
 * kept voice's `trackVoice`.
 */
export function playedScore(doc: MusicDoc): MusicDoc {
  const { master } = doc
  const reverb = { ...master.reverb }
  for (const [name, range] of Object.entries(REVERB_RANGES))
    reverb[name as keyof typeof reverb] = clampTo(reverb[name as keyof typeof reverb], range)
  return {
    ...doc,
    tracks: doc.tracks.map((track) => ({
      ...track,
      mix: {
        ...track.mix,
        gainDb: clampTo(track.mix.gainDb, MIX_RANGES.gainDb),
        pan: clampTo(track.mix.pan, MIX_RANGES.pan),
        reverbSend: clampTo(track.mix.reverbSend, MIX_RANGES.reverbSend),
      },
    })),
    master: {
      ...master,
      reverb,
      driveDb: clampTo(master.driveDb, MASTER_RANGES.driveDb),
      gainDb: clampTo(master.gainDb, MASTER_RANGES.gainDb),
      ...(master.compression !== undefined
        ? { compression: clampTo(master.compression, MASTER_RANGES.compression) }
        : {}),
    },
  }
}
