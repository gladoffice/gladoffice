// SPDX-License-Identifier: Apache-2.0
// The pixel art pack (docs/spec/image-editor.md, Pixel art): the Pencil, and the pixel options
// after the selections', the eraser's and the Move tool's own. Each loads on first use.
import type { Pack } from '../tools/context'
import { defineTool, type ToolId } from '../tools/registry'
import { onUse } from './load'

const option = (tool: ToolId, which: 'antiAlias' | 'eraser' | 'snap') => ({
  tool,
  load: () => onUse().then(async (m) => (await m.pixelOptions()).optionFor(which)),
})

export const pixel: Pack = {
  tools: [defineTool('pencil', { load: () => onUse().then((m) => m.pencil()) })],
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
