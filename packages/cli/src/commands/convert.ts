// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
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
  // a design or video as a HyperFrames composition (docs/spec/video.md, 6), drawn in a local browser
  glad: ['zip'],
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
  // subtitles, as Code & Text's Save As writes them (docs/spec/conversions.md, 5)
  srt: ['vtt'],
  vtt: ['srt'],
}

/** the routes, sources with the same targets together (`csv/xls/xlsb/ods→xlsx`) */
export function describeRoutes(): string {
  const groups = new Map<string, string[]>()
  for (const [from, tos] of Object.entries(ROUTES)) {
    const key = tos.join('/')
    groups.set(key, [...(groups.get(key) ?? []), from])
  }
  return [...groups].map(([tos, froms]) => `${froms.join('/')}→${tos}`).join(', ')
}

export const convertCommand: CommandDef = {
  name: 'convert',
  summary: 'Convert a document to another format using the GladOffice engines.',
  usage:
    'convert <file|glob>... --to <format>|<category>=<format> [--out <path|folder>] [--force] [--password <pw>] [--sheet <name>]',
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
  ],
  run: (args, ctx) => import('./convert-run').then((m) => m.run(args, ctx)),
}
