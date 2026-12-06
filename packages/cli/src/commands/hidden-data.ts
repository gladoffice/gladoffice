// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean`: hidden data in Word, Excel and PowerPoint files, and inspect of a PDF
// (docs/spec/office-hidden-data.md, CLI and MCP; docs/spec/pdf-agent.md, Command line and MCP).
import type { CommandDef } from '../registry'

const FILES = '.docx, .xlsx or .pptx (and their macro and template variants)'

export const inspectCommand: CommandDef = {
  name: 'inspect',
  summary: `List the hidden data and personal information in a ${FILES} or .pdf: document properties, comments, tracked changes, hidden text, sheets, rows and slides, speaker notes, custom XML, picture metadata, external links, macros; in a PDF the Info and XMP, comments, attachments and form data (counts only without the copy permission). Read-only.`,
  usage: 'inspect <file.docx|xlsx|pptx|pdf> [--password <pw>] [--json]',
  options: [{ name: 'password', value: 'pw', description: 'password for an encrypted PDF' }],
  run: (args, ctx) => import('./hidden-data-run').then((m) => m.inspect(args, ctx)),
}

export const cleanCommand: CommandDef = {
  name: 'clean',
  summary: `Remove categories of hidden data from a ${FILES}: tracked changes are accepted, hidden sheets, slides and text deleted; every other part stays as it was. Not a PDF yet.`,
  usage: 'clean <file.docx|xlsx|pptx> --remove <ids|defaults|all> [--out <path>] [--force]',
  options: [
    {
      name: 'remove',
      value: 'ids',
      description:
        'comma-separated category ids from `inspect` (properties, personal-info, comments, revisions, hidden-text, hidden-sheets, hidden-rows-columns, hidden-slides, notes, custom-xml, picture-metadata, external-links, macros), `defaults` (properties, personal-info, picture-metadata) or `all`',
    },
    { name: 'out', value: 'path', description: 'write here instead of over the file' },
    {
      name: 'force',
      description: 'overwrite an existing --out file, or write while GladOffice has the file open',
    },
  ],
  run: (args, ctx) => import('./hidden-data-run').then((m) => m.clean(args, ctx)),
}
