// SPDX-License-Identifier: Apache-2.0
// The shell's own controls for the assistant's find_control and show_control (docs/spec/
// command-search.md, The assistant asks where): the generic adapter over the header and Home,
// as an editor's search reads its controls. Loaded with the workspace control.
import type { FoundControl, ShownControl } from '@gladoffice/platform'
import { domSource } from '@gladoffice/ui/command-search'
import {
  findControlsIn,
  showControlIn,
  stringsFor,
  type SearchTarget,
} from '@gladoffice/ui/command-search/assistant'
import { en } from '../i18n/en'
import { currentLang, shownStrings } from '../i18n/runtime.svelte'

/** The header's controls: each one's stable `id` is its command id. */
const HEADER = '.shell-bar'
const BY_ID = `${HEADER} :is(button, a, summary)[id]:not([role="tab"], [role^="menuitem"])`

function target(): SearchTarget {
  return {
    source: domSource({
      editor: 'shell',
      root: () => document.body,
      byId: BY_ID,
      // an editor drawn in the page and the dock are not the shell's controls
      skip: '.editor-panel *, #agent-dock *',
      dictionaries: () => [[shownStrings(), en]],
    }),
    group: null,
    lang: currentLang(),
  }
}

/** The header's controls are in the top bar: their path says so. */
async function placed<T extends FoundControl>(controls: T[]): Promise<T[]> {
  const topBar = (await stringsFor(currentLang())).topBar
  return controls.map((control) =>
    document.getElementById(control.id)?.closest(HEADER)
      ? { ...control, path: [topBar, ...control.path] }
      : control,
  )
}

export async function findShellControls(query: string, limit: number): Promise<FoundControl[]> {
  return placed(await findControlsIn(target(), query, limit))
}

export async function showShellControl(id: string): Promise<ShownControl | undefined> {
  const shown = await showControlIn(target(), id)
  return shown && (await placed([shown]))[0]
}
