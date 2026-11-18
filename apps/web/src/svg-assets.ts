// SPDX-License-Identifier: Apache-2.0
// An SVG asset as a file (docs/spec/svg-editor.md, SVG assets; libraries.md, 3 and 5): a new
// SVG document's, or the one a design editor inserts. Loaded with the library dialog, never
// in the initial bundle.
import type { OfficeFile } from '@gladoffice/platform'
import { fetchSvgAsset, type SvgAsset } from '@gladoffice/svg/samples'

/**
 * An asset's file, fetched from its own address and named after the asset in the reader's
 * language, as a new document's file (it has no place on disk yet).
 */
export async function svgAssetFile(
  asset: Pick<SvgAsset, 'id' | 'name' | 'url'>,
  fetcher: typeof fetch = fetch,
): Promise<OfficeFile> {
  const { name, bytes } = await fetchSvgAsset(asset, fetcher)
  return {
    id: crypto.randomUUID(),
    name,
    bytes,
    mimeType: 'image/svg+xml',
    lastModified: Date.now(),
  }
}
