// SPDX-License-Identifier: Apache-2.0
/**
 * The EMF/WMF and TIFF decoders load only for a document that has such pictures
 * (quality.md, Budgets). The MIME checks are the decoders' own, kept light here so
 * that a check does not pull the decoder in (`tests/lazy-image-decoders.test.ts`).
 */
import type { MetafileRasterOptions } from '../metafile'

/** metafile.ts's own, here for the same reason (tests/glad/upstream-corrections.test.ts compares them) */
export const MAX_METAFILE_RASTER_PX = 2048

export function isMetafileMime(mime: string | undefined): mime is string {
  return mime !== undefined && /^image\/(?:x-)?(?:emf|wmf|emz|wmz)$/.test(mime)
}

export function isTiffMime(mime: string | undefined): mime is string {
  return mime !== undefined && /^image\/(?:tiff|tif|x-tiff)$/.test(mime)
}

export async function metafileToDataUrl(
  bytes: ArrayBuffer | Uint8Array,
  mime: string,
  raster?: MetafileRasterOptions,
): Promise<string | null> {
  return (await import('../metafile')).metafileToDataUrl(bytes, mime, raster)
}

export async function tiffToDataUrlAsync(bytes: ArrayBuffer | Uint8Array): Promise<string | null> {
  return (await import('../tiff')).tiffToDataUrlAsync(bytes)
}
