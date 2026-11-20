// SPDX-License-Identifier: Apache-2.0
// The music editor's command search (docs/spec/command-search.md, The index and the adapters),
// loaded when the search first opens: the shared reading of the editor's drawn controls, plus
// what is not drawn now (File › Export ▸, the panel's other tabs, the folded note values, the
// right-click-only rows and the Keyboard shortcuts list's rows).
import {
  commandSelector,
  domSource,
  revealFileMenuRow,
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

/** The panel's controls by tab, drawn only while their tab is open (Panel, MarksPanel). */
const PANEL: Readonly<Record<'tracks' | 'song' | 'marks', readonly MusicKey[]>> = {
  tracks: ['addTrack'],
  song: ['newSection'],
  marks: [
    'addSlur',
    'removeSlur',
    'dynamic',
    'hairpin',
    'ornament',
    'tremolo',
    'technique',
    'ottava',
    'lyrics',
    'expressionText',
    'rehearsalMark',
  ],
}
/** of those, the values chosen in place (no Run) */
const FIELDS = new Set([
  'dynamic',
  'hairpin',
  'ornament',
  'tremolo',
  'technique',
  'ottava',
  'expressionText',
  'rehearsalMark',
])
/** the bar's right-click menu's rows that no button does (MusicEditor.svelte, the bar menu) */
const CONTEXT_ONLY: readonly MusicKey[] = ['addBarBefore', 'pasteAsNewBars']

export function source(ctx: MusicSearchContext): CommandSearchSource {
  const root = () => ctx.row()?.parentElement
  const exports = () =>
    ctx
      .fileItems()
      .flatMap((item) => (item.children ?? []).map((child) => ({ child, parent: item })))
  const tabOf = (id: string) =>
    (Object.keys(PANEL) as (keyof typeof PANEL)[]).find((tab) =>
      PANEL[tab].some((key) => id === `music.${key}`),
    )

  function more(): SearchCommand[] {
    const t = ctx.t
    const file =
      ctx.row()?.querySelector('.gladoffice-file-menu-trigger')?.textContent?.trim() ?? ''
    const named = new Set<string>()
    const commands: SearchCommand[] = [
      ...exports().map(({ child, parent }) => ({
        id: child.command!,
        name: child.label,
        path: [file, parent.label],
        place: 'menu' as const,
        direct: true,
      })),
      ...(Object.entries(PANEL) as [keyof typeof PANEL, readonly MusicKey[]][]).flatMap(
        ([tab, keys]) =>
          keys.map((key) => ({
            id: `music.${key}`,
            name: t(key),
            path: [t('panel'), t(tab)],
            place: 'ribbon' as const,
            ...(FIELDS.has(key) || key === 'removeSlur' ? {} : { direct: true }),
          })),
      ),
      ...MORE_VALUES.map((value) => ({
        id: `music.${value.key}`,
        name: t(value.key),
        path: [t('notePalette'), t('duration'), t('moreValues')],
        shortcut: value.digit,
        place: 'toolbar' as const,
        direct: true,
      })),
      ...CONTEXT_ONLY.map((key) => ({
        id: `music.context.${key}`,
        name: t(key),
        path: [],
        place: 'context' as const,
      })),
    ]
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

  async function reveal(id: string): Promise<Element | null> {
    const editor = root()
    const exported = exports().find(({ child }) => child.command === id)
    const group = ctx.row()?.querySelector('.gladoffice-quick-access')
    if (exported) return group ? revealFileMenuRow(group, id, exported.parent.command) : null
    if (!editor) return null
    // a panel control: its tab first; a folded note value: More values first, as a click would
    const tab = tabOf(id)
    const opener = editor.querySelector<HTMLButtonElement>(
      commandSelector(tab ? `music.tab.${tab}` : 'music.moreValues'),
    )
    const open = tab
      ? opener?.getAttribute('aria-selected') === 'true'
      : opener?.getAttribute('aria-expanded') === 'true'
    if (opener && !opener.disabled && !open) opener.click()
    return waitForElement(() => editor.querySelector(commandSelector(id)))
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
    more,
    reveal,
  })
}
