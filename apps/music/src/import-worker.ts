// SPDX-License-Identifier: Apache-2.0
/**
 * Notation conversion off the main thread, for Open and File › Import (import-score.ts), and
 * the check of a long .gladmusic file. A refusal travels as `{ failed }` so its name, limit and
 * path survive the message (the page says them in the UI language).
 */
// first: the song's schemas load zod, which must not probe for code from strings
import '@gladoffice/platform/zod-jitless'
import { MusicFileError, openMusicFile, type ImportResult } from '@gladoffice/music-core'
import { importScore, type OpenedScore, type WorkerAnswer, type WorkerFile } from './import-score'

export async function convert(
  file: WorkerFile,
): Promise<WorkerAnswer<ImportResult | OpenedScore | object>> {
  try {
    const read = await (file.own ? openMusicFile(file.bytes) : importScore(file))
    return file.checkOnly ? {} : read
  } catch (error) {
    const failed = error instanceof Error ? error : new Error(String(error))
    const limit = (failed as Error & { limit?: unknown }).limit
    return {
      failed: {
        name: failed.name,
        message: failed.message,
        ...(typeof limit === 'number' ? { limit } : {}),
        ...(failed instanceof MusicFileError ? { path: failed.path } : {}),
      },
    }
  }
}

addEventListener('message', async (event: MessageEvent<WorkerFile>) => {
  postMessage(await convert(event.data))
})
