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

/** a pixel `frames` asset's clips: frame names in play order, at `fps` (svg-asset-library.md, 15) */
export interface AssetFrames {
  fps: number
  clips: Record<string, string[]>
}

/**
 * where an asset came from (svg-asset-library.md, 13 Provenance): its library or sample id,
 * and the library pack it was read from (only for a library asset chosen from the source)
 */
export interface AssetProvenance {
  assetId?: string
  assetPack?: string
  /** a composed pixel map's: the sorted library ids it draws (it is no one asset; section 15) */
  assetIds?: string[]
}

/**
 * an asset group's own fields: its provenance and, for a pixel `frames` asset
 * (svg-asset-library.md, 15 Hosts), the asset group's clips and a frame group's frame, whose
 * step opacity is its own, not a factor of its rest opacity
 */
export interface AssetGroup extends AssetProvenance {
  assetFrames?: AssetFrames
  assetFrame?: string
}
