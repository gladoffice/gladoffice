// SPDX-License-Identifier: Apache-2.0
// Workbook media as a data URL. Raster pictures are used as they are; the EMF and
// WMF converter loads only for a metafile (editors.md, Sheets chrome, First open).
import { fromBase64 } from '@gladoffice/platform/base64'

const RASTER = /^image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml|tiff|avif|x-icon)$/

/** The media's data URL; null when a metafile cannot be rasterized. */
export async function mediaDataUrl(media: {
  readonly mediaType: string
  readonly base64: string
}): Promise<string | null> {
  if (!RASTER.test(media.mediaType)) {
    const { isMetafileMime, metafileToDataUrl } = await import('@gladoffice/docx-engine/metafile')
    if (isMetafileMime(media.mediaType))
      return metafileToDataUrl(fromBase64(media.base64), media.mediaType)
  }
  return `data:${media.mediaType};base64,${media.base64}`
}
