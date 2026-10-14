// SPDX-License-Identifier: Apache-2.0
// A small picture of a design's first page, for the shell's Recent files
// (docs/spec/shell.md, Recent files › Design thumbnails). Drawn with the same renderer
// as the canvas, from fonts on our own origin; nothing else is fetched.
import './styles.css'
import { parseGladOfficeFile } from './export/gladoffice-file'
import { rasterizePageToDataUrl } from './export/rasterize'
import { ensureDocumentFonts } from './fonts/loader'

/** A JPEG data URL of the first page of an `.gladoffice` file, `width` pixels wide. */
export async function designThumbnail(bytes: Uint8Array, width = 192): Promise<string> {
  const doc = parseGladOfficeFile(new TextDecoder().decode(bytes))
  const page = doc.pages[0]!
  await ensureDocumentFonts({ pages: [page] }).catch(() => undefined)
  // a long web page shows its first screen
  return rasterizePageToDataUrl(page, doc.width, doc.height, {
    scale: Math.min(1, width / doc.width),
    format: 'jpeg',
    // document content, the same in both themes: a see-through page shows on white
    background: '#ffffff',
    number: 1,
  })
}
