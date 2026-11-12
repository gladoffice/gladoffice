// SPDX-License-Identifier: Apache-2.0
// The text pack (package I): vertical text, stroke and shadow in the Text options
// (docs/spec/picture-editor.md, Text). The options load when the Text tool is first chosen;
// the drawing (src/text/draw.ts) when a text that uses them is committed.
import type { Pack } from '../tools/context'

export const text2: Pack = {
  tools: [],
  commands: [],
  panels: [],
  options: [{ tool: 'text', load: () => import('../text/TextOptions.svelte').then((m) => m.default) }],
}
