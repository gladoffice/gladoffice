// SPDX-License-Identifier: Apache-2.0
import type { Track } from './model'
import { fallbackPreset, knownPreset } from './preset-compat'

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
