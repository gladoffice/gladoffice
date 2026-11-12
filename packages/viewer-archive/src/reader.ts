// SPDX-License-Identifier: Apache-2.0
/**
 * The archive as the agent reads it (docs/spec/viewers.md, AI): the listing, and a text
 * entry's content within one read's cap; an oversized or blocked entry is never unpacked.
 * DOM-free; loaded with the first agent call.
 */
import type { ViewerReader } from '@gladoffice/viewer-kit'
import type { Archive } from './archive'

const PARTS = ['entries', 'entry:<path>']

export function archiveReader(archive: Archive): ViewerReader {
  const files = archive.entries.filter((entry) => !entry.dir)
  return {
    async info() {
      return {
        format: archive.format,
        files: files.length,
        folders: archive.entries.length - files.length,
        size: files.reduce((sum, entry) => sum + entry.size, 0),
        parts: PARTS,
      }
    },
    async read({ part = 'entries', limit }) {
      if (part === 'entries')
        return {
          data: archive.entries.map((entry) => ({
            path: entry.path,
            ...(entry.dir ? { folder: true } : { size: entry.size }),
            ...(entry.packed !== undefined ? { packed: entry.packed } : {}),
            ...(entry.modified ? { modified: entry.modified.toISOString() } : {}),
            ...(entry.blocked ? { blocked: true } : {}),
          })),
        }
      if (!part.startsWith('entry:'))
        throw new Error(`Unknown part "${part}"; the parts are ${PARTS.join(', ')}.`)
      const path = part.slice('entry:'.length)
      const entry = files.find((candidate) => candidate.path === path)
      if (!entry) throw new Error(`There is no entry "${path}"; see the entries part.`)
      // its UTF-8 text is at least as long as its bytes: past the cap it is never unpacked
      if (entry.blocked || entry.size > limit)
        throw new Error(
          `The entry "${path}" is too large to read here (${entry.size} bytes, at most ${limit}).`,
        )
      const bytes = await entry.read()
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
