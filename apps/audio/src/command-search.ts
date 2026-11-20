// SPDX-License-Identifier: Apache-2.0
// The Audio editor's command search adapter (docs/spec/command-search.md), loaded on use: the
// shared `domSource` reads the toolbar (its folded groups' commands from the More menu), the
// transport and the tracks as drawn, and the Edit and Effects menus from their model.
import type { MenuBarMenu } from '@gladoffice/ui/svelte/MenuBar.svelte'
import { domSource } from '@gladoffice/ui/command-search'
import type { AudioController } from './controller.svelte'
import { en } from './i18n'

export interface AudioSearchContext {
  root: () => HTMLElement | undefined
  controller: () => AudioController
  menus: () => readonly MenuBarMenu[]
}

export const source = (ctx: AudioSearchContext) =>
  domSource({
    editor: 'audio',
    root: ctx.root,
    menus: () => [{ bar: '.au-menus', menus: ctx.menus() }],
    dictionaries: () => [[ctx.controller().strings, en]],
    // they remove sound or a track at once, with nothing to confirm
    noRun: ['toolbar.delete', 'track.remove'],
  })
