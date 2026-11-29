// SPDX-License-Identifier: Apache-2.0

/** EMF, WMF and TIFF pictures as PNG data URLs, drawn on the page. */
export async function rasterizeOnPage(bytes: Uint8Array, ext: string): Promise<string | null> {
  if (/^tiff?$/.test(ext)) {
    const { tiffToDataUrl } = await import('@gladoffice/docx-engine/tiff')
    return tiffToDataUrl(bytes)
  }
  return rasterizeMetafile(bytes, ext)
}

async function rasterizeMetafile(bytes: Uint8Array, ext: string): Promise<string | null> {
  if (!/^(emf|wmf|emz|wmz)$/.test(ext)) return null
  try {
    const { metafileToDataUrl } = await import('@gladoffice/docx-engine/metafile')
    return await metafileToDataUrl(bytes, `image/x-${ext}`)
  } catch {
    return null
  }
}
