// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { CommandDef } from '../registry'

/** Default per-page preview: a dense text page is 3-4k characters, so 20 pages stay under 80k. */
export const PDF_PAGE_PREVIEW_CHARS = 4000
export const PDF_DEFAULT_PAGES = 20

export const pdfCommand: CommandDef = {
  name: 'pdf',
  summary: 'Read the text layer of a PDF page by page, without any app process.',
  usage: 'pdf read <file.pdf> [--page n | --range a-b] [--password <pw>] [--full | --max-chars n]',
  options: [
    { name: 'page', value: 'n', description: 'read: only this 1-based page' },
    {
      name: 'range',
      value: 'a-b',
      description: `read: 1-based page range (default: the first ${PDF_DEFAULT_PAGES} pages)`,
    },
    { name: 'password', value: 'pw', description: 'password for an encrypted PDF' },
    {
      name: 'full',
      description: 'read: every page with its whole text instead of a clipped preview',
    },
    {
      name: 'max-chars',
      value: 'n',
      description: `read: preview length per page (default ${PDF_PAGE_PREVIEW_CHARS}); clipped text ends in …(+n chars)`,
    },
  ],
  run: (args, ctx) => import('./pdf-run').then((m) => m.run(args, ctx)),
}
