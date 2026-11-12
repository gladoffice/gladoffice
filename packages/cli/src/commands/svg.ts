// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'

export const svgCommand: CommandDef = {
  name: 'svg',
  summary:
    "Read, edit, create and export SVG drawings (.svg) with the GladOffice SVG editor's operations: shapes, style, arrange, paths and booleans, keyframes, bones and IK. Saves the editor's own file, an SVG any browser shows and plays; a plain SVG from another tool is imported as the editor imports it. Export writes one frame as PNG or WebP (in a local Chrome, Chromium or Edge) or the animation as Lottie JSON or dotLottie.",
  usage:
    'svg read <file.svg> [--ids a,b] [--time ms] | svg apply <file.svg> --ops <file|-> [--dry-run] [--out <file.svg>] [--force] | svg create --out <file.svg> --width <px> --height <px> [--background #rrggbb] [--force] | svg export <file.svg> --format png|webp|lottie|dotlottie --out <file> [--time ms] [--width px | --height px | --scale n] [--background #rrggbb|none] [--force]',
  options: [
    {
      name: 'ids',
      value: 'a,b',
      description: 'read: only these layers (comma-separated ids), with their path data in full',
    },
    {
      name: 'time',
      value: 'ms',
      description: 'read: the values at this time (ms); export: the frame at this time (default 0)',
    },
    {
      name: 'format',
      value: 'png|webp|lottie|dotlottie',
      description: 'export: one frame as PNG or WebP, or the animation as Lottie JSON or dotLottie',
    },
    {
      name: 'scale',
      value: 'n',
      description: 'export png|webp: the artboard size times n, 0 < n <= 4 (default 1)',
    },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'dry-run', description: 'apply: validate the ops without writing' },
    {
      name: 'out',
      value: 'path',
      description:
        'apply: write here instead of in place; create: the new .svg (required); export: the output file (required; .png, .webp, .json or .lottie)',
    },
    {
      name: 'width',
      value: 'px',
      description:
        'create: the artboard width; export png|webp: the output width, the height in proportion',
    },
    {
      name: 'height',
      value: 'px',
      description:
        'create: the artboard height; export png|webp: the output height, the width in proportion',
    },
    {
      name: 'background',
      value: 'color',
      description:
        "create: the background colour #rrggbb (default the editor's); export png|webp: the frame's ground, or none for transparent (default the drawing's)",
    },
    { name: 'force', description: 'overwrite an existing output file' },
  ],
  run: (args, ctx) => import('./svg-run').then((m) => m.run(args, ctx)),
}
