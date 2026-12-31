// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { CommandDef } from '../registry'
import { FAIL_ON_OPTION } from '../check'
import { BATCH_OPTIONS } from '../batch'
import { FINGERPRINT_OPTION } from '../fingerprint'

export type ReadWhere = 'formula' | 'error' | 'empty' | 'number' | 'text'
export const READ_WHERE: readonly ReadWhere[] = ['formula', 'error', 'empty', 'number', 'text']

export const sheetCommand: CommandDef = {
  name: 'sheet',
  summary: 'Read or edit an .xlsx with the same write path the app uses.',
  usage: 'sheet <read|apply|check> <file.xlsx> (--cells <file|-> | --ops <file|->) [options]',
  options: [
    FAIL_ON_OPTION,
    { name: 'password', value: 'pw', description: 'password of an encrypted .xlsx (kept on save)' },
    { name: 'sheet', value: 'name', description: 'worksheet (default: the active one)' },
    { name: 'range', value: 'A1:D20', description: 'read: cell range (default: up to 500×100)' },
    { name: 'cols', value: 'A,C,E:G', description: 'read: only these columns of the range' },
    {
      name: 'delimiter',
      value: 'auto|comma|semicolon|tab',
      description: 'read: where a .csv splits (default: auto, found as Sheets finds it)',
    },
    {
      name: 'decimal',
      value: 'auto|point|comma',
      description: "read: a .csv's decimal separator (default: auto, the region's)",
    },
    {
      name: 'max-rows',
      value: 'n',
      description: 'read: stop after n rows; the result says how many rows the range has',
    },
    {
      name: 'where',
      value: 'kind',
      description: `read: only cells of one kind (${READ_WHERE.join(' | ')}) as { ref, value, formula }, no row grid`,
    },
    {
      name: 'texts',
      description: 'read: instead every text, for writeTexts',
    },
    {
      name: 'stats',
      description:
        'read: counts (non-empty, formulas, errors, numbers, text), used range and sheet list instead of the cells',
    },
    {
      name: 'formats',
      description:
        'read: also return cell formats (bold, fill, number format, alignment) by address, column widths and row heights',
    },
    {
      name: 'cells',
      value: 'file',
      description:
        'apply: JSON array of { "cell": "B2", "sheet"?, "value"? | "formula"?, "style"? }; "-" reads stdin',
    },
    {
      name: 'ops',
      value: 'file',
      description:
        'apply: JSON array of workbook DSL ops (the in-app propose_operations vocabulary; `gladoffice guide sheets`); "-" reads stdin',
    },
    { name: 'dry-run', description: 'apply: validate and print the plan without writing' },
    ...BATCH_OPTIONS,
    FINGERPRINT_OPTION,
    { name: 'out', value: 'path', description: 'apply: write here instead of in place' },
    {
      name: 'force',
      description: 'apply: overwrite an existing --out file',
    },
  ],
  run: (args, ctx) => import('./sheet-run').then((m) => m.run(args, ctx)),
}
