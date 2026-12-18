// SPDX-License-Identifier: Apache-2.0
/**
 * docs-core's 3D code on use (docs/spec/docs-model3d.md, Laziness and budgets), one chunk
 * that a document with a 3D picture or a 3D op loads: the stale check and poster drawing and
 * the 3D ops' checks and changes, with core's `./embed`. The DOCX passes (`./docx`) are a
 * chunk of their own, which the save Worker loads without the drawing.
 */
export { drawWithCore, refreshStalePosters } from './poster'
export { model3dOpRuns } from '../ai/model3d-ops'
