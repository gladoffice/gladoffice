// SPDX-License-Identifier: Apache-2.0
// The adjustments and history pack (package D): the Image menu's adjustments and the History panel
// (docs/spec/image-editor.md, Adjustments, More adjustments and History panel). The adjustments' definitions
// (`src/adjust/registry.ts`), dialogs and maths load when one is first used.
import HistoryPanel from '../HistoryPanelLazy.svelte'
import type { CommandDef, Pack, CommandSurface, ToolContext } from '../tools/context'

/** runs the adjustment `id` of the registry on the active layer: its dialog, or at once */
const runAdjustment =
  (id: string) =>
  async (ctx: ToolContext, surface?: CommandSurface): Promise<void> =>
    (await import('../adjust/session.svelte')).openAdjustment(ctx, id, surface)

const commands: CommandDef[] = [
  {
    id: 'brightnessContrast',
    name: 'brightnessContrast',
    menu: 'image',
    dialog: true,
    run: runAdjustment('brightnessContrast'),
  },
  {
    id: 'hueSaturation',
    name: 'hueSaturation',
    menu: 'image',
    dialog: true,
    shortcut: ['Mod+U'],
    run: runAdjustment('hueSaturation'),
  },
  // Ctrl/⌘+L is Levels' from the full editor on (docs/spec/image-editor.md, More adjustments)
  {
    id: 'curves',
    name: 'curves',
    menu: 'image',
    dialog: true,
    shortcut: ['Mod+M'],
    run: runAdjustment('curves'),
  },
  {
    id: 'invertColors',
    name: 'invertColors',
    menu: 'image',
    shortcut: ['Mod+I'],
    run: runAdjustment('invertColors'),
  },
  {
    id: 'desaturate',
    name: 'desaturate',
    menu: 'image',
    shortcut: ['Mod+Shift+U'],
    run: runAdjustment('desaturate'),
  },
  // More adjustments (docs/spec/image-editor.md, Full image editor)
  {
    id: 'levels',
    name: 'levels',
    menu: 'image',
    dialog: true,
    shortcut: ['Mod+L'],
    run: runAdjustment('levels'),
  },
  {
    id: 'colorBalance',
    name: 'colorBalance',
    menu: 'image',
    dialog: true,
    shortcut: ['Mod+B'],
    run: runAdjustment('colorBalance'),
  },
  {
    id: 'blackAndWhite',
    name: 'blackAndWhite',
    menu: 'image',
    dialog: true,
    run: runAdjustment('blackAndWhite'),
  },
  {
    id: 'threshold',
    name: 'threshold',
    menu: 'image',
    dialog: true,
    run: runAdjustment('threshold'),
  },
  {
    id: 'gradientMap',
    name: 'gradientMap',
    menu: 'image',
    dialog: true,
    run: runAdjustment('gradientMap'),
  },
  // Further adjustments (docs/spec/image-editor.md, More adjustments and filters → Further adjustments)
  {
    id: 'hslRanges',
    name: 'hslRanges',
    menu: 'image',
    dialog: true,
    run: runAdjustment('hslRanges'),
  },
  {
    id: 'photoFilter',
    name: 'photoFilter',
    menu: 'image',
    dialog: true,
    run: runAdjustment('photoFilter'),
  },
  {
    id: 'temperatureTint',
    name: 'temperatureTint',
    menu: 'image',
    dialog: true,
    run: runAdjustment('temperatureTint'),
  },
  {
    id: 'channelMixer',
    name: 'channelMixer',
    menu: 'image',
    dialog: true,
    run: runAdjustment('channelMixer'),
  },
  {
    id: 'selectiveColor',
    name: 'selectiveColor',
    menu: 'image',
    dialog: true,
    run: runAdjustment('selectiveColor'),
  },
]

export const adjust: Pack = {
  tools: [],
  commands,
  panels: [{ id: 'history', name: 'history', component: HistoryPanel }],
}
