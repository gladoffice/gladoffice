// SPDX-License-Identifier: Apache-2.0
import {
  applyTextOps,
  parseUnifiedDiff,
  TEXT_GUIDE_INTRO,
  textOpCatalogBody,
  type TextFile,
} from '../../../../apps/code/src/agent/text-ops'
import { renderGroups, withFingerprint, type OpCatalog } from '../op-catalog'
import { CliError, EXIT } from '../result'

/**
 * Plain text files (source code, Markdown, CSV, config): line-numbered reading
 * and a few edit ops. The ops are the Code & Text agent's catalog
 * (apps/code/src/agent/text-ops.ts); this module adds the UTF-8 file decoding the
 * CLI accepts and the guide's fingerprint.
 */

export { applyTextOps, parseUnifiedDiff, type TextFile }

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
  // ignoreBOM keeps the mark in the string, so it can be detected and written back
  let text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
  const bom = text.startsWith(BOM)
  if (bom) text = text.slice(1)
  const crlf = (text.match(/\r\n/g) ?? []).length
  const lf = (text.match(/\n/g) ?? []).length - crlf
  const eol = crlf > lf ? '\r\n' : '\n'
  const finalNewline = text.endsWith('\n')
  const body = finalNewline ? text.replace(/\r?\n$/, '') : text
  return { lines: body === '' && !finalNewline ? [] : body.split(/\r?\n/), eol, bom, finalNewline }
}

export function encodeText(file: TextFile): string {
  const body = file.lines.join(file.eol)
  return (file.bom ? BOM : '') + body + (file.finalNewline && file.lines.length ? file.eol : '')
}

let cached: OpCatalog | undefined

export function textOpCatalog(): OpCatalog {
  cached ??= withFingerprint(textOpCatalogBody())
  return cached
}

export function textGuideText(): string {
  return [...TEXT_GUIDE_INTRO, '', ...renderGroups(textOpCatalog())].join('\n')
}
