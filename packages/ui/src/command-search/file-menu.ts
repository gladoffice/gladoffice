// SPDX-License-Identifier: Apache-2.0
// The File menu and quick access in every editor's search (docs/spec/command-search.md, The
// index and the adapters): read from the shared File menu's rows, which are always drawn
// (its panel is a closed popover), and from quick access's own buttons.
import { format, isLang } from '@gladoffice/i18n'
import type {} from '../file-menu-host'
import type { SearchCommand } from './types'
import { en } from './locales/en'
import { commandSelector, waitForElement } from './reveal'
import type { SearchStrings } from './strings'

/** the File menu's Save As… row, and the id prefix of the "Save as <type>" entries made for it */
const SAVE_AS_ROW = 'file-menu.saveAs'
const SAVE_TYPE_PREFIX = `${SAVE_AS_ROW}.`

/** The File menu row that shows `id`: Save As… for a "Save as <type>" entry, else its own. */
export const shownRow = (id: string) => (id.startsWith(SAVE_TYPE_PREFIX) ? SAVE_AS_ROW : id)

/** The File menu of the editor that holds the quick-access `group`: the nearest one up. */
function fileMenuOf(group: Element): HTMLElement | null {
  for (let at = group.parentElement; at; at = at.parentElement) {
    const menu = at.querySelector<HTMLElement>('.gladoffice-file-menu')
    if (menu) return menu
  }
  return null
}

const text = (element: Element | null | undefined) => element?.textContent?.trim() ?? ''

/**
 * The "Save as <type>" entries (docs/spec/command-search.md, Save as and export types): one
 * per type the shell offers the File menu, shown as File › Save As…, whose Run asks the shell
 * for that Save As with the type selected.
 */
function saveTypeCommands(
  saveAs: SearchCommand,
  strings: SearchStrings,
  lang: string,
): SearchCommand[] {
  const code = isLang(lang) ? lang : 'en'
  return (globalThis.gladofficeFileMenu?.saveTypes ?? []).map((type) => {
    const name = format(strings.saveAsType, { format: type.label }, code)
    const nameEn = format(en.saveAsType, { format: type.labelEn ?? type.label }, 'en')
    return {
      id: `${SAVE_TYPE_PREFIX}${type.id}`,
      name,
      ...(nameEn === name ? {} : { nameEn }),
      path: [...saveAs.path, saveAs.name],
      ...(saveAs.disabled ? { disabled: true } : {}),
      place: 'menu',
      direct: true,
      saveType: type.id,
    }
  })
}

/** The File menu's rows and quick access's Save, Undo and Redo as commands. */
export function sharedCommands(
  group: Element,
  strings: SearchStrings,
  lang: string,
): SearchCommand[] {
  const commands: SearchCommand[] = []
  const menu = fileMenuOf(group)
  const file = text(menu?.querySelector('.gladoffice-file-menu-trigger'))
  const panel = menu?.querySelector('.gladoffice-file-menu-panel')
  for (const row of panel?.querySelectorAll<HTMLElement>(':scope > [data-command]') ?? []) {
    const label = row.querySelector('.gladoffice-file-menu-label')
    const check = text(label?.querySelector('.gladoffice-file-menu-check'))
    const shortcut = text(row.querySelector('.gladoffice-file-menu-key'))
    const command: SearchCommand = {
      id: row.dataset.command!,
      name: text(label).slice(check.length).trim(),
      path: [file],
      ...(shortcut ? { shortcut } : {}),
      ...((row as HTMLButtonElement).disabled ? { disabled: true } : {}),
      place: 'menu',
      // a row acts when clicked (a dialog or picker may follow, as a click does); a submenu
      // parent (Open with) has no action of its own
      ...(row.hasAttribute('aria-haspopup') ? {} : { direct: true }),
    }
    commands.push(command)
    // the types of Save As go right after it
    if (command.id === SAVE_AS_ROW) commands.push(...saveTypeCommands(command, strings, lang))
  }
  for (const button of group.querySelectorAll<HTMLButtonElement>(
    ':scope > .gladoffice-quick-access-button[data-command]:not([data-command="quick.search"])',
  )) {
    const tip = button.title || button.dataset.tip || ''
    const shortcut = /\(([^()]+)\)$/.exec(tip)?.[1]
    commands.push({
      id: button.dataset.command!,
      name: button.getAttribute('aria-label') ?? '',
      path: [strings.quickAccess],
      ...(shortcut ? { shortcut } : {}),
      ...(button.disabled ? { disabled: true } : {}),
      place: 'toolbar',
      direct: true,
    })
  }
  return commands
}

/**
 * Opens the File menu and returns its row `id`; with `parent`, the command id of the row
 * whose submenu holds it (Docs' File › Export), opens that submenu too.
 */
export async function revealFileMenuRow(
  group: Element,
  id: string,
  parent?: string,
): Promise<HTMLElement | null> {
  const menu = fileMenuOf(group)
  const trigger = menu?.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')
  if (!menu || !trigger) return null
  if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click()
  if (!parent) return menu.querySelector<HTMLElement>(commandSelector(id))
  const row = menu.querySelector<HTMLButtonElement>(commandSelector(parent))
  if (!row) return null
  if (row.getAttribute('aria-expanded') !== 'true') row.click()
  return waitForElement(() => menu.querySelector<HTMLElement>(commandSelector(id)))
}
