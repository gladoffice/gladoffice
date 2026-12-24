// SPDX-License-Identifier: Apache-2.0
/**
 * The archive as the agent reads it (docs/spec/viewers.md, AI): the listing, and a text
 * entry's content within one read's cap; an oversized or blocked entry is never unpacked.
 * Saves an entry, or every entry as one zip, as Extract downloads them.
 * DOM-free; loaded with the first agent call.
 */
import type { ViewerReader } from '@gladoffice/viewer-kit'
import { modifiedText, type Archive } from './archive'
import { entryFile, officeFile, stem, zipOf } from './extract'

const PARTS = ['entries', 'entry:<path>']
/** Extract of one entry, and Extract all as one zip, as the viewer downloads them */
const SAVES = ['entry:<path>', 'all']

/** `name`: the archive's file name, which names the zip of every entry */
export function archiveReader(archive: Archive, name: string): ViewerReader {
  const files = archive.entries.filter((entry) => !entry.dir)
  const entry = (path: string) => {
    const found = files.find((candidate) => candidate.path === path)
    if (!found) throw new Error(`There is no entry "${path}"; see the entries part.`)
    return found
  }
  return {
    async save(part) {
      if (part === 'all') {
        const { bytes, skipped } = await zipOf(files)
        return {
          file: officeFile(`${stem(name)}.zip`, bytes),
          ...(skipped.length ? { skipped } : {}),
        }
      }
      if (!part.startsWith('entry:'))
        throw new Error(`Unknown part "${part}"; the parts to save are ${SAVES.join(', ')}.`)
      const path = part.slice('entry:'.length)
      const found = entry(path)
      if (found.blocked) throw new Error(`The entry "${path}" cannot be unpacked.`)
      return { file: await entryFile(found) }
    },
    async info() {
      return {
        format: archive.format,
        files: files.length,
        folders: archive.entries.length - files.length,
        size: files.reduce((sum, entry) => sum + entry.size, 0),
        parts: PARTS,
        saves: SAVES,
      }
    },
    async read({ part = 'entries', limit }) {
      if (part === 'entries')
        return {
          data: archive.entries.map((entry) => ({
            path: entry.path,
            ...(entry.dir ? { folder: true } : { size: entry.size }),
            ...(entry.packed !== undefined ? { packed: entry.packed } : {}),
            ...(entry.modified ? { modified: modifiedText(entry) } : {}),
            ...(entry.blocked ? { blocked: true } : {}),
          })),
        }
      if (!part.startsWith('entry:'))
        throw new Error(`Unknown part "${part}"; the parts are ${PARTS.join(', ')}.`)
      const path = part.slice('entry:'.length)
      const found = entry(path)
      // its UTF-8 text is at least as long as its bytes: past the cap it is never unpacked
      if (found.blocked || found.size > limit)
        throw new Error(
          `The entry "${path}" is too large to read here (${found.size} bytes, at most ${limit}).`,
        )
      const bytes = await found.read()
      let text: string
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        text = '\u0000'
      }
      if (text.includes('\u0000')) throw new Error(`The entry "${path}" is not text.`)
      return { text }
    },
  }
}
