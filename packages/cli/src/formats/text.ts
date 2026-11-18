// SPDX-License-Identifier: Apache-2.0
import {
  applyTextOps,
  TEXT_GUIDE_INTRO,
  textOpCatalogBody,
  type TextFile,
} from '@gladoffice/code/agent/text-ops'
// the strict UTF-8 and UTF-16 decoder (fatal, BOM), bundled from source like text-ops
import { decodeText as decodeBytes } from '@gladoffice/platform/text'
import { renderGroups, withFingerprint, type OpCatalog } from '../op-catalog'
import { CliError, EXIT } from '../result'

/**
 * Plain text files (source code, Markdown, CSV, config): line-numbered reading
 * and a few edit ops. The ops are the Code & Text agent's catalog
 * (apps/code/src/agent/text-ops.ts); this module adds the UTF-8 file decoding the
 * CLI accepts and the guide's fingerprint. A file that is not valid UTF-8 is
 * refused, never rewritten with replacement characters.
 */

export { applyTextOps }

const BOM = '﻿'

export function decodeText(bytes: Uint8Array, file: string): TextFile {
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
  // the CLI writes UTF-8 only, so it edits UTF-8 only
  if (!decoded || decoded.encoding !== 'utf-8') {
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

export function encodeText(file: TextFile): string {
  const last = file.lines.length - 1
  const body = file.lines
    .map((line, i) => line + (i < last || file.finalNewline ? (file.ends?.[i] ?? file.eol) : ''))
    .join('')
  return (file.bom ? BOM : '') + body
}

let cached: OpCatalog | undefined

export function textOpCatalog(): OpCatalog {
  cached ??= withFingerprint(textOpCatalogBody())
  return cached
}

export function textGuideText(): string {
  const catalog = textOpCatalog()
  const examples = catalog.ops.flatMap((e) => e.examples ?? [])
  return [
    ...TEXT_GUIDE_INTRO,
    '',
    ...renderGroups(catalog),
    ...(examples.length ? ['', 'Examples:', ...examples.map((x) => `  ${x}`)] : []),
  ].join('\n')
}
