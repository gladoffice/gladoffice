// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { CommandDef } from '../registry'

export const DEFAULT_GRID_COLS = 4

export const DEFAULT_TILE_PX = 320

export const renderCommand: CommandDef = {
  name: 'render',
  summary:
    "One PNG per page or slide: the picture an agent looks at to check its work. A PDF is rasterized with PDFium; a PowerPoint deck (.pptx, .pptm, .ppsx, .potx) or a GladOffice design (.glad) is drawn by the editor's renderer in a local Chrome, Chromium or Edge; a Word or Excel file is laid out by its GladOffice editor there and its PDF rasterized.",
  usage:
    'render <file.pdf|.pptx|.glad|.docx|.xlsx> --out <dir> [--page n] [--time ms | --every ms | --around ms [--step ms] [--span ms]] [--run-code] [--scale n] [--grid [--cols n] [--tile px]] [--rulers [--ruler-grid]] [--password <pw>] [--markup all|none]',
  options: [
    { name: 'out', value: 'dir', description: 'directory for the PNGs (<stem>-NN.png; required)' },
    {
      name: 'password',
      value: 'pw',
      description: 'password for an encrypted .docx, .xlsx or .pptx',
    },
    {
      name: 'markup',
      value: 'all|none',
      description:
        ".docx: all (comments and revisions shown, the default) or none (the final text), as convert's PDF",
    },
    {
      name: 'page',
      value: 'n',
      description:
        'only this page (default: every page): 0-based for a .pptx or .glad, as slides read and design read count; 1-based for a PDF, .docx or .xlsx, as pdf read counts',
    },
    {
      name: 'time',
      value: 'ms',
      description:
        ".glad: one frame at this moment, its motion sampled (<stem>-t<ms>.png): on a video's clock, or with --page on that page's",
    },
    {
      name: 'every',
      value: 'ms',
      description:
        '.glad: a frame every ms from 0 to the end and a contact sheet of them, labelled with their times (<stem>-every.png)',
    },
    {
      name: 'around',
      value: 'ms',
      description:
        '.glad: an action strip, frames every --step ms within --span ms around this moment (<stem>-strip.png)',
    },
    {
      name: 'transitions',
      description:
        ".glad video with --time, --every or --around (or a deck with a fly-through, with --time on its video export's clock): a frame inside a scene's transition or a fly-through's move draws it, as the export does (default: each scene at rest)",
    },
    {
      name: 'run-code',
      description:
        '.glad with --time, --every or --around: run the code elements you trust (sandboxed, offline) and draw their moment; else their posters',
    },
    { name: 'step', value: 'ms', description: '--around: ms between frames (default 100)' },
    { name: 'span', value: 'ms', description: '--around: ms of the strip (default 600)' },
    {
      name: 'scale',
      value: 'n',
      description:
        'pixels per PDF point, or per page px of a .pptx or .glad, 0 < n <= 4 (default 1: 72 dpi for a PDF, a deck or design at its own page size (a .pptx at the Slides editor page size, such as 1920 px for a 16:9 .pptx slide))',
    },
    {
      name: 'grid',
      description:
        'also write <stem>-grid.png: every rendered page downscaled onto one contact sheet',
    },
    {
      name: 'cols',
      value: 'n',
      description: `--grid: tiles per row (default ${DEFAULT_GRID_COLS})`,
    },
    { name: 'tile', value: 'px', description: `--grid: tile width (default ${DEFAULT_TILE_PX})` },
    {
      name: 'rulers',
      description:
        'draw coordinate rulers (PDF points, or page px for a .pptx or .glad) along the top and left of each PNG',
    },
    { name: 'ruler-grid', description: '--rulers: also a faint grid on the major ticks' },
  ],
  run: (args, ctx) => import('./render-run').then((m) => m.run(args, ctx)),
}
