// SPDX-License-Identifier: Apache-2.0
// The PDF area's headless export routes (exports/types.ts): data only, loaded at startup. The
// PDF editor's converters (docs/spec/conversions.md, Headless exports, PDF editor): Markdown,
// HTML and text laid out as pages (Add files, in a local browser), a picture as a page
// (Images → PDF), and a PDF's pages as pictures or its text (Convert tab), with PDFium in Node.
import type { ExportArea } from './types'

/** the pictures the CLI reads (formats/image-file.ts) */
const PICTURES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'psd', 'tif', 'tiff', 'tga', 'bmp']
/** the text the PDF editor's HTML layout takes */
export const LAID_OUT = ['md', 'markdown', 'html', 'htm', 'txt']

export const PDF_EXPORTS: ExportArea = {
  name: 'pdf',
  routes: {
    ...Object.fromEntries([...LAID_OUT, ...PICTURES].map((from) => [from, ['pdf']])),
    pdf: ['png', 'jpg', 'zip', 'txt'],
  },
  notes: [
    "md,markdown,html,htm,txt → pdf (the PDF editor's HTML layout on A4, in a local Chrome)",
    `${PICTURES.join(',')} → pdf (the PDF editor's Images → PDF: one page the size of the picture at its own dpi, else 96 (--dpi n), or fitted on --page-size a4|letter; a JPEG's own bytes; WebP and BMP need a local Chrome)`,
    "pdf → png, jpg (a file per page, <stem>-NN.<ext> for several; --scale 1|2|3 × 72 dpi, default 2; jpg --quality, default 92, in a local Chrome), zip (every page as a 150 dpi PNG), txt (the text, pages split by a form feed): the PDF editor's Convert tab; --password",
  ],
  load: () => import('./pdf'),
}
