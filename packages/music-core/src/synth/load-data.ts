// SPDX-License-Identifier: Apache-2.0
/**
 * Loading the data files a score needs (docs/spec/music.md, Realism), for the editor's
 * Worker and for Node: every preset a track uses lists its files (`Voice.data`).
 */
import type { MusicDoc } from '../model'
import { playedVoice, sings } from '../played-track'
import { loadSinging, singing } from '../sing/on-use'
import { loadData } from './data'
import { modelNode } from './voice-data'

export {
  dataOf,
  isDataLoaded,
  loadData,
  registerData,
  setDataSource,
  type DataSource,
} from './data'

/** Tracks alone load their voices' files; with its sections and lyrics, also those its words need. */
type Played = Pick<MusicDoc, 'tracks'> & Partial<Pick<MusicDoc, 'sections' | 'lyrics'>>

/**
 * The data files of the voices `doc` plays (its kept voices' models, else its presets'); one that
 * sings needs `loadSinger` first.
 */
export const dataFilesFor = (doc: Played): string[] => [
  ...new Set([
    ...doc.tracks.flatMap((t) => modelNode(playedVoice(t))?.data ?? []),
    ...(doc.tracks.some(sings) ? singing().singFiles(doc) : []),
  ]),
]

/** Loads the singer's code when a track of `doc` sings. */
export async function loadSinger(doc: Pick<MusicDoc, 'tracks'>): Promise<void> {
  if (doc.tracks.some(sings)) await loadSinging()
}

/** Loads the data files of the presets `doc` uses (idempotent: each loads once). */
export async function loadDataFor(doc: Played): Promise<void> {
  await loadSinger(doc)
  await Promise.all(dataFilesFor(doc).map(loadData))
}
