// SPDX-License-Identifier: Apache-2.0
import { BATCH_OPTIONS } from '../batch'
import { IMAGE_SAVE_OPTIONS } from '../exports/image-routes'
import type { CommandDef } from '../registry'

/** The picture formats the command line reads and writes (formats/image-file.ts). */
const IMAGE_FORMATS =
  'PNG, JPEG, WebP, GIF, TIFF, PSD, TGA and BMP in and out (AVIF in); JPEG, lossy WebP, BMP and AVIF need a local Chrome, Chromium or Edge'

export const imageCommand: CommandDef = {
  name: 'image',
  summary: `Read and edit a picture file with the picture editor's AI ops: its size, layers, selection and colours as text with a preview PNG to look at, and every op of image_apply as one batch, saved with the app's save options. ${IMAGE_FORMATS}; ops that need the app's browser or a model are refused here.`,
  usage:
    'image read <file> [--part layers|selection|history|pixels|preview] [--preview <file.png>] | image apply <file> [--ops <file|->] [--dry-run] [--out <path>] [--quality n] [--lossless] [--colors n] [--dither] [--force]',
  options: [
    { name: 'part', value: 'name', description: 'read: one part' },
    {
      name: 'preview',
      value: 'path',
      description: 'read: write the preview PNG here (default: the system temp folder)',
    },
    {
      name: 'ops',
      value: 'file',
      description: 'apply: JSON ops file, or "-" for stdin; [] or none with --out only converts',
    },
    { name: 'dry-run', description: 'apply: run the ops without writing' },
    ...BATCH_OPTIONS,
    {
      name: 'out',
      value: 'path',
      description:
        'apply: write here (.png .jpg .webp .gif .tif .psd .tga .bmp) instead of in place',
    },
    ...IMAGE_SAVE_OPTIONS,
    { name: 'force', description: 'overwrite an existing output file' },
  ],
  run: (args, ctx) => import('./image-run').then((m) => m.run(args, ctx)),
}
