// SPDX-License-Identifier: Apache-2.0
// Types for raster.mjs, for the packages that import it (packages/templates' pixel import).
import type { PixelAsset, PixelPalettes, PixelProblem } from './px.d.mts'

export interface PixelPictureFrame {
  name: string | null
  slots: number
}

export function clipFrames(asset: PixelAsset): PixelPictureFrame[]
export function assetPicture(
  asset: PixelAsset,
  palette: unknown,
): { png: Buffer; frames: PixelPictureFrame[] }
export function rasterPx(
  text: string,
  palettes: PixelPalettes,
  options?: { expectId?: string },
): {
  errors: PixelProblem[]
  warnings: PixelProblem[]
  asset: PixelAsset | null
  svg: string | null
  png: Buffer | null
  frames: PixelPictureFrame[]
}
