// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'

export const svgCommand: CommandDef = {
  name: 'svg',
  summary:
    "Read, edit and create SVG drawings (.svg) with the GladOffice SVG editor's operations: shapes, style, arrange, paths and booleans, keyframes, bones and IK. Saves the editor's own file, an SVG any browser shows and plays; a plain SVG from another tool is imported as the editor imports it.",
  usage:
    'svg read <file.svg> [--ids a,b] [--time ms] | svg apply <file.svg> --ops <file|-> [--dry-run] [--out <file.svg>] [--force] | svg create --out <file.svg> --width <px> --height <px> [--background #rrggbb] [--force]',
  options: [
    {
      name: 'ids',
      value: 'a,b',
      description: 'read: only these layers (comma-separated ids), with their path data in full',
    },
    { name: 'time', value: 'ms', description: 'read: the values at this time (ms)' },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'dry-run', description: 'apply: validate the ops without writing' },
    {
      name: 'out',
      value: 'path',
      description: 'apply: write here instead of in place; create: the new .svg (required)',
    },
    { name: 'width', value: 'px', description: 'create: the artboard width' },
    { name: 'height', value: 'px', description: 'create: the artboard height' },
    {
      name: 'background',
      value: 'color',
      description: "create: the background colour #rrggbb (default the editor's)",
    },
    { name: 'force', description: 'overwrite an existing output file' },
  ],
  run: (args, ctx) => import('./svg-run').then((m) => m.run(args, ctx)),
}
