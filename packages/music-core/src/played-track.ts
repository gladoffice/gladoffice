// SPDX-License-Identifier: Apache-2.0
import { PRESETS, type Track } from './model'

/**
 * The track as it plays: a preset this version does not know (a newer GladOffice's, kept in
 * the file with its parameters: docs/format/README.md, Names from a growing list) plays as
 * the piano with its own defaults.
 */
export function playedTrack<T extends Pick<Track, 'instrument'>>(track: T): T {
  return track.instrument.preset in PRESETS
    ? track
    : { ...track, instrument: { preset: 'piano', params: {} } }
}
