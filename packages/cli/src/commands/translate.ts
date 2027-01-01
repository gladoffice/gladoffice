// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'

export const translateCommand: CommandDef = {
  name: 'translate',
  summary:
    'Translate a document, workbook, presentation or design into another language on this device (Bergamot), its formatting kept, as a copy.',
  usage:
    'translate <file.docx|xlsx|xlsm|pptx|glad> --to <language> [--from <language>] [--out <file>] [--force]',
  options: [
    { name: 'to', value: 'code', description: 'the language to translate into, such as fr' },
    {
      name: 'from',
      value: 'code',
      description: "the file's language (default: found in its text)",
    },
    { name: 'out', value: 'path', description: 'the file to write (default: <file>-<to>.<ext>)' },
    { name: 'force', description: 'overwrite an existing output file' },
  ],
  run: (args, ctx) => import('./translate-run').then((m) => m.run(args, ctx)),
}
