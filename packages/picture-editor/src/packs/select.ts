// SPDX-License-Identifier: Apache-2.0
// The selection and crop pack (package A): Ellipse select, Polygonal lasso, Magnetic lasso
// (loaded when first chosen) and Crop (docs/spec/picture-editor.md, Selection tools).
import type { Pack } from '../tools/context'
import { crop } from '../tools/crop.svelte'
import { ellipse } from '../tools/ellipse'
import { polygonLasso } from '../tools/polygon-lasso'
import { defineTool } from '../tools/registry'

export const select: Pack = {
  tools: [
    defineTool('selectEllipse', { create: ellipse }),
    defineTool('lassoPolygon', { create: polygonLasso }),
    defineTool('lassoMagnetic', { load: () => import('../tools/magnetic').then((m) => m.magnetic) }),
    defineTool('crop', { create: crop }),
  ],
  commands: [],
  panels: [],
}
