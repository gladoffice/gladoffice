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

interface MusicSearchContext {
  /** the File row (MusicToolbar), inside the editor's root */
  row(): HTMLElement | undefined
  t(key: MusicKey, params?: Params): string
  lang(): string
  /** File's own rows, the Export submenu included */
  fileItems(): readonly FileMenuItem[]
  /** the bar menu (right-click): its rows' label keys, and opening it on the selected bar */
  barMenu: { keys: readonly MusicKey[]; open(): void }
}

/** the id of a bar menu row: the row's own `data-command` */
const BAR_MENU = 'music.barMenu.'

/**
 * Per-track controls, repeated on every track: the search shows the first track's, and a click
 * would act on that track only, so no Run.
 */
const TRACK_CONTROLS = [
  'music.track.mute',
  'music.track.solo',
  'music.track.settings',
  'music.track.moveUp',
  'music.track.moveDown',
  'music.track.duplicate',
  'music.track.delete',
]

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
    // the bar menu's rows (right-click): found where the menu is, opened by `reveal`; a row a
    // drawn control has too (Duplicate bar) is that control's
    for (const key of ctx.barMenu.keys)
      if (!named.has(t(key).toLowerCase()))
        commands.push({
          id: `${BAR_MENU}${key}`,
          name: t(key),
          path: [t('bars')],
          place: 'menu',
          // deleting asks nothing first
          ...(key === 'deleteBar' ? {} : { direct: true }),
        })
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

  /**
   * A folded note value (More values first, as a click would) or a row of the bar menu (the
   * menu opens on the selected bar, as a right-click does).
   */
  async function reveal(id: string): Promise<Element | null> {
    const editor = root()
    if (id.startsWith(BAR_MENU) && !editor?.querySelector(`.music-menu ${commandSelector(id)}`))
      ctx.barMenu.open()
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
    // removals that ask nothing first, and the per-track controls (they act on one track)
    noRun: ['music.deleteBar', 'music.removeSlur', ...TRACK_CONTROLS],
    fileItems: ctx.fileItems,
    more,
    reveal,
  })
}
