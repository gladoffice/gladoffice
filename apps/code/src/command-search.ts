// SPDX-License-Identifier: Apache-2.0
// Code & Text's command search adapter (docs/spec/command-search.md), loaded on use: the
// shared `domSource` reads the toolbar and the status bar as drawn and the syntax menu from
// its model; here only CodeMirror's Go to line, a key with no button.
import { normalizeLang, platformShortcuts } from '@gladoffice/i18n'
import type { MenuBarMenu } from '@gladoffice/ui/svelte/MenuBar.svelte'
import { domSource } from '@gladoffice/ui/command-search'
import { en, type CodeStrings } from './strings'

export interface CodeSearchContext {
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
    // pickers: the encoding or line ending is chosen in their menus
    noRun: ['status.encoding', 'status.lineEnding'],
    more: () => [
      {
        id: 'shortcut.gotoLine',
        name: ctx.strings().goToLine,
        path: [],
        // CodeMirror's searchKeymap: Mod-Alt-g
        shortcut: platformShortcuts('⌘⌥G', normalizeLang(ctx.lang())),
        place: 'shortcut',
      },
    ],
  })
