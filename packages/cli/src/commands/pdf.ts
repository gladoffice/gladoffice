// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { BATCH_OPTIONS } from '../batch'
import { FINGERPRINT_OPTION } from '../fingerprint'
import type { CommandDef } from '../registry'

/** Default per-page preview: a dense text page is 3-4k characters, so 20 pages stay under 80k. */
export const PDF_PAGE_PREVIEW_CHARS = 4000
export const PDF_DEFAULT_PAGES = 20

export const pdfCommand: CommandDef = {
  name: 'pdf',
  summary:
    "Read the text layer and form fields of a PDF page by page, or edit it with the PDF editor's ops: fill and flatten form fields, insert pages of another PDF, rotate, delete and reorder pages, extract and split into files.",
  usage:
    'pdf read <file.pdf> [--page n | --range a-b] [--password <pw>] [--full | --max-chars n] [--with <parts|all>] [--find <text>] [--texts] | pdf apply <file.pdf> --ops <file|-> [--dry-run] [--out <path>] [--force] [--password <pw>] [--author <name>] [--region <XX>]',
  options: [
    ...BATCH_OPTIONS,
    FINGERPRINT_OPTION,
    { name: 'page', value: 'n', description: 'read: only this 1-based page' },
    {
      name: 'range',
      value: 'a-b',
      description: `read: 1-based page range (default: the first ${PDF_DEFAULT_PAGES} pages)`,
    },
    { name: 'password', value: 'pw', description: 'password for an encrypted PDF' },
    {
      name: 'with',
      value: 'list',
      description:
        'read: also these parts, comma-separated or all: sizes (size, rotation, label of the pages read), notes (annotations and replies), links and images (of the pages read), bookmarks, attachments, decorations, security (permissions, signatures), accessibility (whether it has tags, a title and a language, the pages without text, the fields without a tooltip, the pages whose Tab order is not set, the figures without alternative text); at most 1,000 items each; all but sizes and security need the copy permission',
    },
    {
      name: 'find',
      value: 'text',
      description:
        'read: where this text is on the pages read (case-insensitive), in detail.matches',
    },
    {
      name: 'texts',
      description: 'read: instead every text, for pdf_texts_write',
    },
    {
      name: 'full',
      description: 'read: every page with its whole text instead of a clipped preview',
    },
    {
      name: 'max-chars',
      value: 'n',
      description: `read: preview length per page (default ${PDF_PAGE_PREVIEW_CHARS}); clipped text ends in …(+n chars)`,
    },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'dry-run', description: 'apply: run the ops without writing anything' },
    {
      name: 'out',
      value: 'path',
      description:
        'apply: write the edited PDF here instead of in place (extract and split parts go beside it)',
    },
    {
      name: 'force',
      description: 'apply: overwrite an existing --out file or extract and split parts',
    },
    {
      name: 'author',
      value: 'name',
      description: 'apply: author of the notes, markup and replies the ops add (default "AI")',
    },
    {
      name: 'region',
      value: 'XX',
      description:
        "apply: write {date} and {time} as this region does, e.g. DE (default: the computer's)",
    },
  ],
  run: (args, ctx) => import('./pdf-run').then((m) => m.run(args, ctx)),
}
