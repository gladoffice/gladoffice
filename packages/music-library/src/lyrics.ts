// SPDX-License-Identifier: Apache-2.0
/**
 * A library song opens with its words in the interface language (docs/spec/music-library.md,
 * Lyrics in the interface language): the song keeps all its lyric versions in its file, and
 * the version in that language becomes the default the score shows. Loaded only for a song
 * with lyric versions.
 */
import { lyricVersionFor, openMusicFile, writeMusicText } from '@gladoffice/music-core'

/**
 * The `.gladmusic` text with its lyric version in `lang` as the default; the text as it is
 * when it has none in that language, when it is already the default, when the file is of a
 * newer minor version (rewriting it would drop what this version cannot read) or does not
 * read. A song that keeps its sounds loads their check first (`openMusicFile`).
 */
export async function withLyricsIn(text: string, lang: string): Promise<string> {
  try {
    const { doc, newer } = await openMusicFile(text)
    const id = lyricVersionFor(doc, lang)
    if (newer || !doc.lyrics || !id || id === doc.lyrics.default) return text
    doc.lyrics.default = id
    return writeMusicText(doc)
  } catch {
    return text
  }
}
