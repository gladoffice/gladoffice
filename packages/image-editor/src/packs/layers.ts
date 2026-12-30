// SPDX-License-Identifier: Apache-2.0
// The layer model's keys (docs/spec/image-editor.md, Layer model): Ctrl/⌘+G puts the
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
      run: async (ctx, surface = ctx.doc.captureSurface()) => {
        const m = await model(ctx)
        const index = ctx.doc.layers.indexOf(surface.stackLayer)
        if (index < 0) return
        const n = ctx.doc.layers.filter((l) => l.kind === 'group').length + 1
        const name = ctx.t('groupName', { n })
        const { several } = ctx.doc
        if (several?.includes(surface.stackLayer))
          (await import('../layers/several')).groupLayers(ctx.doc, several, name)
        else m.groupLayer(ctx.doc, name, index)
      },
    },
    {
      id: 'ungroupLayers',
      name: 'ungroupLayers',
      menu: 'layer',
      shortcut: ['Mod+Shift+G'],
      run: async (ctx, surface = ctx.doc.captureSurface()) => {
        const m = await model(ctx)
        if (ctx.doc.layers.includes(surface.stackLayer)) m.ungroup(ctx.doc, surface.stackLayer)
      },
    },
  ],
  panels: [],
}
