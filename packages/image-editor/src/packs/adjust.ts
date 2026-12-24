// SPDX-License-Identifier: Apache-2.0
// The adjustments and history pack (package D): the Image menu's adjustments and the History panel
// (docs/spec/image-editor.md, Adjustments, More adjustments and History panel). The adjustments' definitions
// (`src/adjust/registry.ts`), dialogs and maths load when one is first used.
import HistoryPanel from '../HistoryPanelLazy.svelte'
import type { PictureDoc } from '../doc'
import type { CommandDef, Pack, CommandSurface, ToolContext } from '../tools/context'
import { onUse } from './load'

/** runs the adjustment `id` of the registry on the active layer: its dialog, or at once */
const runAdjustment =
  (id: string) =>
  async (ctx: ToolContext, surface?: CommandSurface): Promise<void> =>
    (await (await onUse()).adjustments()).openAdjustment(ctx, id, surface)

/**
 * why the auto adjustments cannot run on the active layer (the disabled row's tooltip, a
 * dictionary key), or null: they need an unlocked layer of plain pixels
 */
function autoRefusal(doc: PictureDoc): 'noPixels' | 'layerLocked' | null {
  const layer = doc.layers[doc.active]
  // a mask as the paint target is no picture to analyse
  if (
    !layer ||
    layer.kind ||
    layer.shape ||
    layer.text ||
    !layer.pixels.width ||
    doc.target === 'mask'
  )
    return 'noPixels'
  return doc.isLocked(layer) ? 'layerLocked' : null
}
const autoOnly = {
  enabled: (ctx: ToolContext) => !autoRefusal(ctx.doc),
  disabledTip: (ctx: ToolContext) => autoRefusal(ctx.doc),
}

/** Image › Auto Tone and Auto Color, at once (docs/spec/image-editor.md, Auto adjustments) */
const runAuto =
  (kind: 'autoTone' | 'autoColor') =>
  async (ctx: ToolContext, surface?: CommandSurface): Promise<void> =>
    (await (await onUse()).adjustments()).autoLevels(ctx, kind, surface)

const commands: CommandDef[] = [
  // Photoshop's keys for them (docs/spec/image-editor.md, Auto adjustments)
  {
    id: 'autoTone',
    name: 'autoTone',
    menu: 'image',
    shortcut: ['Mod+Shift+L'],
    ...autoOnly,
    run: runAuto('autoTone'),
  },
  {
    id: 'autoColor',
    name: 'autoColor',
    menu: 'image',
    shortcut: ['Mod+Shift+B'],
    ...autoOnly,
    run: runAuto('autoColor'),
  },
  {
    id: 'autoEnhance',
    name: 'autoEnhance',
    menu: 'image',
    dialog: true,
    ...autoOnly,
    run: async (ctx, surface) =>
      (await (await onUse()).adjustments()).openAutoEnhance(ctx, surface),
  },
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
