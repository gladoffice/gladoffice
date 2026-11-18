// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile } from '@gladoffice/platform'
import { ui } from './ui.svelte'

/**
 * The SVG assets dialog in insert mode (the SVG Vector editor's Assets button,
 * docs/spec/svg-editor.md, SVG assets): resolves with the picked asset's file, or null when
 * the dialog closes without one. A second call ends the first one's wait with null.
 */
export function pickSvgAsset(): Promise<OfficeFile | null> {
  ui.svgAssetInsert?.(null)
  return new Promise((resolve) => {
    ui.svgAssetInsert = resolve
    ui.svgAssets = true
  })
}
