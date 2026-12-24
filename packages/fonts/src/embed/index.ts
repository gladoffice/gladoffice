// SPDX-License-Identifier: Apache-2.0
/**
 * Font embedding on save (docs/spec/font-embedding.md, section 4): statuses, the list's
 * rows and the faces each format writes. Loaded on use, never in a first open: the root
 * `@gladoffice/fonts` does not re-export it, and the subsetter loads on the first face.
 */
export * from '@gladoffice/platform/font-embed'
export { chosenFamilies, familyStatus, fontEmbedRows, unavailableFonts } from './status'
export { embedFaces } from './faces'
export { mergeSlices } from './merge'
