// SPDX-License-Identifier: Apache-2.0
// The image editor's AI ops without the editor (docs/spec/image-editor.md, AI): read,
// apply and the catalogue, for the app's agent surface and the command line.
export { applyImageOps, type ApplyEnv } from './apply'
export { imageOpCatalogBody, imageOps, needText, type Need } from './catalog'
export { cutOutPixels, subject } from './cut-out'
export { previewOf, readImage, READ_SECTIONS } from './read'

import type { Fill } from '../patch'
import { inpaint } from '../patchmatch'
import { usePatchFill } from '../photo/scratches'

// no Worker here: Remove Scratches & Dust fills in this thread
usePatchFill(inpaint)

/** the content-aware fill in this thread, for `ApplyEnv.fill` where there is no Worker (the command line) */
export const inProcessFill: Fill = async (picture, hole) => {
  inpaint(picture, hole, 1)
  return picture.data
}
