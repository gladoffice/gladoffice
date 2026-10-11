// SPDX-License-Identifier: Apache-2.0
import {
  applyTextOps,
  parseUnifiedDiff,
  TEXT_GUIDE_INTRO,
  textOpCatalogBody,
  type TextFile,
} from '../../../../apps/code/src/agent/text-ops'
// the editor's strict decoder (fatal UTF-8, BOM), bundled from source like text-ops
import { decodeText as decodeBytes } from '../../../platform/src/text'
import { renderGroups, withFingerprint, type OpCatalog } from '../op-catalog'
import { CliError, EXIT } from '../result'

/**
 * Plain text files (source code, Markdown, CSV, config): line-numbered reading
 * and a few edit ops. The ops are the Code & Text agent's catalog
 * (apps/code/src/agent/text-ops.ts); this module adds the UTF-8 file decoding the
 * CLI accepts and the guide's fingerprint. A file that is not valid UTF-8 is
 * refused, never rewritten with replacement characters.
 */

export { applyTextOps, parseUnifiedDiff, type TextFile }

const BOM = '﻿'

export function decodeText(bytes: Uint8Array, file: string): DecodedText {
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
    throw new CliError(EXIT.file, `${file} is UTF-16; only UTF-8 text is supported`, undefined, {
      reason: 'unsupported',
    })
  }
  if (bytes.subarray(0, 8000).includes(0)) {
    throw new CliError(EXIT.file, `${file} looks binary (it contains NUL bytes)`, undefined, {
      reason: 'unsupported',
      suggestion: 'use the matching gladoffice command for documents (docs, sheet, slides, pdf)',
    })
  }
  const decoded = decodeBytes(bytes)
  if (!decoded) {
    throw new CliError(EXIT.file, `${file} is not UTF-8 text`, undefined, {
      reason: 'unsupported',
      suggestion: 'convert it to UTF-8 first (for example with iconv), then edit it',
    })
  }
  const { text, bom } = decoded
  const ends = (text.match(/\r?\n/g) ?? []) as ('\n' | '\r\n')[]
  const crlf = ends.filter((end) => end === '\r\n').length
  const eol = crlf > ends.length - crlf ? '\r\n' : '\n'
  const finalNewline = text.endsWith('\n')
  const body = finalNewline ? text.replace(/\r?\n$/, '') : text
  const lines = body === '' && !finalNewline ? [] : body.split(/\r?\n/)
  return { lines, eol, bom, finalNewline, ...(new Set(ends).size > 1 ? { ends } : {}) }
}

/** A decoded file; `ends` holds each line's own terminator when the file mixes them. */
export interface DecodedText extends TextFile {
  ends?: ('\n' | '\r\n')[]
}

/** How far ahead an unchanged line is looked for between two edits. */
const MATCH_WINDOW = 64

/**
 * The terminator of each line of `file`: an unchanged line of a mixed-ending
 * `original` keeps its own, a new or changed one takes the majority ending.
 * Unchanged lines are the common head and tail, and lines found again in order
 * between them.
 */
function lineEnds(file: TextFile, original?: DecodedText): string[] {
  const ends: string[] = file.lines.map(() => file.eol)
  const own = original?.ends
  if (!own) return ends
  const old = original.lines
  const lines = file.lines
  let head = 0
  while (head < lines.length && head < old.length && lines[head] === old[head]) {
    ends[head] = own[head] ?? file.eol
    head++
  }
  let tail = 0
  while (
    tail < lines.length - head &&
    tail < old.length - head &&
    lines[lines.length - 1 - tail] === old[old.length - 1 - tail]
  ) {
    ends[lines.length - 1 - tail] = own[old.length - 1 - tail] ?? file.eol
    tail++
  }
  for (let i = head, j = head; i < lines.length - tail; i++) {
    const limit = Math.min(old.length - tail, j + MATCH_WINDOW)
    let k = j
    while (k < limit && old[k] !== lines[i]) k++
    if (k === limit) continue
    ends[i] = own[k] ?? file.eol
    j = k + 1
  }
  return ends
}

export function encodeText(file: TextFile, original?: DecodedText): string {
  const ends = lineEnds(file, original)
  const last = file.lines.length - 1
  const body = file.lines
    .map((line, i) => line + (i < last || file.finalNewline ? ends[i] : ''))
    .join('')
  return (file.bom ? BOM : '') + body
}

let cached: OpCatalog | undefined

export function textOpCatalog(): OpCatalog {
  cached ??= withFingerprint(textOpCatalogBody())
  return cached
}

export function textGuideText(): string {
  return [...TEXT_GUIDE_INTRO, '', ...renderGroups(textOpCatalog())].join('\n')
}
