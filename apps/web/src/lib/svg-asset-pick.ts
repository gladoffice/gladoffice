// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile } from '@gladoffice/platform'
import { awaitLibraryInsert } from './libraries.svelte'

/**
 * The SVG vector asset library in insert mode for a tab (the SVG Vector editor's Assets
 * button, docs/spec/svg-editor.md, SVG assets; libraries.md, 5): resolves with the chosen
 * asset's file, or null when the library closes without one. A second call ends the first
 * one's wait with null.
 */
export async function pickSvgAsset(tabId: string): Promise<OfficeFile | null> {
  const item = await awaitLibraryInsert('svg-assets', tabId)
  return item?.library === 'svg-assets' ? item.file : null
}
