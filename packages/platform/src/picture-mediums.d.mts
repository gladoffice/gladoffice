// SPDX-License-Identifier: Apache-2.0
// Types for picture-mediums.mjs.

/** How a library picture is rendered (packages/templates/IMAGES.md §12). */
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

/** What a picture is, from the manifest's kind (a texture or a pattern is `texture`). */
export type PictureForm = 'photo' | 'illustration' | 'texture'

/** A choice of the Type filter. */
export type PictureType =
  'photo' | '3d' | 'illustration' | 'painted' | 'drawn' | 'print' | 'vector' | 'collage' | 'texture'

export const PICTURE_MEDIUMS: readonly PictureMedium[]
export const PICTURE_TYPES: readonly PictureType[]
export function ofPictureType(
  type: string,
  form: string | undefined,
  medium: string | undefined,
): boolean
export function mediumType(medium: string | undefined): PictureType | undefined
