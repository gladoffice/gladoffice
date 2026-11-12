// SPDX-License-Identifier: Apache-2.0
// The filters pack (package J): the Filter menu's Gaussian blur, Unsharp mask, Add noise,
// Reduce noise and Pixelate (docs/spec/picture-editor.md, More adjustments and filters).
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

const commands: CommandDef[] = [
  { id: 'gaussianBlur', name: 'gaussianBlur', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/gaussian-blur')) },
  { id: 'unsharpMask', name: 'unsharpMask', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/unsharp-mask')) },
  { id: 'addNoise', name: 'addNoise', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/add-noise')) },
  { id: 'reduceNoise', name: 'reduceNoise', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/reduce-noise')) },
  { id: 'pixelate', name: 'pixelate', menu: 'filter', dialog: true, run: runFilter(() => import('../filters/pixelate')) },
]

export const filters: Pack = { tools: [], commands, panels: [] }
