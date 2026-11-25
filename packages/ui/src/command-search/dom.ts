// SPDX-License-Identifier: Apache-2.0
// The generic adapter (docs/spec/command-search.md, The index and the adapters): an editor's
// commands read from what it draws and from its menu bar models, so an editor's own adapter
// is a few lines of data. Every control with a `data-command` in the editor's root is a
// command: its name, shortcut, disabled state, place and whether Run may click it come from
// the control itself.
import {
  isShown,
  menuBarCommands,
  revealInToolbar,
  revealMenuBarRow,
  revealOpenerRow,
  type MenuModel,
} from './reveal'
import { revealFileMenuRow } from './file-menu'
import type { CommandPlace, CommandSearchSource, SearchCommand } from './types'

/** A `FileMenu` item (`FileMenuItem`), as far as the search reads it. */
interface FileModelItem {
  label: string
  command?: string
  shortcut?: string
  disabled?: boolean
  children?: readonly FileModelItem[]
}

/** A dictionary, flat or nested (`{ menu: { edit: 'Edit' } }`). */
type Dictionary = { readonly [key: string]: string | Dictionary }

export interface DomSourceOptions {
  /** the alias file's key */
  editor: string
  /** the editor's root: every shown control with a `data-command` in it is a command */
  root: () => Element | null | undefined
  /** the menu bars whose rows are drawn only while open: each bar's selector in the root and its model */
  menus?: () => readonly { bar: string; menus: readonly MenuModel[] }[]
  /**
   * The editor's dictionaries, each as [interface language, English]: a command named by a
   * string of the first gets the same key's string of the second as its English name.
   */
  dictionaries?: () => readonly (readonly [Dictionary, Dictionary])[]
  /** commands Run never clicks: destructive ones whose control does not ask first */
  noRun?: readonly string[]
  /**
   * The File menu's own items (`FileMenu`'s `extraItems`): their submenus' rows (File › Export ▸)
   * are drawn only while open, so they are read from here; the File menu's other rows are read
   * as drawn, for every editor, by the shared code
   */
  fileItems?: () => readonly FileModelItem[]
  /** controls left out (a selector): what is no command of its own */
  skip?: string
  /**
   * A control's command id where its `data-command` is not its own: the rows of a menu that
   * share one command and tell themselves apart by a `data-value` (Docs' Margins ▸ Normal)
   */
  idOf?: (control: HTMLElement) => string | undefined
  /**
   * Menu buttons whose menu's rows are the commands, not the button (a tool group's button,
   * Zoom's): each button's selector in the root and its rows, which are drawn only while the
   * menu is open. The button carries no `data-command`; reveal opens its menu (ArrowDown on
   * it) and returns the row, whose click chooses it and closes the menu.
   */
  menuRows?: () => readonly { opener: string; commands: readonly SearchCommand[] }[]
  /**
   * Commands with no control drawn now: shortcut-only and right-click-only ones, and controls
   * of parts not drawn (another ribbon tab), with `reveal` for those that have a place
   */
  more?: () => readonly SearchCommand[] | Promise<readonly SearchCommand[]>
  reveal?: (id: string) => Element | null | undefined | Promise<Element | null | undefined>
}

/** Controls that are no command: the shared parts, and open menus (read from their models). */
const SHARED =
  '.gladoffice-file-menu, .gladoffice-quick-access, .gladoffice-command-search, .gladoffice-menu, [role="menu"], .gladoffice-menubar'

/**
 * Controls whose click only focuses them or opens a picker: their value is chosen in place; and
 * a menu's or popover's button (`aria-haspopup` menu or true), whose click only opens what
 * holds the commands, as a submenu parent.
 */
/** Whether a control is in a shared part inside `root` (a menu that `root` is itself is read). */
function shared(control: Element, root: Element): boolean {
  const part = control.closest(SHARED)
  return !!part && part !== root && root.contains(part)
}

const PICKER =
  'input:not([type="checkbox"], [type="radio"], [type="button"], [type="file"]), select, textarea, [role="slider"], [role="spinbutton"], [role="combobox"], [aria-haspopup="listbox"], [aria-haspopup="menu"], [aria-haspopup="true"], [data-picker]'

/**
 * A key written at the end of a name or tooltip: "Bold (Ctrl+B)", "Cut ⌘X", "Repeat (F4)" (the
 * platform's notation: a word joined by `+`, a key with ⌘ ⇧ ⌥ ⌃, or a function key, and in
 * parentheses a lone key); a parenthesis that holds no key ("Header (first page)") stays in
 * the name.
 */
const KEY = String.raw`(?:\S*[⌃⌥⇧⌘]\S*|[^\s+()]+\+[^\s()]+|F\d{1,2})`
/** in parentheses a lone key is a key too: a tool's letter "Brush (B)", "(?)", "(Delete)" */
const PAREN_KEY = String.raw`(?:${KEY}|[^\s()]|Delete|Backspace|Escape|Enter|Space|Tab)`
const TRAILING_KEY = new RegExp(
  String.raw`\s*(?:\((${PAREN_KEY}(?: / ${PAREN_KEY})*)\)|(${KEY}))$`,
  'u',
)

/** The name a control shows or is given, without the shortcut its label or tooltip adds. */
function nameOf(control: Element): string {
  const tip = control.getAttribute('title') ?? (control as HTMLElement).dataset?.tip ?? ''
  const label = control.getAttribute('aria-label')
  // a field is named by its <label> (`labels`), as a screen reader names it
  const field = (control as HTMLInputElement).labels?.[0]?.textContent?.replace(/\s+/g, ' ')
  return (
    label?.replace(TRAILING_KEY, '') ??
    (tip.replace(TRAILING_KEY, '') || field?.trim() || control.textContent?.trim() || '')
  ).trim()
}

/** The key a control's label or tooltip shows at its end. */
function keyOf(control: Element): string | undefined {
  // a ScreenTip's own key line (screentip.ts)
  const tipKey = control.getAttribute('data-tip-kbd')
  if (tipKey) return tipKey
  for (const text of [
    control.getAttribute('title') ?? (control as HTMLElement).dataset?.tip,
    control.getAttribute('aria-label'),
  ]) {
    const match = text ? TRAILING_KEY.exec(text) : null
    if (match) return match[1] ?? match[2]
  }
  return undefined
}

/** The text of an element's label: its `aria-label`, or the elements it is labelled by. */
function labelOf(element: Element): string {
  const ids = element.getAttribute('aria-labelledby')
  return (
    element.getAttribute('aria-label') ??
    (ids
      ? ids
          .split(/\s+/)
          .map((id) => element.ownerDocument.getElementById(id)?.textContent?.trim() ?? '')
          .join(' ')
      : '')
  ).trim()
}

/**
 * The containers that name a part of the editor: toolbars, groups, tab panels and regions, and
 * the landmarks a labelled `aside` or `section` is (complementary, region).
 */
const GROUPS =
  '[role="toolbar"], [role="group"], [role="tabpanel"], [role="region"], [role="complementary"], aside[aria-label], aside[aria-labelledby], section[aria-label], section[aria-labelledby]'

/** The labelled groups a control is in, outermost first (a ribbon tab, then its group). */
function pathOf(control: Element, root: Element): string[] {
  const path: string[] = []
  for (
    let at = control.parentElement?.closest(GROUPS);
    at && root.contains(at) && at !== root;
    at = at.parentElement?.closest(GROUPS)
  ) {
    const label = labelOf(at)
    if (label) path.unshift(label)
  }
  return path
}

/** Whether a control is listed: shown, or folded into a toolbar's More menu. */
function listed(control: Element, offscreen: boolean): boolean {
  const hidden = control.closest('[hidden]')
  if (hidden) return hidden.matches('[data-toolbar-group]')
  // a part drawn off screen has no box a browser counts as visible
  return offscreen || isShown(control)
}

/** English names by key: the interface language's strings to the English ones. */
function englishNames(pairs: readonly (readonly [Dictionary, Dictionary])[]): Map<string, string> {
  const names = new Map<string, string>()
  const walk = (local: Dictionary, english: Dictionary) => {
    for (const [key, value] of Object.entries(local)) {
      const other = english[key]
      if (typeof value === 'string') {
        if (typeof other === 'string' && other !== value && !names.has(value))
          names.set(value, other)
      } else if (other && typeof other === 'object') walk(value, other)
    }
  }
  for (const [local, english] of pairs) walk(local, english)
  return names
}

/** `offscreen`: the root is a part `drawnOffscreen` drew, whose controls have no visible box */
export function domSource(options: DomSourceOptions, offscreen?: boolean): CommandSearchSource {
  const noRun = new Set(options.noRun)
  /** where each listed command is shown */
  const places = new Map<string, string | null>()
  return {
    editor: options.editor,
    async commands() {
      const root = options.root()
      const commands: SearchCommand[] = []
      places.clear()
      const add = (command: SearchCommand, place: string | null) => {
        if (places.has(command.id)) return
        places.set(command.id, place)
        commands.push(command)
      }
      // the menus first: a command that is a menu row and a button is shown in its menu
      for (const { bar, menus } of options.menus?.() ?? [])
        for (const command of menuBarCommands(menus).commands)
          add(noRun.has(command.id) ? { ...command, direct: false } : command, bar)
      for (const control of root?.querySelectorAll<HTMLElement>('[data-command]') ?? []) {
        const id = options.idOf?.(control) ?? control.dataset.command!
        if (
          places.has(id) ||
          shared(control, root!) ||
          (options.skip && control.matches(options.skip)) ||
          !listed(control, !!offscreen)
        )
          continue
        const shortcut = keyOf(control)
        const place: CommandPlace = control.closest('[role="tabpanel"]') ? 'ribbon' : 'toolbar'
        add(
          {
            id,
            name: nameOf(control),
            path: pathOf(control, root!),
            ...(shortcut ? { shortcut } : {}),
            ...(control.matches(':disabled, [aria-disabled="true"]') ? { disabled: true } : {}),
            place,
            ...(noRun.has(id) || control.matches(PICKER) ? {} : { direct: true }),
          },
          '',
        )
      }
      // the rows of the menu buttons' menus, shown by opening their button's menu
      for (const { opener, commands: rows } of options.menuRows?.() ?? [])
        for (const row of rows)
          add(noRun.has(row.id) ? { ...row, direct: false } : row, `opener:${opener}`)
      // the File menu's submenu rows, shown by opening their row
      const file = root?.querySelector('.gladoffice-file-menu-trigger')?.textContent?.trim() ?? ''
      for (const parent of options.fileItems?.() ?? [])
        for (const child of parent.children ?? [])
          if (child.command && parent.command)
            add(
              {
                id: child.command,
                name: child.label,
                path: [file, parent.label],
                ...(child.shortcut ? { shortcut: child.shortcut } : {}),
                ...(child.disabled ? { disabled: true } : {}),
                place: 'menu',
                ...(noRun.has(child.command) ? {} : { direct: true }),
              },
              `file:${parent.command}`,
            )
      for (const command of (await options.more?.()) ?? []) add(command, null)
      // the English names, from the editor's dictionaries
      const english = englishNames(options.dictionaries?.() ?? [])
      return commands.map((command) => {
        // a row that opens a dialog adds "…" to its dictionary's name
        const bare = command.name.replace(/(…|\.\.\.)$/, '')
        const nameEn =
          command.nameEn ??
          english.get(command.name) ??
          (bare !== command.name && english.has(bare) ? `${english.get(bare)}…` : undefined)
        return nameEn && nameEn !== command.name ? { ...command, nameEn } : command
      })
    },
    reveal(id) {
      const root = options.root()
      const place = places.get(id)
      if (place === undefined || !root) return null
      if (place === null) return options.reveal?.(id) ?? null
      if (place === '') return revealInToolbar(root, id)
      if (place.startsWith('opener:'))
        return revealOpenerRow(root, root.querySelector(place.slice('opener:'.length)), id)
      const group = root.querySelector('.gladoffice-quick-access')
      if (place.startsWith('file:'))
        return group ? revealFileMenuRow(group, id, place.slice('file:'.length)) : null
      const bar = root.querySelector(place)
      const menus = options.menus?.().find((entry) => entry.bar === place)?.menus ?? []
      // a menu bar folded into a toolbar's More menu shows its rows there
      return bar && isShown(bar) ? revealMenuBarRow(bar, menus, id) : revealInToolbar(root, id)
    },
  }
}

/** A control the guard leaves alone: what `selector` matches is no command, for this `reason`. */
export interface GuardException {
  selector: string
  reason: string
}

/**
 * What is no command anywhere: the search's own popover, the File menu's and menu bars' openers,
 * and a tab (a place the search switches to, as a ribbon tab; a tab that is a command too, a
 * side panel's, carries its own `data-command`).
 */
const NOT_COMMANDS =
  '.gladoffice-command-search, .gladoffice-file-menu-trigger, .gladoffice-menubar-button, [role="tab"], [data-picker]'

/**
 * The guard behind "every visible button has a command id" (docs/spec/command-search.md,
 * Acceptance), which every editor's tests run: the shown buttons and menu items in `root` that
 * have a name but no `data-command` (and no commanded control around them), as short markup, so
 * a control added without an id fails. `allow` lists the deliberate exceptions, each with the
 * reason it is no command (a row of a list, a value picker, a control the editor lists another way).
 */
export function commandlessControls(
  root: Element,
  allow: readonly GuardException[] = [],
): string[] {
  for (const exception of allow)
    if (!exception.reason.trim()) throw new Error(`no reason for ${exception.selector}`)
  const exempt = [NOT_COMMANDS, ...allow.map((exception) => exception.selector)].join(', ')
  return [...root.querySelectorAll<HTMLElement>('button, [role="button"], [role^="menuitem"]')]
    .filter(
      (control) =>
        !control.closest('[data-command]') &&
        !control.closest(exempt) &&
        isShown(control) &&
        (nameOf(control) || labelOf(control)),
    )
    .map((control) => control.outerHTML.slice(0, 140))
}

/**
 * The commands of a part that is not drawn now (another ribbon tab), read as `domSource` reads
 * a drawn one by drawing the part off screen for a moment, as a tab panel named `label`:
 * `draw` mounts it into the element it is given and returns the function that unmounts it.
 */
export async function drawnOffscreen(
  label: string,
  draw: (target: HTMLElement) => () => void,
  options: Omit<DomSourceOptions, 'root' | 'editor'> = {},
): Promise<SearchCommand[]> {
  const target = document.body.appendChild(document.createElement('div'))
  // wide enough that a ribbon folds none of its groups into a More button
  target.style.cssText = 'position: fixed; left: -100000px; top: 0; width: 4000px'
  const panel = target.appendChild(document.createElement('div'))
  panel.setAttribute('role', 'tabpanel')
  panel.setAttribute('aria-label', label)
  const undraw = draw(panel)
  try {
    return [...(await domSource({ ...options, editor: '', root: () => target }, true).commands())]
  } finally {
    undraw()
    target.remove()
  }
}
