// SPDX-License-Identifier: Apache-2.0
// A small picture of a design's first page, for the shell's Recent files
// (docs/spec/shell.md, Recent files › Design thumbnails). Drawn with the same renderer
// as the canvas, from fonts on our own origin; nothing else is fetched.
import './styles.css'
import { readGlad } from './export/glad-package'
import { rasterizePage } from './export/rasterize'
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { ensureDocumentFonts } from './fonts/loader'
import { pageShot } from './fly-through/shot'

/** A JPEG data URL of the first page of a `.glad` file, `width` pixels wide. */
export async function designThumbnail(bytes: Uint8Array, width = 192): Promise<string> {
  const doc = await readGlad(bytes)
  const page = doc.pages[0]!
  await ensureDocumentFonts({ pages: [page] }).catch(() => undefined)
  // a long web page shows its first screen
  const jpeg = await rasterizePage(page, doc.width, doc.height, {
    scale: Math.min(1, width / doc.width),
    format: 'jpeg',
    quality: 0.82,
    number: 1,
    flyThrough: pageShot(doc, page, 'still', true),
  })
  return blobToDataUrl(jpeg)
}
