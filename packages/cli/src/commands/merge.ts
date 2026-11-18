// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { CommandDef } from '../registry'

export const mergeCommand: CommandDef = {
  name: 'merge',
  summary:
    'Fill {{key}} placeholders in a .docx, .pptx or .xlsx template with values from a JSON object, or mail-merge an array of records.',
  usage:
    'merge <template.docx|pptx|xlsx> --data <json-file|inline-json|-> --out <path> [--split] [--force] [--strict]',
  options: [
    {
      name: 'data',
      value: 'json',
      description:
        'a JSON object of values, or an array of them (one record each): a file path, inline JSON, or "-" for stdin; nested objects flatten to dotted keys (a.b); a docx table row naming an array field ({{items.name}}) repeats once per entry',
    },
    {
      name: 'out',
      value: 'path',
      description:
        'output file (required); with --split a name pattern: {n} is the record number, {{key}} a field of the record',
    },
    {
      name: 'split',
      description:
        'records: one file per record (any format) instead of one docx with a section per record',
    },
    {
      name: 'force',
      description: 'overwrite an existing output file, or write while GladOffice has the file open',
    },
    {
      name: 'strict',
      description:
        'fail (exit 1, error unresolved_placeholder) instead of writing when a placeholder has no value',
    },
  ],
  run: (args, ctx) => import('./merge-run').then((m) => m.run(args, ctx)),
}
