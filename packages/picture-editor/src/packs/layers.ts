// SPDX-License-Identifier: Apache-2.0
// The layer model's keys (docs/spec/picture-editor.md, Layer model): Ctrl/⌘+G puts the
// active layer into a new group, Ctrl/⌘+Shift+G ungroups. The model (`src/layers/`) loads on
// first use; the editor then shows the full Layers panel.
import type { Pack, ToolContext } from '../tools/context'

const model = async (ctx: ToolContext) => {
  const m = await import('../layers/model')
  m.install(ctx.doc)
  return m
}

export const layers: Pack = {
  tools: [],
  commands: [
    {
      id: 'groupLayers',
      name: 'groupLayers',
      menu: 'layer',
      shortcut: ['Mod+G'],
      run: async (ctx) => {
        const n = ctx.doc.layers.filter((l) => l.kind === 'group').length + 1
        ;(await model(ctx)).groupLayer(ctx.doc, ctx.t('groupName', { n }))
      },
    },
    {
      id: 'ungroupLayers',
      name: 'ungroupLayers',
      menu: 'layer',
      shortcut: ['Mod+Shift+G'],
      run: async (ctx) => (await model(ctx)).ungroup(ctx.doc),
    },
  ],
  panels: [],
}
