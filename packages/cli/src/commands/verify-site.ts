// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'

export const verifySiteCommand: CommandDef = {
  name: 'verify-site',
  summary:
    'Check that a GladOffice site serves exactly the code that was released: the SHA-256 of every script, WebAssembly module, style sheet and page of the app, compared with the file list of the latest GitHub release.',
  usage: 'verify-site <url> [--all] [--manifest <file>]',
  options: [
    {
      name: 'all',
      description:
        'also check the pictures, fonts, data and the help, docs and style pages (tens of thousands of files)',
    },
    {
      name: 'manifest',
      value: 'file',
      description:
        'compare with this gladoffice-web-manifest.txt (of another release, or one checked with gh attestation verify) instead of downloading the latest',
    },
  ],
  run: (args, ctx) => import('./verify-site-run').then((m) => m.run(args, ctx)),
}
