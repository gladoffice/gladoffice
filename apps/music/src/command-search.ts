// SPDX-License-Identifier: Apache-2.0
// The music editor's command search (docs/spec/command-search.md, The index and the adapters),
// loaded when the search first opens: the shared reading of the editor's drawn controls and
// File's items, plus what is not drawn now (the folded note values and the Keyboard shortcuts
// list's rows). The panel's closed tabs are found by their aliases.
import {
  commandSelector,
  domSource,
  waitForElement,
  type CommandSearchSource,
  type SearchCommand,
} from '@gladoffice/ui/command-search'
import type { FileMenuItem } from '@gladoffice/ui/FileMenu.svelte'
import type { Params } from '@gladoffice/i18n'
import { en as lateEn } from './late/locales/en'
import { lateText } from './late/strings.svelte'
import { MORE_VALUES } from './NotePalette.svelte'
import { shortcutRows } from './shortcut-rows'
import { en, type MusicKey } from './strings'

export interface MusicSearchContext {
  /** the File row (MusicToolbar), inside the editor's root */
  row(): HTMLElement | undefined
  t(key: MusicKey, params?: Params): string
  lang(): string
  /** File's own rows, the Export submenu included */
  fileItems(): readonly FileMenuItem[]
}

export function source(ctx: MusicSearchContext): CommandSearchSource {
  const root = () => ctx.row()?.parentElement

  function more(): SearchCommand[] {
    const t = ctx.t
    const named = new Set<string>()
    const commands: SearchCommand[] = MORE_VALUES.map((value) => ({
      id: `music.${value.key}`,
      name: t(value.key),
      path: [t('notePalette'), t('duration'), t('moreValues')],
      shortcut: value.digit,
      place: 'toolbar' as const,
      direct: true,
    }))
    for (const command of commands) named.add(command.name.toLowerCase())
    for (const control of root()?.querySelectorAll('[data-command]') ?? [])
      named.add((control.getAttribute('aria-label') ?? '').toLowerCase())
    // the Keyboard shortcuts list's rows that no control names (Tie, Triplet are buttons)
    const english = shortcutRows(en.keyboardShortcuts)
    shortcutRows(t('keyboardShortcuts')).forEach((row, index) => {
      if (!row.keys[0] || named.has(row.label.toLowerCase())) return
      commands.push({
        id: `music.shortcut.${index}`,
        name: row.label,
        ...(english[index] ? { nameEn: english[index].label } : {}),
        path: [],
        shortcut: row.keys[0],
        place: 'shortcut',
      })
    })
    return commands
  }

  /** a folded note value: More values first, as a click would */
  async function reveal(id: string): Promise<Element | null> {
    const editor = root()
    const more = editor?.querySelector<HTMLButtonElement>(commandSelector('music.moreValues'))
    if (more && !more.disabled && more.getAttribute('aria-expanded') !== 'true') more.click()
    return waitForElement(() => editor?.querySelector(commandSelector(id)))
  }

  return domSource({
    editor: 'music',
    root,
    dictionaries: () => [
      [Object.fromEntries(Object.keys(en).map((key) => [key, ctx.t(key as MusicKey)])), en],
      [{ fit: lateText(ctx.lang(), 'fitWidthUpTo100') }, { fit: lateEn.fitWidthUpTo100 }],
    ],
    // removals that ask nothing first
    noRun: ['music.deleteBar', 'music.removeSlur'],
    fileItems: ctx.fileItems,
    more,
    reveal,
  })
}
