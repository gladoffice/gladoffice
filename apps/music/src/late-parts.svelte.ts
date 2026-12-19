// SPDX-License-Identifier: Apache-2.0
// The editor's parts that load right after its first open, not in it (quality.md, Budgets;
// likelyAfterOpen in apps/web/src/shell-registry.ts): the editor draws each once it is in.
import type ChordEditor from './ChordEditor.svelte'
import type BarMenu from './BarMenu.svelte'

class LateParts {
  ChordEditor = $state.raw<typeof ChordEditor>()
  BarMenu = $state.raw<typeof BarMenu>()
}

export const late = new LateParts()
void import('./ChordEditor.svelte').then((module) => (late.ChordEditor = module.default))
void import('./BarMenu.svelte').then((module) => (late.BarMenu = module.default))
