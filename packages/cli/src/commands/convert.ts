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
  md: ['docx', 'html'],
  markdown: ['docx', 'html'],
  docx: ['md', 'html'],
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
}

export function describeRoutes(): string {
  return Object.entries(ROUTES)
    .map(([from, tos]) => `${from}→${tos.join('/')}`)
    .join(', ')
}

export const convertCommand: CommandDef = {
  name: 'convert',
  summary: 'Convert a document to another format using the GladOffice engines.',
  usage: 'convert <file> --to <format> [--out <path>] [--force] [--password <pw>] [--sheet <name>]',
  options: [
    { name: 'to', value: 'format', description: 'target format: ' + describeRoutes() },
    { name: 'out', value: 'path', description: 'output file (default: same name, new extension)' },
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
