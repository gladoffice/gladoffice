// SPDX-License-Identifier: Apache-2.0
/**
 * Drawing a 3D picture's poster (docs/spec/docs-model3d.md, Laziness and budgets): three.js
 * and the 3D core load on the first poster to draw, never in Docs' first open.
 */
import type { DrawPoster } from '@gladoffice/scene3d-core/embed'

export const drawModel3d: DrawPoster = (request) =>
  import('@gladoffice/scene3d-core/embed/draw').then((m) => m.drawPoster(request))
