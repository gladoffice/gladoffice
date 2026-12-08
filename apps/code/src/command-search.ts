// SPDX-License-Identifier: Apache-2.0
// Code & Text's command search adapter (docs/spec/command-search.md), loaded on use: the
// shared `domSource` reads the toolbar and the status bar as drawn and the syntax menu from
// its model; the Keyboard shortcuts list gives CodeMirror's keys that have no button.
import { normalizeLang } from '@gladoffice/i18n'
import type { MenuBarMenu } from '@gladoffice/ui/svelte/MenuBar.svelte'
import { domSource } from '@gladoffice/ui/command-search'
import { tableCommands } from '@gladoffice/ui/shortcut-table'
import { CODE_SHORTCUT_ROWS, ROW_ENGLISH, rowLabel, SHOWN } from './shortcut-rows'
import { en, type CodeStrings } from './strings'

interface CodeSearchContext {
  root: () => HTMLElement | undefined
  lang: () => string
  strings: () => CodeStrings
  syntaxMenus: () => readonly MenuBarMenu[]
}

export const source = (ctx: CodeSearchContext) =>
  domSource({
    editor: 'code',
    root: ctx.root,
    // the syntax menu is named after the current syntax; its rows are "Syntax"'s
    menus: () => [
      {
        bar: '.code-syntax-bar',
        menus: ctx.syntaxMenus().map((menu) => ({ ...menu, label: ctx.strings().syntax })),
      },
    ],
    dictionaries: () => [[ctx.strings(), en]],
    more: () =>
      tableCommands(
        CODE_SHORTCUT_ROWS,
        SHOWN,
        (key) => rowLabel(ctx.strings(), key),
        { ...en, ...ROW_ENGLISH },
        normalizeLang(ctx.lang()),
      ),
  })
