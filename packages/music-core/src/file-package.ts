// SPDX-License-Identifier: Apache-2.0
/**
 * A `.gladmusic` package (reserved for Beta; docs/format/gladmusic.md, Sampled instruments):
 * a ZIP of `score.gladmusic` and a `samples/` folder. This version reads the score alone and
 * says so (`packaged`); the editor opens it read-only. Its own module, so the unzipper loads
 * only when a package is opened (format-ops.md, Kept instrument sounds).
 */
import { unzipSync } from 'fflate'
import { readMusicFile } from './file'
import { MusicFileError } from './file-text'

const SCORE = 'score.gladmusic'
const MAX_SCORE = 64 * 1024 * 1024

/** The package's score through the strict gate; only its `score.gladmusic` entry is inflated. */
export function readMusicPackage(bytes: Uint8Array): ReturnType<typeof readMusicFile> & {
  packaged: true
} {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, {
      filter: (file) => file.name === SCORE && file.originalSize <= MAX_SCORE,
    })
  } catch (error) {
    throw new MusicFileError(`not a readable .gladmusic package (${(error as Error).message})`, '')
  }
  const score = files[SCORE]
  if (!score || score.length > MAX_SCORE)
    throw new MusicFileError(`not a .gladmusic package: it has no ${SCORE}`, '')
  return {
    ...readMusicFile(new TextDecoder('utf-8', { fatal: true }).decode(score)),
    packaged: true,
  }
}
