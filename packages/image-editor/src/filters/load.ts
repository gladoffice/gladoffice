// SPDX-License-Identifier: Apache-2.0
// The filters' modules (docs/spec/image-editor.md, More adjustments and filters), each loaded
// when first needed, by the page's Filter menu and by the filter worker alike.
import type { FilterDef } from './def'

/** every filter's module (`src/filters/<name>.ts`), each loaded when its menu row is first chosen */
const filterModules = import.meta.glob<{ default: FilterDef }>([
  './*.ts',
  '!./filter.ts',
  '!./def.ts',
  '!./blur.ts',
  '!./light.ts',
  '!./load.ts',
  '!./run.ts',
  '!./*.worker.ts',
])

/**
 * The filter `src/filters/<name>.ts`. The Filter menu's rows load it through this chunk, so
 * the editor's first open holds no import of a filter (docs/spec/image-editor.md, Budgets).
 */
export async function loadFilter(name: string): Promise<FilterDef> {
  return Object.assign((await filterModules[`./${name}.ts`]!()).default, { file: name })
}
