// SPDX-License-Identifier: Apache-2.0
// Code & Text's command search adapter (docs/spec/command-search.md): loaded on use, when
// the quick-access Search commands button is first pressed. Its commands are read when the
// search opens from what the editor shows: the toolbar's buttons, the Outline and syntax
// menus (their MenuBar model) and the status bar's pickers. The File menu's rows and quick
// access come from the shared code.
import { normalizeLang, platformShortcuts } from '@gladoffice/i18n'
import type { MenuBarMenu } from '@gladoffice/ui/svelte/MenuBar.svelte'
import {
  isShown,
  menuBarCommands,
  revealInToolbar,
  revealMenuBarRow,
  type CommandSearchSource,
  type SearchCommand,
} from '@gladoffice/ui/command-search'
import { en, translate, type CodeKey, type CodeStrings } from './strings'

export interface CodeSearchContext {
  /** the editor's root (`.gladoffice-code`) */
  root: () => HTMLElement | undefined
  lang: () => string
  strings: () => CodeStrings
  /** the syntax menu's live MenuBar model */
  syntaxMenus: () => readonly MenuBarMenu[]
}

/** CodeMirror's Go to line (`searchKeymap`, Mod-Alt-g): a key with no button */
const GO_TO_LINE = '⌘⌥G'

const text = (element: Element) =>
  element.getAttribute('aria-label') ?? element.getAttribute('title') ?? element.textContent ?? ''

export function source(ctx: CodeSearchContext): CommandSearchSource {
  return {
    editor: 'code',
    commands() {
      const root = ctx.root()
      const strings = ctx.strings()
      const english = normalizeLang(ctx.lang()) === 'en'
      const t = (key: CodeKey) => translate(strings, key)
      const nameEn = (key: string): { nameEn?: string } =>
        !english && key in en ? { nameEn: en[key as CodeKey] } : {}
      const commands: SearchCommand[] = []
      if (!root) return commands
      // the toolbar: Outline (a Markdown file), Find, Wrap, Spelling, Preview, Syntax
      for (const control of root.querySelectorAll<HTMLButtonElement>(
        '.code-toolbar [data-command^="toolbar."]',
      )) {
        const id = control.dataset.command!
        if (!/^toolbar\.\w+$/.test(id)) continue
        const key = id.slice('toolbar.'.length)
        // the Syntax menu's button is named after the current syntax; its command is "Syntax"
        const name = key === 'syntax' ? t('syntax') : text(control).trim()
        const shortcut = /\(([^()]+)\)$/.exec(control.title)?.[1]
        commands.push({
          id,
          name,
          ...nameEn(key),
          path: [t('toolbar')],
          ...(shortcut ? { shortcut } : {}),
          ...(control.disabled ? { disabled: true } : {}),
          place: 'toolbar',
          // Run clicks a button that does its command; the Outline and Syntax menus only open
          direct: !control.hasAttribute('aria-haspopup'),
        })
      }
      // the syntax menu's rows, each a syntax to choose
      const syntax = menuBarCommands(
        ctx.syntaxMenus().map((menu) => ({ ...menu, label: t('syntax') })),
      )
      // (the syntaxes' own names are the same in every language, Plain text aside)
      for (const command of syntax.commands)
        commands.push({
          ...command,
          ...(command.id === 'toolbar.syntax.plain' ? nameEn('plainText') : {}),
          path: [t('toolbar'), ...command.path],
          direct: true,
        })
      // the status bar's pickers
      for (const [id, key] of [
        ['status.encoding', 'encodingPicker'],
        ['status.lineEnding', 'lineEndingPicker'],
      ] as const)
        if (root.querySelector(`[data-command="${id}"]`))
          commands.push({
            id,
            name: t(key),
            ...nameEn(key),
            path: [t('statusBar')],
            place: 'toolbar',
            // a picker: the encoding or line ending is chosen in its menu
            direct: false,
          })
      commands.push({
        id: 'shortcut.gotoLine',
        name: t('goToLine'),
        ...nameEn('goToLine'),
        path: [],
        shortcut: platformShortcuts(GO_TO_LINE, normalizeLang(ctx.lang())),
        place: 'shortcut',
      })
      return commands
    },
    reveal(id) {
      const root = ctx.root()
      if (!root) return null
      if (id.startsWith('toolbar.syntax.')) {
        const bar = root.querySelector('.code-syntax-bar')
        return bar && isShown(bar) ? revealMenuBarRow(bar, ctx.syntaxMenus(), id) : null
      }
      return revealInToolbar(root, id)
    },
  }
}
