// SPDX-License-Identifier: Apache-2.0
// The filters pack (package J): the Filter menu's Gaussian blur, Unsharp mask, Add noise,
// Reduce noise, Pixelate and the further filters (Motion blur, High pass, Median, Emboss, Find edges) (docs/spec/image-editor.md, More adjustments and filters).
// Each filter, and the dialog they share, loads when its menu row is first chosen;
// Ctrl/⌘+Alt+F (the editor's key) repeats the last one applied.
import type { FilterDef } from '../filters/filter'
import type { CommandDef, Pack, ToolContext } from '../tools/context'

/** opens the filter that `load` brings in its dialog */
const runFilter =
  (load: () => Promise<{ default: FilterDef }>) =>
  async (ctx: ToolContext): Promise<void> => {
    const [{ openFilter }, { default: def }] = await Promise.all([import('../filters/filter'), load()])
    openFilter(ctx, def)
  }

/** applies the filter that `load` brings at once, with its defaults (a filter without fields) */
const applyAtOnce =
  (load: () => Promise<{ default: FilterDef }>) =>
  async (ctx: ToolContext): Promise<void> => {
    const [{ applyFilter }, { default: def }] = await Promise.all([import('../filters/filter'), load()])
    applyFilter(ctx, def, def.defaults())
  }

const commands: CommandDef[] = [
  { id: 'gaussianBlur', name: 'gaussianBlur', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/gaussian-blur')) },
  { id: 'unsharpMask', name: 'unsharpMask', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/unsharp-mask')) },
  { id: 'addNoise', name: 'addNoise', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/add-noise')) },
  { id: 'reduceNoise', name: 'reduceNoise', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/reduce-noise')) },
  { id: 'pixelate', name: 'pixelate', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/pixelate')) },
  // Further filters (docs/spec/image-editor.md, More adjustments and filters → Further filters)
  { id: 'motionBlur', name: 'motionBlur', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/motion-blur')) },
  { id: 'highPass', name: 'highPass', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/high-pass')) },
  { id: 'median', name: 'median', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/median')) },
  { id: 'emboss', name: 'emboss', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/emboss')) },
  { id: 'findEdges', name: 'findEdges', menu: 'filter', run: applyAtOnce(() => import('../filters/find-edges')) },
]

export const filters: Pack = { tools: [], commands, panels: [] }
