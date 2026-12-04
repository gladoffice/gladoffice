// SPDX-License-Identifier: Apache-2.0
// The pixel art pack (docs/spec/image-editor.md, Pixel art): the Pencil, and the pixel options
// after the selections', the eraser's and the Move tool's own. Each loads on first use.
import type { Pack } from '../tools/context'
import { defineTool, type ToolId } from '../tools/registry'

const option = (tool: ToolId, which: 'antiAlias' | 'eraser' | 'snap') => ({
  tool,
  load: () => import('../pixel/options').then((m) => m.optionFor(which)),
})

export const pixel: Pack = {
  tools: [
    defineTool('pencil', { load: () => import('../pixel/pencil.svelte').then((m) => m.pencil) }),
  ],
  commands: [],
  panels: [],
  options: [
    ...(['selectRect', 'selectEllipse', 'lasso', 'lassoPolygon', 'lassoMagnetic'] as const).map(
      (t) => option(t, 'antiAlias'),
    ),
    option('eraser', 'eraser'),
    option('move', 'snap'),
  ],
}
