// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { CommandDef } from '../registry'

export const infoCommand: CommandDef = {
  name: 'info',
  summary: 'Print metadata and a structure summary of a document.',
  usage: 'info <file> [--password <pw>]',
  options: [
    {
      name: 'password',
      value: 'pw',
      description: 'password for an encrypted PDF, .docx, .xlsx or .pptx',
    },
  ],
  run: async (args, ctx) => {
    const { withInputPassword } = await import('../formats/docx-password')
    const { run } = await import('./info-run')
    return withInputPassword(args, ctx, () => run(args, ctx))
  },
}
