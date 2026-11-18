// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { EXPORT_AREAS } from '../exports/routes'
import type { CommandDef } from '../registry'

/**
 * Conversions that run in this process. Targets that need a page layout
 * engine (anything to PDF, HTML to Word) are not available outside the app;
 * they answer `unsupported`. Diagrams in Markdown are drawn in a local browser
 * when there is one (formats/diagrams.ts).
 */
export const ROUTES: Record<string, readonly string[]> = {
  pdf: ['docx', 'pptx', 'xlsx'],
  csv: ['xlsx'],
  xls: ['xlsx'],
  xlsb: ['xlsx'],
  ods: ['xlsx'],
  md: ['docx', 'html', 'epub'],
  markdown: ['docx', 'html', 'epub'],
  docx: ['md', 'html', 'epub'],
  xlsx: ['csv'],
  xlsm: ['csv'],
  // music (docs/spec/music.md, Command line and MCP)
  gladmusic: ['musicxml', 'mid', 'abc'],
  abc: ['gladmusic'],
  musicxml: ['gladmusic'],
  mxl: ['gladmusic'],
  xml: ['gladmusic'],
  mid: ['gladmusic'],
  midi: ['gladmusic'],
  // a design or video as a HyperFrames composition, or as an MP4 by the app's video export
  // (docs/spec/video.md, 6), in a local browser
  glad: ['zip', 'mp4'],
  // the viewers' Save As (docs/spec/viewers.md, AI › CLI and MCP; formats/viewer-convert.ts)
  epub: ['azw3'],
  msg: ['eml'],
  ics: ['csv'],
  vcf: ['csv'],
  ipynb: ['py', 'html'],
  '7z': ['zip'],
  tar: ['zip'],
  tgz: ['zip'],
  gz: ['zip'],
  dxf: ['svg'],
}

/** every route: the in-process conversions plus the headless exports (exports/routes.ts) */
export function allRoutes(): Record<string, readonly string[]> {
  const all: Record<string, string[]> = {}
  for (const table of [ROUTES, ...EXPORT_AREAS.map((a) => a.routes)])
    for (const [from, tos] of Object.entries(table))
      all[from] = [...new Set([...(all[from] ?? []), ...tos])]
  return all
}

export function describeRoutes(): string {
  return Object.entries(allRoutes())
    .map(([from, tos]) => `${from}→${tos.join('/')}`)
    .join(', ')
}

export const convertCommand: CommandDef = {
  name: 'convert',
  summary: 'Convert a document to another format using the GladOffice engines.',
  usage:
    'convert <file|glob>... --to <format>|<category>=<format> [--out <path|folder>] [--force] [--password <pw>] [--sheet <name>] [--time <ms>] [--fps <n>] [--resolution <px|page>] [--quality <q>] [--no-sound] [--no-captions] [--srt]',
  options: [
    {
      name: 'to',
      value: 'format',
      description:
        'target, or <category>=<format> per category (docs=pdf,sheets=csv): ' + describeRoutes(),
    },
    {
      name: 'out',
      value: 'path',
      description: 'output file, or the folder for several (default: beside it, new extension)',
    },
    { name: 'force', description: 'overwrite an existing output file' },
    { name: 'password', value: 'pw', description: 'password for an encrypted PDF' },
    {
      name: 'sheet',
      value: 'name',
      description: 'xlsx→csv: worksheet to export (default: the active one)',
    },
    // glad→mp4 (docs/spec/video.md, 6, MP4 from the CLI and MCP)
    {
      name: 'fps',
      value: 'n',
      description: "mp4: frames a second, 1-60 (default 30; svg: 1-120, the drawing's)",
    },
    {
      name: 'resolution',
      value: 'px|page',
      description:
        "mp4: the frame's short side in px (default 1080), or page (svg: the height, default page)",
    },
    // svg → pdf, png (docs/spec/svg-editor.md, Samples, (f))
    { name: 'time', value: 'ms', description: 'svg→pdf/png: the moment drawn (default 0)' },
    {
      name: 'quality',
      value: 'medium|high|very-high',
      description: 'mp4: encoder quality (default high)',
    },
    { name: 'no-sound', description: 'mp4: leave the sound out' },
    { name: 'no-captions', description: 'mp4: do not burn the captions in' },
    { name: 'srt', description: 'mp4: also write the captions as <name>.srt beside it' },
  ],
  run: (args, ctx) => import('./convert-run').then((m) => m.run(args, ctx)),
}
