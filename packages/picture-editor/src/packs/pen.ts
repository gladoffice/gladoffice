// SPDX-License-Identifier: Apache-2.0
// The pen pack (package G, pen part): the Pen tool and its work path
// (docs/spec/picture-editor.md, More selection tools). It loads when it is first chosen.
import type { Pack } from '../tools/context'
import { defineTool } from '../tools/registry'

export const pen: Pack = {
  tools: [defineTool('pen', { load: () => import('../tools/pen').then((m) => m.pen) })],
  commands: [],
  panels: [],
}
