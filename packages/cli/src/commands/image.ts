// SPDX-License-Identifier: Apache-2.0
import { BATCH_OPTIONS } from '../batch'
import type { CommandDef } from '../registry'

/** The picture formats the command line reads and writes without a browser (image-run.ts). */
export const IMAGE_FORMATS = 'PNG, PSD, TIFF and TGA (BMP: written only)'

export const imageCommand: CommandDef = {
  name: 'image',
  summary: `Read and edit a picture file with the picture editor's AI ops (docs/spec/image-editor.md, AI): its size, layers, selection and colours as text, and every op of image_apply as one batch. ${IMAGE_FORMATS}; ops that need the app's browser or a model are refused here.`,
  usage:
    'image read <file> [--section layers|selection|history|pixels] | image apply <file> --ops <file|-> [--dry-run] [--out <path>] [--force]',
  options: [
    { name: 'section', value: 'name', description: 'read: one part (pixels: the main colours)' },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'dry-run', description: 'apply: run the ops without writing' },
    ...BATCH_OPTIONS,
    { name: 'out', value: 'path', description: 'apply: write here (.png .psd .tif .tga .bmp) instead of in place' },
    { name: 'force', description: 'overwrite an existing output file' },
  ],
  run: (args, ctx) => import('./image-run').then((m) => m.run(args, ctx)),
}
