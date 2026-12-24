// SPDX-License-Identifier: Apache-2.0
import { BATCH_OPTIONS } from '../batch'
import { IMAGE_SAVE_OPTIONS } from '../exports/image-routes'
import type { CommandDef } from '../registry'
import { OCR_LANG_OPTION } from './convert'

/** The picture formats the command line reads and writes (formats/image-file.ts). */
const IMAGE_FORMATS =
  'PNG, JPEG, WebP, GIF, TIFF, PSD, .gladimage (ZIP or folder), TGA, BMP and AVIF in and out; JPEG, lossy WebP, BMP and AVIF in and JPEG and lossy WebP out need a local Chrome, Chromium or Edge'

export const imageCommand: CommandDef = {
  name: 'image',
  summary: `Read and edit an image file with the image editor's AI ops: its size, layers, selection and colours as text with a preview PNG to look at, and every op of image_apply as one batch, saved with the app's save options. ${IMAGE_FORMATS}; \`image read --ocr\` gives the picture's text with word boxes (OCR here, no app); the cut-out model runs here, smartDenoise when the denoise model is installed, and text in GladOffice fonts; editText, recognizeText, upscale and animation ops, and the other ops the image guide marks as the app's, are refused.`,
  usage:
    'image read <file> [--part layers|selection|history|pixels|preview] [--preview <file.png>] [--ocr [--ocr-lang <codes>]] | image apply <file> [--ops <file|->] [--dry-run] [--out <path>] [--quality n] [--lossless] [--colors n] [--dither] [--force]',
  options: [
    { name: 'part', value: 'name', description: 'read: one part' },
    {
      name: 'ocr',
      description:
        'read: the text instead, each word with its box in pixels (OCR here, no app; JPEG, PNG, GIF, TIFF, PSD and TGA need no browser)',
    },
    OCR_LANG_OPTION,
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
        'apply: write here (.png .jpg .webp .gif .tif .psd .gladimage .tga .bmp .avif) instead of in place; required for a picture scaled down on opening (over 4096 px)',
    },
    ...IMAGE_SAVE_OPTIONS,
    { name: 'force', description: 'overwrite an existing output file' },
    {
      name: 'folder',
      description:
        'apply: write a .gladimage as its folder form (also when --out ends in / or is a folder)',
    },
  ],
  run: (args, ctx) => import('./image-run').then((m) => m.run(args, ctx)),
}
