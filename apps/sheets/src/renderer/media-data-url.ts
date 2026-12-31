// SPDX-License-Identifier: Apache-2.0
// Workbook media as a data URL. Raster pictures are used as they are; the EMF and
// WMF converter loads only for a metafile (editors.md, Sheets chrome, First open).
import { fromBase64 } from '@gladoffice/platform/base64'

const RASTER = /^image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml|tiff|avif|x-icon)$/

/** How addImage names a picture of the workbook (docs/spec/sheets-agent.md, addImage). */
export const OWN_PICTURE = /^(visual|cell):(.*)$/
export const isOwnPicture = (path: string) => OWN_PICTURE.test(path)

/** A picture of the open workbook: the one the session gave it, else the file's. */
export const workbookPictureUrl = async (
  sessionId: string,
  { id, url }: { readonly id: string; readonly url?: string | undefined },
): Promise<string | null> =>
  url ?? mediaDataUrl(await window.desktopApi.readWorkbookMedia({ sessionId, visualId: id }))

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
