// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { EMBED_FONTS_OPTION } from '../embed-fonts'
import type { CommandDef } from '../registry'

/** Document types that can be built here. */
export const TYPES = ['pptx', 'xlsx', 'docx'] as const

export const createCommand: CommandDef = {
  name: 'create',
  summary: 'Create a new document from structured content.',
  usage:
    'create --type <pptx|xlsx|docx> (--ops <file|-> | --spec <file|dir|-> [--outline <file>] | --from <file>) [--design-md <DESIGN.md>] [--embed-fonts all|<family>,…] --out <path> [--force]',
  options: [
    { name: 'type', value: 'type', description: `document type: ${TYPES.join(', ')}` },
    {
      name: 'ops',
      value: 'file',
      description:
        'pptx: JSON array of ops (or {"ops":[...]}) applied one by one to a blank one-slide deck (later ops can target slides added earlier); "-" reads stdin. See `gladoffice guide slides`.',
    },
    {
      name: 'spec',
      value: 'file',
      description:
        'pptx: a deck spec (pages of px-positioned text, shapes, images and native charts and tables on a 1280x720 canvas) built into one slide per page, or a directory of one-page spec files taken in name order; "-" reads stdin. See `gladoffice guide slides spec` and `gladoffice guide slides design`.',
    },
    {
      name: 'outline',
      value: 'file',
      description:
        'pptx --spec <dir>: the deck outline the pages were written from (default: outline.json in or beside the directory); each page file is checked against its entry, and every outline page needs one',
    },
    {
      name: 'from',
      value: 'file',
      description:
        'xlsx: a .csv, or a .json holding a 2-D array of cell values or { "sheets": [{ "name", "rows" }] }; strings starting with "=" are formulas, a date is the cell { "date": "2026-01-15" }. docx: a .md file (`[^1]` with a `[^1]: text` line is a Word footnote, `|---:|` aligns a table column), or a .html file holding a restricted-HTML fragment (see `gladoffice guide docs`)',
    },
    {
      name: 'header',
      description:
        'xlsx: treat row 1 of every sheet as a header — freeze it and put an AutoFilter on the used range',
    },
    {
      name: 'decimal',
      value: 'auto|point|comma',
      description:
        "xlsx --from .csv: the numbers' decimal separator, as convert reads it (default: auto, the region's)",
    },
    {
      name: 'design-md',
      value: 'DESIGN.md',
      description:
        "pptx, docx: a project's DESIGN.md; its colours and fonts and, for docx, heading sizes become the new file's theme. Only its tokens are read",
    },
    EMBED_FONTS_OPTION,
    { name: 'out', value: 'path', description: 'output file (required)' },
    { name: 'force', description: 'overwrite the output file' },
    {
      name: 'audit',
      description:
        'pptx: run the geometry audit on the written deck and report it under detail.audit (advisory findings, with setTransform suggestions)',
    },
  ],
  run: (args, ctx) => import('./create-run').then((m) => m.run(args, ctx)),
}
