// SPDX-License-Identifier: Apache-2.0
// The Subtitle editor's command search adapter (docs/spec/command-search.md), loaded on use.
import type { MenuBarMenu } from '@gladoffice/ui/svelte/MenuBar.svelte'
import { domSource } from '@gladoffice/ui/command-search'
import { tableCommands } from '@gladoffice/ui/shortcut-table'
import type { SubtitleController } from './controller.svelte'
import { en, uiLang } from './i18n'
import { SHOWN, SUBTITLE_SHORTCUT_ROWS } from './shortcut-rows'

interface SubtitleSearchContext {
  root: () => HTMLElement | undefined
  controller: () => SubtitleController
  menus: () => readonly MenuBarMenu[]
}

export const source = (ctx: SubtitleSearchContext) =>
  domSource({
    editor: 'subtitles',
    root: ctx.root,
    menus: () => [{ bar: '.su-menus', menus: ctx.menus() }],
    dictionaries: () => [[ctx.controller().strings, en]],
    // it removes cues at once, with nothing to confirm
    noRun: ['toolbar.deleteCues'],
    more: () => {
      const c = ctx.controller()
      return tableCommands(SUBTITLE_SHORTCUT_ROWS, SHOWN, (key) => c.t(key), en, uiLang(c.lang))
    },
  })
