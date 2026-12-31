// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean`: hidden data in Office files and PDFs
// (docs/spec/office-hidden-data.md, CLI and MCP).
import type { CommandDef } from '../registry'

const FILES = '.docx, .xlsx or .pptx (and their macro and template variants)'

export const inspectCommand: CommandDef = {
  name: 'inspect',
  summary: `List the hidden data and personal information in a ${FILES}: document properties, comments, tracked changes, hidden text, sheets, rows and slides, speaker notes, custom XML, picture metadata, external links, macros. For a PDF, list what a whole-file rewrite removes. Read-only.`,
  usage: 'inspect <file.docx|xlsx|pptx|pdf> [--password <pw>] [--json]',
  options: [{ name: 'password', value: 'pw', description: 'password of an encrypted Office file' }],
  run: (args, ctx) => import('./hidden-data-run').then((m) => m.inspect(args, ctx)),
}

export const cleanCommand: CommandDef = {
  name: 'clean',
  summary: `Remove categories of hidden data from a ${FILES}: tracked changes are accepted, hidden sheets, slides and text deleted; every other part stays as it was. A PDF requires --remove all and is rebuilt from the drawing, flattening forms and keeping invisible text.`,
  usage:
    'clean <file.docx|xlsx|pptx|pdf> --remove <ids|defaults|all> [--out <path>] [--force] [--password <pw>]',
  options: [
    {
      name: 'remove',
      value: 'ids',
      description:
        'comma-separated category ids from `inspect` (properties, personal-info, comments, revisions, hidden-text, hidden-sheets, hidden-rows-columns, hidden-slides, notes, custom-xml, picture-metadata, external-links, macros), `defaults` (properties, personal-info, picture-metadata) or `all` (PDF accepts only `all`)',
    },
    { name: 'out', value: 'path', description: 'write here instead of over the file' },
    {
      name: 'force',
      description: 'overwrite an existing --out file',
    },
    {
      name: 'password',
      value: 'pw',
      description: 'password of an encrypted Office file (kept on save)',
    },
  ],
  run: (args, ctx) => import('./hidden-data-run').then((m) => m.clean(args, ctx)),
}
