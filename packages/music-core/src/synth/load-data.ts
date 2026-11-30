// SPDX-License-Identifier: Apache-2.0
/**
 * Loading the data files a score needs (docs/spec/music.md, Realism), for the editor's
 * Worker and for Node: every preset a track uses lists its files (`Voice.data`).
 */
import type { MusicDoc } from '../model'
import { trackVoice } from '../played-track'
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

/** The data files of the voices `doc` plays (its kept voices' models, else its presets'). */
export const dataFilesFor = (doc: Pick<MusicDoc, 'tracks'>): string[] => [
  ...new Set(doc.tracks.flatMap((t) => modelNode(trackVoice(t).voice)?.data ?? [])),
]

/** Loads the data files of the presets `doc` uses (idempotent: each loads once). */
export async function loadDataFor(doc: Pick<MusicDoc, 'tracks'>): Promise<void> {
  await Promise.all(dataFilesFor(doc).map(loadData))
}
