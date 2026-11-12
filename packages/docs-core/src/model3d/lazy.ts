// SPDX-License-Identifier: Apache-2.0
/**
 * docs-core's 3D code on use (docs/spec/docs-model3d.md, Laziness and budgets), one chunk
 * that a document with a 3D picture, a file with a 3D model or a 3D op loads: the stale
 * check and poster drawing, the 3D ops' checks and changes, and the DOCX passes, with
 * core's `./embed` and `./am3d`.
 */
export { drawWithCore, refreshStalePosters } from './poster'
export { model3dOpRuns } from '../ai/model3d-ops'
export { attachModel3d, openModel3dDocx, saveModel3dDocx } from './docx'
