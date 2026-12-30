// SPDX-License-Identifier: Apache-2.0
// The data area's headless exports (exports/types.ts): Code & Text's Save As conversions
// (docs/spec/conversions.md, 5) through its own functions (`@gladoffice/code/convert`): the
// same file gives the same bytes. Loaded on first use.
import { decodeImportText } from '@gladoffice/platform/text'
import { decodeCsvBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { convertibleFormat } from '@gladoffice/code/save-formats'
import { ensureDom } from '../dom'
import { readInput } from '../fs'
import { CliError, EXIT } from '../result'
import type { ExportCall, Produced } from './types'

export function readDataText(input: string, bytes = readInput(input)) {
  return decodeImportText(bytes, /\.html?$/i.test(input))?.text ?? decodeCsvBuffer(bytes)
}

export async function produce({ input, from, to }: ExportCall): Promise<Produced> {
  // XML reads through DOMParser
  if (from === 'xml') await ensureDom()
  const { convertText, convertReason } = await import('@gladoffice/code/convert')
  const text = readDataText(input)
  const target = convertibleFormat(`data.${to}`)!
  try {
    const converted = await convertText(text, convertibleFormat(input)!, target)
    return { bytes: new TextEncoder().encode(converted), detail: { from, to: target } }
  } catch (error) {
    // the source does not parse, or the data does not fit the target
    const parse = (error as { code?: string }).code === 'parse'
    throw new CliError(
      parse ? EXIT.file : EXIT.conversion,
      `not converted to ${to.toUpperCase()}: ${convertReason(error)}`,
      undefined,
      { reason: parse ? 'invalid_file' : 'conversion_failed' },
    )
  }
}
