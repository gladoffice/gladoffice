// SPDX-License-Identifier: Apache-2.0
// Small stateless helpers of large modules, which Docs calls from its first open on. The web
// build gives this file instances of those modules to itself, so that only the helpers are in
// the first open (apps/web/config/engine-slices.ts). A new name here keeps no module variable.
export {
  BLANK_BULLET_NUM_ID,
  BLANK_ORDERED_NUM_ID,
  customLevelFromNumberingLevel,
  numberingLevelFromCustom,
} from '../blank'
export { lumHex } from '../chart'
export { nextNoteId } from '../notes'
export { tocLevelOf } from '../parse-fields'
export { pictureWatermarkPreviewImage } from '../watermark'
