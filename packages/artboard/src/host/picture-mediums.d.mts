// SPDX-License-Identifier: Apache-2.0
// Types for picture-mediums.mjs.

/** How a library picture is made (packages/templates/IMAGES.md §12). */
export type PictureMedium =
  | 'photo'
  | '3d-render'
  | 'watercolour'
  | 'gouache-or-painted'
  | 'oil-or-acrylic'
  | 'ink-or-line-art'
  | 'pencil-or-charcoal'
  | 'woodcut-or-linocut'
  | 'risograph-or-screenprint'
  | 'flat-vector'
  | 'paper-cut-or-collage'
  | 'pixel-art'
  | 'mixed-or-other'

/** A coarse medium group, what the filters offer. */
export type MediumGroup =
  'photo' | '3d' | 'painted' | 'drawn' | 'print' | 'vector' | 'collage' | 'other'

export const PICTURE_MEDIUMS: readonly PictureMedium[]
export const MEDIUM_GROUPS: readonly MediumGroup[]
export function mediumGroup(medium: string | undefined): MediumGroup | undefined
