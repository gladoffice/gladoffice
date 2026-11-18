// SPDX-License-Identifier: Apache-2.0
import { BATCH_OPTIONS } from '../batch'
import type { CommandDef } from '../registry'

export const svgCommand: CommandDef = {
  name: 'svg',
  summary:
    "Read, edit, create and export SVG drawings (.svg) with the GladOffice SVG Vector editor's operations: shapes, style, arrange, paths and booleans, keyframes, bones and IK. Saves the editor's own file, an SVG any browser plays; plain SVGs are imported. Export: a frame as PNG/WebP (local Chrome) or Lottie/dotLottie.",
  usage:
    'svg read <file.svg> [--ids a,b] [--time ms] | svg apply <file.svg> --ops <file|-> [--dry-run] [--out <file.svg>] [--force] | svg create --out <file.svg> --width <px> --height <px> [--background #rrggbb] [--force] | svg export <file.svg> --format png|webp|lottie|dotlottie --out <file> [--time ms] [--width px | --height px | --scale n] [--background #rrggbb|none] [--max-bytes n] [--force]',
  options: [
    {
      name: 'ids',
      value: 'a,b',
      description: 'read: only these layers (comma-separated ids), with their path data in full',
    },
    {
      name: 'time',
      value: 'ms',
      description: 'the time in ms (export: default 0)',
    },
    {
      name: 'format',
      value: 'png|webp|lottie|dotlottie',
      description: 'export: a frame as PNG/WebP, or Lottie/dotLottie',
    },
    {
      name: 'scale',
      value: 'n',
      description: 'export png|webp: size times n, 0 < n <= 4',
    },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'dry-run', description: 'apply: validate the ops without writing' },
    ...BATCH_OPTIONS,
    {
      name: 'out',
      value: 'path',
      description: 'the output path (create: required; apply: else in place)',
    },
    {
      name: 'width',
      value: 'px',
      description: 'create: artboard width; export: output width',
    },
    {
      name: 'height',
      value: 'px',
      description: 'create: artboard height; export: output height',
    },
    {
      name: 'background',
      value: 'color',
      description: '#rrggbb (export: or none)',
    },
    {
      name: 'max-bytes',
      value: 'n',
      description: 'export png|webp: at most n bytes (webp: quality 80 down to 50, then lossless)',
    },
    { name: 'force', description: 'overwrite an existing output file' },
  ],
  run: (args, ctx) => import('./svg-run').then((m) => m.run(args, ctx)),
}
