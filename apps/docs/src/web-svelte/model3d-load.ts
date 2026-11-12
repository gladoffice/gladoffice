// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D picture's commands, loaded on use (docs/spec/docs-model3d.md, Laziness and
 * budgets): Insert › 3D model, the Picture tab's 3D model group and a double click on a 3D
 * picture all load them here, so Docs' first open carries one loader, not one per caller.
 */
export const loadModel3dActions = () => import('./model3d-actions')
