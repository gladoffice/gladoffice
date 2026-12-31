// SPDX-License-Identifier: Apache-2.0
// `convert <csv|xlsx> --to glad`: a sheet's columns of numbers as chart slides
// (docs/spec/conversions.md, 13).
import { basename, extname } from 'node:path'
import { tableDeck } from '@gladoffice/artboard/agent/table-deck'
import { parseCsv } from '@gladoffice/platform/table-records'
import { flagString, type ParsedArgs } from '../args'
import { readDataText } from '../exports/data'
import type { Produced } from '../exports/types'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'
import { serializeDesign } from './design'
import { sheetToCsv } from './xlsx-csv'

export async function tableDesign(
  input: string,
  csv: boolean,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<Produced> {
  if (flagString(args, 'template') !== undefined)
    throw new CliError(EXIT.usage, '--template takes a document, not a table', undefined, {
      reason: 'invalid_argument',
      suggestion: 'leave it out, then choose a design in Slides or with `design apply`',
    })
  const { text, warnings, ...detail } = csv
    ? { text: readDataText(input), warnings: [] }
    : await sheetToCsv(input, { sheet: flagString(args, 'sheet'), format: 'csv' })
  for (const warning of warnings ?? []) ctx.warn(warning)
  const doc = tableDeck(parseCsv(text), basename(input, extname(input)))
  if (!doc)
    throw new CliError(
      EXIT.conversion,
      'the table has no column of numbers under a row of names',
      undefined,
      { reason: 'conversion_failed' },
    )
  return { bytes: await serializeDesign(doc), detail: { ...detail, slides: doc.pages.length } }
}
