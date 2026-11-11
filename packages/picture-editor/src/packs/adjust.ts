// SPDX-License-Identifier: Apache-2.0
// The adjustments and history pack (package D): the Image menu's adjustments and the History panel
// (docs/spec/picture-editor.md, Adjustments and History panel). The adjustments' definitions
// (`src/adjust/registry.ts`), dialogs and maths load when one is first used.
import HistoryPanel from '../HistoryPanel.svelte'
import type { CommandDef, Pack, ToolContext } from '../tools/context'

/** runs the adjustment `id` of the registry on the active layer: its dialog, or at once */
export const runAdjustment =
  (id: string) =>
  async (ctx: ToolContext): Promise<void> =>
    (await import('../adjust/session.svelte')).openAdjustment(ctx, id)

const commands: CommandDef[] = [
  { id: 'brightnessContrast', name: 'brightnessContrast', menu: 'image', dialog: true, run: runAdjustment('brightnessContrast') },
  { id: 'hueSaturation', name: 'hueSaturation', menu: 'image', dialog: true, shortcut: ['Mod+U'], run: runAdjustment('hueSaturation') },
  // Ctrl/⌘+L is Levels' from the full editor on (docs/spec/picture-editor.md, More adjustments)
  { id: 'curves', name: 'curves', menu: 'image', dialog: true, shortcut: ['Mod+M'], run: runAdjustment('curves') },
  { id: 'invertColors', name: 'invertColors', menu: 'image', shortcut: ['Mod+I'], run: runAdjustment('invertColors') },
  { id: 'desaturate', name: 'desaturate', menu: 'image', shortcut: ['Mod+Shift+U'], run: runAdjustment('desaturate') },
]

export const adjust: Pack = {
  tools: [],
  commands,
  panels: [{ id: 'history', name: 'history', component: HistoryPanel }],
}
