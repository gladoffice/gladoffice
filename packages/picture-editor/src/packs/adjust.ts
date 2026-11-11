// SPDX-License-Identifier: Apache-2.0
// The adjustments and history pack (package D): the Image menu's adjustments and the History panel
// (docs/spec/picture-editor.md, Adjustments and History panel). The adjustments' dialogs and
// maths (`src/adjust/`) load when one is first used.
import HistoryPanel from '../HistoryPanel.svelte'
import type { CommandDef, Pack, ToolContext } from '../tools/context'

const sliders =
  (kind: 'brightnessContrast' | 'hueSaturation') =>
  async (ctx: ToolContext): Promise<void> => {
    const { default: Sliders } = await import('../adjust/Sliders.svelte')
    ctx.dialog(Sliders, { kind })
  }

/** Invert colours and Desaturate: at once, one undo step */
const now =
  (id: 'invertColors' | 'desaturate') =>
  async (ctx: ToolContext): Promise<void> => {
    const [maths, { apply }] = await Promise.all([import('../adjust/maths'), import('../adjust/session.svelte')])
    apply(ctx, id, maths[id])
  }

const commands: CommandDef[] = [
  { id: 'brightnessContrast', name: 'brightnessContrast', menu: 'image', run: sliders('brightnessContrast') },
  { id: 'hueSaturation', name: 'hueSaturation', menu: 'image', shortcut: ['Mod+U'], run: sliders('hueSaturation') },
  {
    id: 'curves',
    name: 'curves',
    menu: 'image',
    shortcut: ['Mod+M', 'Mod+L'],
    run: async (ctx) => {
      const { default: Curves } = await import('../adjust/Curves.svelte')
      ctx.dialog(Curves, {})
    },
  },
  { id: 'invertColors', name: 'invertColors', menu: 'image', shortcut: ['Mod+I'], run: now('invertColors') },
  { id: 'desaturate', name: 'desaturate', menu: 'image', shortcut: ['Mod+Shift+U'], run: now('desaturate') },
]

export const adjust: Pack = {
  tools: [],
  commands,
  panels: [{ id: 'history', name: 'history', component: HistoryPanel }],
}
