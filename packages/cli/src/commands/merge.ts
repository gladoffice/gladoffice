// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { CommandDef } from '../registry'

export const mergeCommand: CommandDef = {
  name: 'merge',
  summary:
    'Fill {{key}} placeholders in a .docx, .pptx or .xlsx template with values from a JSON object, or mail-merge an array of records.',
  usage:
    'merge <template.docx|pptx|xlsx> --data <json-file|csv-file|inline-json|-> --out <path> [--split] [--labels] [--force] [--on-missing keep|error] [--password <pw>]',
  options: [
    {
      name: 'data',
      value: 'json',
      description:
        'a JSON object of values, or an array of them (one record each): a file path, inline JSON, or "-" for stdin; a .csv or .tsv file is one record per row, every value as written; nested objects flatten to dotted keys (a.b); a docx table row naming an array field ({{items.name}}) repeats once per entry',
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
      name: 'labels',
      description:
        "records: the docx's first table is a sheet of labels; its first cell is written once per record into the cells of its width",
    },
    {
      name: 'force',
      description: 'overwrite an existing output file',
    },
    {
      name: 'on-missing',
      value: 'keep|error',
      description:
        'a placeholder with no value: keep it and write (default), or error (unresolved_placeholder, nothing written)',
    },
    {
      name: 'password',
      value: 'pw',
      description: 'password of an encrypted template (kept in the merged files)',
    },
  ],
  run: async (args, ctx) => {
    const { withInputPassword } = await import('../formats/docx-password')
    const { run } = await import('./merge-run')
    return withInputPassword(args, ctx, () => run(args, ctx), { keep: true })
  },
}
