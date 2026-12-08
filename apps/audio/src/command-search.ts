// SPDX-License-Identifier: Apache-2.0
// The Audio editor's command search adapter (docs/spec/command-search.md), loaded on use: the
// shared `domSource` reads the toolbar (its folded groups' commands from the More menu), the
// transport and the tracks as drawn, and the Edit and Effects menus from their model; the
// Keyboard shortcuts list gives the keys no control shows.
import type { MenuBarMenu } from '@gladoffice/ui/svelte/MenuBar.svelte'
import { domSource } from '@gladoffice/ui/command-search'
import { tableCommands } from '@gladoffice/ui/shortcut-table'
import type { AudioController } from './controller.svelte'
import { en, uiLang } from './i18n'
import { AUDIO_SHORTCUT_ROWS, SHOWN } from './shortcut-rows'

interface AudioSearchContext {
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
    more: () => {
      const c = ctx.controller()
      return tableCommands(AUDIO_SHORTCUT_ROWS, SHOWN, (key) => c.t(key), en, uiLang(c.lang))
    },
  })
