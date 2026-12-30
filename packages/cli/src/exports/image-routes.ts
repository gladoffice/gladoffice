// SPDX-License-Identifier: Apache-2.0
// The image area's headless export routes (exports/types.ts): data only, loaded at startup.
// A picture into another picture format (docs/spec/image-editor.md, AI → CLI and MCP),
// with the app's save options as flags (`IMAGE_SAVE_OPTIONS`, also `image apply`'s).
import type { OptionDef } from '../registry'
import type { ExportArea } from './types'

const IN = [
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'psd',
  'gladimage',
  'tif',
  'tiff',
  'tga',
  'bmp',
  'avif',
]
const OUT = ['png', 'jpg', 'webp', 'gif', 'psd', 'gladimage', 'tif', 'tga', 'bmp', 'avif']
/** one name a format (a JPEG to .jpg is no conversion) */
const SAME: Record<string, string> = { jpeg: 'jpg', tiff: 'tif' }

/** the save options of a picture output (src/formats/save-options.ts in the editor) */
export const IMAGE_SAVE_OPTIONS: readonly OptionDef[] = [
  {
    name: 'quality',
    value: 'n',
    description: 'pictures: JPEG and lossy WebP, 1-100 (default 90); AVIF (default 60)',
  },
  { name: 'lossless', description: 'pictures: WebP without loss (no browser needed)' },
  {
    name: 'colors',
    value: 'n',
    description:
      'pictures: PNG palette of 2-256 colours (0 full colour, the default); GIF 2-256 (default 256)',
  },
  {
    name: 'dither',
    description: 'pictures: Floyd-Steinberg dithering for PNG with --colors and for GIF',
  },
]

export const IMAGE_EXPORTS: ExportArea = {
  name: 'image',
  routes: Object.fromEntries(
    IN.map((from) => [from, OUT.filter((to) => to !== (SAME[from] ?? from))]),
  ),
  notes: [
    `${IN.join(',')} → ${OUT.join(',')} (the image editor's codecs; JPEG, lossy WebP, BMP and AVIF input need a local Chrome, Chromium or Edge; --quality, --lossless, --colors, --dither)`,
  ],
  brief: 'png/jpg/webp/gif/psd/gladimage/tif/tga/bmp/avif→each other',
  load: () => import('./image'),
}
