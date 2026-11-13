// SPDX-License-Identifier: Apache-2.0
/**
 * Drawing a 3D picture's poster (docs/spec/docs-model3d.md, Laziness and budgets): core's
 * drawing, which loads three.js on the first poster to draw. Imported by the 3D commands,
 * which load on use; the editor's plugin draws with the same function (`draw: true`).
 */
export { drawWithCore as drawModel3d } from '@gladoffice/docs-core/model3d/poster'
