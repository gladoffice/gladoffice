// SPDX-License-Identifier: Apache-2.0
// The filters pack (package J): the Filter menu's Gaussian blur, Unsharp mask, Add noise,
// Film grain, Reduce noise, Pixelate, Vignette and the further filters (Motion blur, High pass, Median, Emboss, Find edges) (docs/spec/image-editor.md, More adjustments and filters),
// and the photo fixes beside their twins (Blur Background, Remove Scratches & Dust).
// Each filter, and the dialog they share, loads when its menu row is first chosen;
// Ctrl/⌘+Alt+F (the editor's key) repeats the last one applied.
import type { CommandDef, CommandSurface, Pack, ToolContext } from '../tools/context'

/** opens the filter `src/filters/<name>.ts` in its dialog (filters/filter.ts loads it) */
const runFilter =
  (name: string) =>
  async (ctx: ToolContext, surface?: CommandSurface): Promise<void> => {
    const { loadFilter, openFilter } = await import('../filters/filter')
    openFilter(ctx, await loadFilter(name), surface)
  }

/** applies the filter `src/filters/<name>.ts` at once, with its defaults (a filter without fields) */
const applyAtOnce =
  (name: string) =>
  async (ctx: ToolContext, surface?: CommandSurface): Promise<void> => {
    const { filterLayer, loadFilter } = await import('../filters/filter')
    const def = await loadFilter(name)
    await filterLayer(ctx, def, def.defaults(), surface)
  }

const commands: CommandDef[] = [
  {
    id: 'gaussianBlur',
    name: 'gaussianBlur',
    menu: 'filter',
    dialog: true,
    run: runFilter('gaussian-blur'),
  },
  // it finds the subject before its dialog opens
  {
    id: 'blurBackground',
    name: 'blurBackground',
    menu: 'filter',
    dialog: true,
    run: async (ctx, surface) =>
      (await import('../photo/blur-background-command')).blurBackground(ctx, surface),
  },
  {
    id: 'unsharpMask',
    name: 'unsharpMask',
    menu: 'filter',
    dialog: true,
    run: runFilter('unsharp-mask'),
  },
  { id: 'addNoise', name: 'addNoise', menu: 'filter', dialog: true, run: runFilter('add-noise') },
  {
    id: 'filmGrain',
    name: 'filmGrain',
    menu: 'filter',
    dialog: true,
    run: runFilter('film-grain'),
  },
  {
    id: 'reduceNoise',
    name: 'reduceNoise',
    menu: 'filter',
    dialog: true,
    run: runFilter('reduce-noise'),
  },
  {
    id: 'removeScratches',
    name: 'removeScratches',
    menu: 'filter',
    dialog: true,
    run: runFilter('remove-scratches'),
  },
  { id: 'pixelate', name: 'pixelate', menu: 'filter', dialog: true, run: runFilter('pixelate') },
  { id: 'vignette', name: 'vignette', menu: 'filter', dialog: true, run: runFilter('vignette') },
  // Further filters (docs/spec/image-editor.md, More adjustments and filters → Further filters)
  {
    id: 'motionBlur',
    name: 'motionBlur',
    menu: 'filter',
    dialog: true,
    run: runFilter('motion-blur'),
  },
  { id: 'highPass', name: 'highPass', menu: 'filter', dialog: true, run: runFilter('high-pass') },
  { id: 'median', name: 'median', menu: 'filter', dialog: true, run: runFilter('median') },
  { id: 'emboss', name: 'emboss', menu: 'filter', dialog: true, run: runFilter('emboss') },
  { id: 'findEdges', name: 'findEdges', menu: 'filter', run: applyAtOnce('find-edges') },
]

export const filters: Pack = { tools: [], commands, panels: [] }
