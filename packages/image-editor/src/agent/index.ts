// SPDX-License-Identifier: Apache-2.0
// The image editor's AI ops without the editor (docs/spec/image-editor.md, AI): read,
// apply and the catalogue, for the app's agent surface and the command line.
export { applyImageOps, type ApplyEnv } from './apply'
export { imageOpCatalogBody, imageOps, needText, type Need } from './catalog'
export { cutOutPixels, subject } from './cut-out'
export { previewOf, readImage, READ_SECTIONS } from './read'

import type { Fill } from '../patch'
import { inpaint } from '../patchmatch'
import * as scratches from '../photo/scratches'
import { useDetector } from '../filters/remove-scratches'
import '../photo/worker-pixels'

// no Worker here: Remove Scratches & Dust finds and fills in this thread
scratches.usePatchFill(inpaint)
useDetector({ findDefects: scratches.findDefects, fillDefects: scratches.fillDefects })

/** the content-aware fill in this thread, for `ApplyEnv.fill` where there is no Worker (the command line) */
export const inProcessFill: Fill = async (picture, hole) => {
  inpaint(picture, hole, 1)
  return picture.data
}
