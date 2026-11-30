// SPDX-License-Identifier: Apache-2.0
import { MASTER_RANGES, MIX_RANGES, REVERB_RANGES, type MusicDoc, type Track } from './model'
import { clampTo, fallbackPreset, knownPreset } from './preset-compat'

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

/**
 * The score's mix, reverb and master as they play: each value held inside its range, the
 * score itself unchanged (format-ops.md, File format › Renamed and removed instruments).
 * The arranger holds the tempo the same way; instrument parameters `effectiveParams`.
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
