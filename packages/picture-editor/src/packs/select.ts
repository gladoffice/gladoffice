// SPDX-License-Identifier: Apache-2.0
// The selection and crop pack (package A): Ellipse select, Polygonal lasso, Magnetic lasso
// and Crop (docs/spec/picture-editor.md, Selection tools). Each tool loads when it is first
// chosen.
import type { Pack } from '../tools/context'
import { defineTool } from '../tools/registry'

export const select: Pack = {
  tools: [
    defineTool('selectEllipse', { load: () => import('../tools/ellipse').then((m) => m.ellipse) }),
    defineTool('lassoPolygon', { load: () => import('../tools/polygon-lasso').then((m) => m.polygonLasso) }),
    defineTool('lassoMagnetic', { load: () => import('../tools/magnetic').then((m) => m.magnetic) }),
    defineTool('crop', { load: () => import('../tools/crop.svelte').then((m) => m.crop) }),
  ],
  commands: [],
  panels: [],
}
