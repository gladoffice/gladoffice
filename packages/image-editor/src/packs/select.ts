// SPDX-License-Identifier: Apache-2.0
// The selection and crop pack (package A): Ellipse select, Polygonal lasso, Magnetic lasso
// and Crop (docs/spec/image-editor.md, Selection tools). Each tool loads when it is first
// chosen.
import type { Pack } from '../tools/context'
import { defineTool } from '../tools/registry'
import { onUse } from './load'

export const select: Pack = {
  tools: [
    defineTool('selectEllipse', { load: () => onUse().then((m) => m.ellipse()) }),
    defineTool('lassoPolygon', { load: () => onUse().then((m) => m.polygonLasso()) }),
    defineTool('lassoMagnetic', { load: () => onUse().then((m) => m.magnetic()) }),
    defineTool('crop', { load: () => onUse().then((m) => m.crop()) }),
  ],
  commands: [],
  panels: [],
}
