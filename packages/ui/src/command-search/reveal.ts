// SPDX-License-Identifier: Apache-2.0
// Showing a command where it lives (docs/spec/command-search.md, Acting on a result): the
// helpers the adapters share. They open menus and folds the way a person would (a click on
// the menu's button) and never run a command.
import type { SearchCommand } from './types'

/**
 * A row of a `MenuBar` model (`MenuBarAction` or `MenuBarSubmenu`, svelte/MenuBar.svelte), as
 * far as the search reads it; a submenu row has `entries`.
 */
interface MenuModelRow {
  label: string
  command?: string
  shortcut?: string
  disabled?: boolean
  entries?: readonly MenuModelEntry[]
}
export type MenuModelEntry = MenuModelRow | 'separator'
/** A menu of a `MenuBar` model (`MenuBarMenu`) */
export interface MenuModel {
  label: string
  entries?: () => readonly MenuModelEntry[]
}

/** The selector of a control by its command id (`data-command`). */
export function commandSelector(id: string, attribute = 'data-command'): string {
  return `[${attribute}="${id.replace(/["\\]/g, '\\$&')}"]`
}

/** Whether a control is shown: not inside a hidden or inert part, and drawn where it can be. */
export function isShown(element: Element): boolean {
  if (!element.isConnected || element.closest('[hidden], [inert], [aria-hidden="true"]'))
    return false
  const check = (element as HTMLElement).checkVisibility
  return typeof check === 'function' ? check.call(element) : true
}

/** The next frame (a timeout where there are no frames). */
export const frame = (): Promise<void> =>
  new Promise<void>((done) =>
    typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(() => done())
      : setTimeout(done, 16),
  )

/**
 * Waits, frame by frame, for `find` to return a control (a menu renders after its button is
 * clicked, a ribbon tab after it is switched to); null after `timeout` ms.
 */
export async function waitForElement<T extends Element>(
  find: () => T | null | undefined,
  timeout = 1500,
): Promise<T | null> {
  const end = Date.now() + timeout
  for (;;) {
    const found = find()
    if (found) return found
    if (Date.now() > end) return null
    await frame()
  }
}

/** The commands of `entries` and of their submenus, each with its path. */
function walk(
  entries: readonly MenuModelEntry[],
  path: readonly string[],
  out: SearchCommand[],
  missing: string[],
) {
  for (const entry of entries) {
    if (entry === 'separator') continue
    const place = { path, place: 'menu' as const }
    if (!entry.command) missing.push([...path, entry.label].join(' › '))
    else
      out.push({
        id: entry.command,
        name: entry.label,
        ...place,
        ...(entry.shortcut ? { shortcut: entry.shortcut } : {}),
        ...(entry.disabled ? { disabled: true } : {}),
        // a row runs when clicked; a submenu row has no action of its own
        ...(entry.entries ? {} : { direct: true }),
      })
    if (entry.entries) walk(entry.entries, [...path, entry.label], out, missing)
  }
}

/**
 * The commands of a `MenuBar` model, each with its menu (and submenu) as its path; rows
 * without a `command` are listed in `missing` (the per-editor test fails on any). With
 * `english`, the same model in English, each command gets its English name by id.
 */
export function menuBarCommands(
  menus: readonly MenuModel[],
  english?: readonly MenuModel[],
): { commands: SearchCommand[]; missing: string[] } {
  const commands: SearchCommand[] = []
  const missing: string[] = []
  for (const menu of menus) walk(menu.entries?.() ?? [], [menu.label], commands, missing)
  if (english) {
    const names = new Map(
      menuBarCommands(english).commands.map((command) => [command.id, command.name]),
    )
    for (const command of commands) {
      const name = names.get(command.id)
      if (name && name !== command.name) command.nameEn = name
    }
  }
  return { commands, missing }
}

/** The ids of the submenu rows that lead to `id` in `entries`, outermost first; null if absent. */
function submenusTo(entries: readonly MenuModelEntry[], id: string): string[] | null {
  for (const entry of entries) {
    if (entry === 'separator') continue
    if (entry.command === id) return []
    if (entry.entries) {
      const inner = submenusTo(entry.entries, id)
      if (inner) return entry.command ? [entry.command, ...inner] : null
    }
  }
  return null
}

/**
 * Opens the `MenuBar` menu that holds `id` (`bar` is the bar's `nav`, `menus` its model) and
 * every submenu on the way, as a click on each would, and returns the row; null if the model
 * has no such row or it does not render.
 */
export async function revealMenuBarRow(
  bar: Element | null | undefined,
  menus: readonly MenuModel[],
  id: string,
): Promise<HTMLElement | null> {
  if (!bar) return null
  const index = menus.findIndex((menu) => submenusTo(menu.entries?.() ?? [], id))
  if (index < 0) return null
  const button = bar.querySelectorAll<HTMLButtonElement>('.gladoffice-menubar-button')[index]
  if (!button) return null
  if (button.getAttribute('aria-expanded') !== 'true') button.click()
  const panel = await waitForElement(() =>
    button.parentElement?.querySelector<HTMLElement>(':scope > .gladoffice-menu'),
  )
  if (!panel) return null
  for (const submenu of submenusTo(menus[index]!.entries?.() ?? [], id)!) {
    const row = await waitForElement(() =>
      panel.querySelector<HTMLButtonElement>(commandSelector(submenu)),
    )
    if (!row) return null
    if (row.getAttribute('aria-expanded') !== 'true') row.click()
  }
  return waitForElement(() => panel.querySelector<HTMLElement>(commandSelector(id)))
}

/**
 * The control `id` in a toolbar `root`: the shown one, or, when it is folded into the
 * toolbar's More menu (`ToolbarOverflow`), the row there after opening that menu.
 */
export async function revealInToolbar(
  root: Element | null | undefined,
  id: string,
  attribute = 'data-command',
): Promise<HTMLElement | null> {
  if (!root) return null
  // compared as text: an id may hold what a selector engine reads otherwise ("Date & Time")
  const named = (within: ParentNode) =>
    [...within.querySelectorAll<HTMLElement>(`[${attribute}]`)].filter(
      (control) => control.getAttribute(attribute) === id,
    )
  const shown = named(root).find(isShown)
  if (shown) return shown
  const more = root.querySelector<HTMLButtonElement>('.gladoffice-toolbar-more')
  if (!more) return null
  if (more.getAttribute('aria-expanded') !== 'true') more.click()
  return waitForElement(() => {
    const menu = more.parentElement?.querySelector('.gladoffice-menu')
    return menu ? named(menu)[0] : null
  })
}

/**
 * The row `id` of the menu a menu button opens (a tool group's flyout, Zoom's menu): the
 * button's menu is opened as the keyboard opens it, ArrowDown on the button (docs/spec/
 * command-search.md, Menu buttons' rows), unless it is open already.
 */
export async function revealOpenerRow(
  root: Element,
  opener: Element | null,
  id: string,
): Promise<HTMLElement | null> {
  if (!opener) return null
  if (opener.getAttribute('aria-expanded') !== 'true')
    opener.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    )
  return waitForElement(() =>
    root.querySelector<HTMLElement>(`[role="menu"] ${commandSelector(id)}`),
  )
}
