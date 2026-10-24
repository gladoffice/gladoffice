// SPDX-License-Identifier: Apache-2.0
/**
 * Where the preview's synthesizer finds its data files (docs/spec/music.md, Realism): the
 * same hashed static assets the music editor's render Worker uses, fetched only for the
 * presets a piece uses.
 */
import { loadDataFor, setDataSource } from '@gladoffice/music-core/data'
import type { MusicDoc } from '@gladoffice/music-core'

const DATA = import.meta.glob<string>('../../music-core/models/*', {
  query: '?url',
  import: 'default',
})

let ready = false
/** Loads the data files `doc`'s presets need, setting the source on first use. */
export function loadPreviewData(doc: MusicDoc): Promise<void> {
  if (!ready) {
    ready = true
    setDataSource(async (file) => {
      const url = Object.entries(DATA).find(([path]) => path.endsWith(`/${file}`))?.[1]
      if (!url) throw new Error(`no data file "${file}"`)
      const response = await fetch(await url())
      if (!response.ok) throw new Error(`data file "${file}": HTTP ${response.status}`)
      return new Uint8Array(await response.arrayBuffer())
    })
  }
  return loadDataFor(doc)
}
