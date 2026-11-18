// SPDX-License-Identifier: Apache-2.0
// A website's default share picture (docs/spec/editors/website-app.md, Website settings): the
// top of its first page at 1200 × 630, drawn when the site is exported. Browser only; loaded
// with the HTML export.
import { blobToDataUrl } from '@gladoffice/platform/base64'
import type { ArtboardDocument } from '../types'

/** Open Graph's recommended size */
export const SHARE_WIDTH = 1200
export const SHARE_HEIGHT = 630

/** `doc` with a share picture: its own, else the first page's top as a JPEG (none if it cannot draw) */
export async function withShareImage(doc: ArtboardDocument): Promise<ArtboardDocument> {
  const first = doc.pages.find((p) => !p.hidden) ?? doc.pages[0]
  if (doc.site?.shareImage || !first) return doc
  try {
    const { rasterizePage } = await import('../export/rasterize')
    const height = Math.round((doc.width * SHARE_HEIGHT) / SHARE_WIDTH)
    const blob = await rasterizePage(first, doc.width, height, {
      format: 'jpeg',
      quality: 0.85,
      scale: SHARE_WIDTH / doc.width,
    })
    return { ...doc, site: { ...doc.site, shareImage: await blobToDataUrl(blob) } }
  } catch {
    return doc
  }
}
