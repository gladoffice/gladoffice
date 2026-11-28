// SPDX-License-Identifier: Apache-2.0
/**
 * Loading the data files a score needs (docs/spec/music.md, Realism), for the editor's
 * Worker and for Node: every preset a track uses lists its files (`Voice.data`).
 */
import type { MusicDoc } from '../model'
import { playedTrack } from '../played-track'
import { loadData } from './data'
import { CLASSIC_KEYS } from './instruments'
import type { Voice } from './instruments/voice'
import { voiceOf } from './instruments/index'

export {
  dataOf,
  isDataLoaded,
  loadData,
  registerData,
  setDataSource,
  type DataSource,
} from './data'

/** The data files of the presets `doc` uses. */
export const dataFilesFor = (doc: Pick<MusicDoc, 'tracks'>): string[] => [
  ...new Set(
    doc.tracks
      .map(playedTrack)
      .flatMap(
        (t) =>
          (
            (CLASSIC_KEYS as Record<string, Voice>)[t.instrument.preset] ??
            voiceOf(t.instrument.preset)
          )?.data ?? [],
      ),
  ),
]

/** Loads the data files of the presets `doc` uses (idempotent: each loads once). */
export async function loadDataFor(doc: Pick<MusicDoc, 'tracks'>): Promise<void> {
  await Promise.all(dataFilesFor(doc).map(loadData))
}
