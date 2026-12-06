// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { CommandDef } from '../registry'

export const infoCommand: CommandDef = {
  name: 'info',
  summary: 'Print metadata and a structure summary of a document.',
  usage: 'info <file> [--password <pw>]',
  options: [
    { name: 'password', value: 'pw', description: 'password for an encrypted PDF or .docx' },
  ],
  run: (args, ctx) => import('./info-run').then((m) => m.run(args, ctx)),
}
