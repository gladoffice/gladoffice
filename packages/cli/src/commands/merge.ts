// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { CommandDef } from '../registry'

export const mergeCommand: CommandDef = {
  name: 'merge',
  summary:
    'Fill {{key}} placeholders in a .docx, .pptx or .xlsx template with values from a JSON object.',
  usage:
    'merge <template.docx|pptx|xlsx> --data <json-file|inline-json|-> --out <path> [--force] [--strict]',
  options: [
    {
      name: 'data',
      value: 'json',
      description:
        'a JSON object of values: a file path, inline JSON, or "-" for stdin; nested objects flatten to dotted keys (a.b), arrays are not expanded',
    },
    { name: 'out', value: 'path', description: 'output file (required)' },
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
