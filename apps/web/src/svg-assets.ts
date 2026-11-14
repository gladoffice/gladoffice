// SPDX-License-Identifier: Apache-2.0
// The SVG Vector editor's way to the SVG assets (docs/spec/svg-editor.md, SVG assets): an
// asset opened as a new SVG document. Loaded with the assets dialog, never in the initial
// bundle.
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

/**
 * Open an asset in a new SVG tab (File › New from asset…, Home's SVG Vector card): named
 * after it in the reader's language, its first save asks where, as a template's document.
 */
export async function openSvgAsset(
  asset: Pick<SvgAsset, 'id' | 'name' | 'url'>,
  open: (file: OfficeFile) => { saveAsFirst: boolean },
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const tab = open(await svgAssetFile(asset, fetcher))
  tab.saveAsFirst = true
}
