// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean`: hidden data in Word, Excel, PowerPoint and PDF files
// (docs/spec/office-hidden-data.md, CLI and MCP; docs/spec/pdf-agent.md, Command line and MCP).
import type { CommandDef } from '../registry'

const FILES = '.docx, .xlsx or .pptx (and their macro and template variants) or .pdf'
const PASSWORD = { name: 'password', value: 'pw', description: 'password for an encrypted PDF' }

export const inspectCommand: CommandDef = {
  name: 'inspect',
  summary: `List the hidden data and personal information in a ${FILES}: document properties, comments, tracked changes, hidden text, sheets, rows and slides, speaker notes, custom XML, picture metadata, external links, macros; in a PDF the Info, comments, attachments and form data. Read-only.`,
  usage: 'inspect <file.docx|xlsx|pptx|pdf> [--password <pw>] [--json]',
  options: [PASSWORD],
  run: (args, ctx) => import('./hidden-data-run').then((m) => m.inspect(args, ctx)),
}

export const cleanCommand: CommandDef = {
  name: 'clean',
  summary: `Remove categories of hidden data from a ${FILES}: tracked changes are accepted, hidden sheets, slides and text deleted; every other part stays as it was. From a PDF only the properties (Info and XMP), in a whole rewrite; a signed PDF is refused.`,
  usage:
    'clean <file.docx|xlsx|pptx|pdf> --remove <ids|defaults|all> [--out <path>] [--force] [--password <pw>]',
  options: [
    {
      name: 'remove',
      value: 'ids',
      description:
        'comma-separated category ids from `inspect` (properties, personal-info, comments, revisions, hidden-text, hidden-sheets, hidden-rows-columns, hidden-slides, notes, custom-xml, picture-metadata, external-links, macros; a PDF: properties only), `defaults` (properties, personal-info, picture-metadata; a PDF: properties) or `all`',
    },
    { name: 'out', value: 'path', description: 'write here instead of over the file' },
    {
      name: 'force',
      description: 'overwrite an existing --out file, or write while GladOffice has the file open',
    },
    PASSWORD,
  ],
  run: (args, ctx) => import('./hidden-data-run').then((m) => m.clean(args, ctx)),
}
