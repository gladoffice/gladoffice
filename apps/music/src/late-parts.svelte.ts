// SPDX-License-Identifier: Apache-2.0
// The editor's parts that load right after its first open, not in it (quality.md, Budgets;
// likelyAfterOpen in apps/web/src/shell-registry.ts): the editor draws each once it is in.
import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'

export const late = {
  ChordEditor: lazyPart(() => import('./ChordEditor.svelte')),
  BarMenu: lazyPart(() => import('./BarMenu.svelte')),
  DrumGrid: lazyPart(() => import('./DrumGrid.svelte')),
  IssueList: lazyPart(() => import('./IssueList.svelte')),
  MarksPanel: lazyPart(() => import('./MarksPanel.svelte')),
  MasterPanel: lazyPart(() => import('./MasterPanel.svelte')),
  TrackTab: lazyPart(() => import('./TrackTab.svelte')),
}
// a failure here is silent: `need` loads the part again when it is used
for (const part of Object.values(late)) part.load().catch(() => {})
