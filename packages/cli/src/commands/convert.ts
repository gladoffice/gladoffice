// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { IMAGE_SAVE_OPTIONS } from '../exports/image-routes'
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
  // an area with a brief is named by it, not route by route
  const briefed = EXPORT_AREAS.filter((a) => a.brief)
  // sources with the same targets share one entry: `csv/xls/xlsb/ods→xlsx`
  const byTargets = new Map<string, string[]>()
  for (const [from, tos] of Object.entries(allRoutes())) {
    const rest = tos.filter((to) => !briefed.some((a) => a.routes[from]?.includes(to)))
    if (rest.length) byTargets.set(rest.join('/'), [...(byTargets.get(rest.join('/')) ?? []), from])
  }
  return [...[...byTargets].map(([tos, froms]) => `${froms.join('/')}→${tos}`), ...briefed.map((a) => a.brief!)].join(', ')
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
    ...IMAGE_SAVE_OPTIONS,
  ],
  run: (args, ctx) => import('./convert-run').then((m) => m.run(args, ctx)),
}
