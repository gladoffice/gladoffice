// SPDX-License-Identifier: Apache-2.0
// A small picture of a design's first page, for the shell's Recent files
// (docs/spec/shell.md, Recent files › Design thumbnails). Drawn with the same renderer
// as the canvas, from fonts on our own origin; nothing else is fetched.
import './styles.css'
import { parseGladOfficeFile } from './export/gladoffice-file'
import { rasterizePage } from './export/rasterize'
import { blobToDataUrl } from './export/images'
import { ensureDocumentFonts } from './fonts/loader'

/** A JPEG data URL of the first page of an `.gladoffice` file, `width` pixels wide. */
export async function designThumbnail(bytes: Uint8Array, width = 192): Promise<string> {
  const doc = parseGladOfficeFile(new TextDecoder().decode(bytes))
  const page = doc.pages[0]!
  await ensureDocumentFonts({ pages: [page] }).catch(() => undefined)
  // PNG first: a JPEG capture's flat background would cover the page's own; a long web
  // page shows its first screen
  const png = await rasterizePage(page, doc.width, doc.height, {
    scale: Math.min(1, width / doc.width),
    number: 1,
  })
  const bitmap = await createImageBitmap(png)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d')!
  // document content, the same in both themes: a see-through page shows on white
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return blobToDataUrl(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 }))
}
