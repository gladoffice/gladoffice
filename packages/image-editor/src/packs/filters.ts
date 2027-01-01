// SPDX-License-Identifier: Apache-2.0
// The filters pack (package J): the Filter menu's Gaussian blur, Unsharp mask, Add noise,
// Film grain, Reduce noise, Pixelate, Vignette and the further filters (Motion blur, High pass, Median, Emboss, Find edges) (docs/spec/image-editor.md, More adjustments and filters),
// and the photo fixes beside their twins (Blur Background, Remove Scratches & Dust).
// Each filter, and the dialog they share, loads when its menu row is first chosen;
// Ctrl/⌘+Alt+F (the editor's key) repeats the last one applied.
import type { CommandDef, CommandSurface, Pack, ToolContext } from '../tools/context'
import { onUse } from './load'

const kebab = (id: string): string => id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)

/** the filter `src/filters/<id in kebab case>.ts` in its dialog (filters/filter.ts loads it) */
const filter = (id: CommandDef['name']): CommandDef => ({
  id,
  name: id,
  menu: 'filter',
  dialog: true,
  run: async (ctx, surface) => {
    const { loadFilter, openFilter } = await (await onUse()).filter()
    openFilter(ctx, await loadFilter(kebab(id)), surface)
  },
})

/** applies the filter `src/filters/<name>.ts` at once, with its defaults (a filter without fields) */
const applyAtOnce =
  (name: string) =>
  async (ctx: ToolContext, surface?: CommandSurface): Promise<void> => {
    const { filterLayer, loadFilter } = await (await onUse()).filter()
    const def = await loadFilter(name)
    await filterLayer(ctx, def, def.defaults(), surface)
  }

const commands: CommandDef[] = [
  filter('gaussianBlur'),
  // it finds the subject before its dialog opens
  {
    id: 'blurBackground',
    name: 'blurBackground',
    menu: 'filter',
    dialog: true,
    run: async (ctx, surface) =>
      (await (await onUse()).blurBackground()).blurBackground(ctx, surface),
  },
  filter('unsharpMask'),
  filter('addNoise'),
  filter('filmGrain'),
  filter('reduceNoise'),
  filter('removeScratches'),
  filter('smoothSkin'),
  // it finds the sky before its dialog opens
  {
    id: 'replaceSky',
    name: 'replaceSky',
    menu: 'filter',
    dialog: true,
    run: async (ctx, surface) => (await (await onUse()).replaceSky()).replaceSky(ctx, surface),
  },
  filter('pixelate'),
  filter('vignette'),
  // Further filters (docs/spec/image-editor.md, More adjustments and filters → Further filters)
  filter('motionBlur'),
  filter('highPass'),
  filter('median'),
  filter('emboss'),
  { id: 'findEdges', name: 'findEdges', menu: 'filter', run: applyAtOnce('find-edges') },
  // Light and style effects (docs/spec/image-editor.md, More adjustments and filters)
  filter('lightLeak'),
  filter('flare'),
  filter('rainbow'),
  filter('halation'),
  filter('halftone'),
  filter('glitch'),
  filter('pencilSketch'),
  filter('comic'),
]

export const filters: Pack = { tools: [], commands, panels: [] }
