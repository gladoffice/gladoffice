// SPDX-License-Identifier: Apache-2.0
// An SVG library asset inserted as native elements (docs/spec/svg-asset-library.md, 11):
// the swatch references of its shapes, its swatches and its rig (types.ts re-exports them).
import type { Swatch } from '@gladoffice/ui/swatches'

export type AssetSwatch = Swatch

/** a shape's swatch references, each `id` or `id.tone` as `data-gladoffice-swatch` writes it */
export interface SwatchRefs {
  fill?: string
  stroke?: string
  /** one per stop of a gradient fill, in its order */
  stops?: string[]
}

/** one bone of an asset's rig: points in % of the asset group's box */
export interface AssetBone {
  parent: string | null
  pivot: [number, number]
  /** the pivot of the rig's next bone, else the bone's own tip */
  end?: [number, number]
}

/** the rig an asset was drawn on (`humanoid-v1`, `quadruped-v1`, `parts`, `none`) */
export interface AssetRig {
  id: string
  bones: Record<string, AssetBone>
}
