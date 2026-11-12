// SPDX-License-Identifier: Apache-2.0
// The picture editor's AI ops without the editor (docs/spec/picture-editor.md, AI): read,
// apply and the catalogue, for the app's agent surface and the command line.
export { applyImageOps, AI_PREFIX, type ApplyEnv, type ApplyResult } from './apply'
export { GROUPS, imageOpCatalogBody, imageOps, needText, opDef, type Need, type OpDef } from './catalog'
export { readImage, READ_SECTIONS, type ReadSection } from './read'
