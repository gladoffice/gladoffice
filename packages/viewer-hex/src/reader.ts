// SPDX-License-Identifier: Apache-2.0
/**
 * The file as the agent reads it (docs/spec/viewers.md, AI): its size and the type its
 * first bytes name, and a hex dump window from a byte offset, as many rows as one read
 * holds. DOM-free; loaded with the first agent call.
 */
import { sniffMagic } from '@gladoffice/platform/magic'
import type { ViewerReader } from '@gladoffice/viewer-kit'
import { type Bytes, row, rowCount } from './dump'

const PARTS = ['info', 'bytes:<offset>']

/** `file`: as it opened, which names its type; `bytes`: as it is now */
export function hexReader(file: Uint8Array, bytes: Bytes = file): ViewerReader {
  const info = { size: bytes.length, type: sniffMagic(file)?.label ?? 'unknown' }
  return {
    async info() {
      return { ...info, parts: PARTS }
    },
    async read({ part = 'info', limit }) {
      if (part === 'info') return { data: info }
      const offset = /^bytes:(\d+)$/.exec(part)?.[1]
      if (offset === undefined)
        throw new Error(`Unknown part "${part}"; the parts are ${PARTS.join(', ')}.`)
      if (Number(offset) >= bytes.length)
        throw new Error(`Offset ${offset} is past the end of the file (${bytes.length} bytes).`)
      const lines: string[] = []
      let used = 0
      let index = Math.floor(Number(offset) / 16)
      for (; index < rowCount(bytes.length); index++) {
        const { offset: at, hex, ascii } = row(bytes, index)
        const line = `${at}  ${hex}  |${ascii}|`
        // room is kept for the line that says where the rest starts
        if (used + line.length + 1 > limit - 40) break
        lines.push(line)
        used += line.length + 1
      }
      const more = index * 16 < bytes.length ? `\n… more: bytes:${index * 16}` : ''
      return { text: lines.join('\n') + more }
    },
  }
}
