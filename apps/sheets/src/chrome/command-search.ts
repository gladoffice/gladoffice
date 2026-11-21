// SPDX-License-Identifier: Apache-2.0
// Command search for Sheets (docs/spec/command-search.md): the ribbon's commands read from its
// registry when the search opens (contextual tabs only while present, AI controls only with a
// provider), the rows of its command menus, and the keys of the Keyboard shortcuts list that
// no control shows. Showing one switches to its tab (a collapsed ribbon expands), opens its
// folded group and its menu, and returns the control. Loaded on use, never in a first open.
import { IS_MAC, platformShortcuts } from '@gladoffice/i18n'
import { domSource, waitForElement, type SearchCommand } from '@gladoffice/ui/command-search'
import { RIBBON, type Label, type RibbonContext, type RibbonItem } from './commands'
import { translator, type SheetsKey } from './i18n'
import { controlId, type RibbonTabId } from './ribbon/model'
import type { SheetsChrome } from './store.svelte'
import { sheetsShortcutRows, type ShortcutLabel } from './shortcuts/rows'
import { shortcutStrings } from './shortcuts/strings'
import { en as shortcutEnglish } from './shortcuts/locales/en'

/** Where a ribbon command lives: its tab, its group's index, the menu that holds a row. */
interface Place {
  tab: RibbonTabId
  group: number
  menu?: string
}
interface Found {
  command: SearchCommand
  place?: Place
}

/** The widgets' names, as their controls name themselves (RibbonItem.svelte). */
const WIDGET_NAMES = {
  'font-family': 'appFontFamilyTip',
  'font-size': 'appFontSizeTip',
  'font-color': 'appFontColor',
  'fill-color': 'appFillColor',
  'border-color': 'appBorderColor',
  'number-format': 'numberFormat',
  shapes: 'appShapes',
} as const

/**
 * The Keyboard shortcuts list's rows whose command has a ribbon control: the key goes on that
 * control's entry. The list's File and Undo/Redo rows are the File menu's and quick access's
 * (listed by the shared code); every other row has no control and is listed as a key.
 */
const ROW_CONTROLS: Readonly<Record<string, string>> = {
  cut: 'ribbon.cut',
  copy: 'ribbon.copy',
  paste: 'ribbon.paste',
  'paste-values': 'ribbon.menu:appPasteSpecial/paste-special:value',
  'fill-down': 'ribbon.menu:appFillMenu/down',
  'fill-right': 'ribbon.menu:appFillMenu/right',
  clear: 'ribbon.menu:appClear/contents',
  find: 'ribbon.find',
  replace: 'ribbon.replace',
  'go-to': 'ribbon.goto-open',
  'flash-fill': 'ribbon.flash-fill',
  bold: 'ribbon.bold',
  italic: 'ribbon.italic',
  underline: 'ribbon.underline',
  strike: 'ribbon.strike',
  'format-cells': 'ribbon.format-cells',
  'font-bigger': 'ribbon.font-size-step:1',
  'font-smaller': 'ribbon.font-size-step:-1',
  'outline-border': 'ribbon.menu:appBorders/outer',
  'no-border': 'ribbon.menu:appBorders/none',
  'insert-cells': 'ribbon.insert-cells',
  'delete-cells': 'ribbon.delete-cells',
  'group-rows': 'ribbon.menu:appOutlineGroup/outline-group:rows',
  'ungroup-rows': 'ribbon.menu:appOutlineUngroup/outline-ungroup:rows',
  filter: 'ribbon.filter-toggle',
  autosum: 'ribbon.menu:appAutoSum/SUM',
  'insert-function': 'ribbon.insert-function-open',
  'name-manager': 'ribbon.name-manager-open',
  'show-formulas': 'ribbon.toggle-show-formulas',
  'calculate-now': 'ribbon.calculate-now',
  'calculate-sheet': 'ribbon.calculate-sheet',
  'trace-precedents': 'ribbon.trace-precedents',
  'trace-dependents': 'ribbon.trace-dependents',
  'formula-bar': 'ribbon.toggle-formula-bar',
  link: 'ribbon.link-open',
  note: 'ribbon.note-open',
  'zoom-reset': 'ribbon.zoom-reset',
}
/**
 * Commands that delete or discard without asking first: Run leaves them to a click
 * (docs/spec/command-search.md, Run).
 */
const DESTRUCTIVE = new Set([
  'ribbon.delete-row-here',
  'ribbon.delete-col-here',
  'ribbon.note-delete',
  'ribbon.chart-delete',
  'ribbon.remove-arrows',
  'ribbon.filter-clear',
  'ribbon.menu:appClear/all',
  'ribbon.menu:appClear/formats',
  'ribbon.menu:appClear/contents',
  'ribbon.menu:appGroupSortFilter/filter-clear',
  'ribbon.menu:appPrintArea/page-layout:print-area:clear',
  'ribbon.menu:appPrintTitlesLabel/page-layout:print-titles:clear',
  'ribbon.menu:appBreaks/page-layout:breaks:remove',
  'ribbon.menu:appBreaks/page-layout:breaks:reset',
])
/** Run clicks the control: commands, not a menu that opens or a value chosen in place */
const direct = (id: string): Partial<SearchCommand> => (DESTRUCTIVE.has(id) ? {} : { direct: true })

/** rows the shared code lists from the File menu and quick access */
const SHARED_ROWS = new Set(['open', 'save', 'save-as', 'print', 'undo', 'redo'])

/** a key written at the end of a label ("Cut ⌘X"), which the entry shows as its shortcut */
const TRAILING_KEY = /\s+\(?(\S*[⌘⇧⌥⌃]\S*|[^\s+()]+\+[^\s()]+)\)?$/u
/** the check mark a menu row adds to the applied option (ribbon/model.ts, `check`) */
const CHECKED = / ✓$/u

function nameOf(text: string): { name: string; key?: string } {
  const match = TRAILING_KEY.exec(text)
  return match
    ? { name: text.slice(0, match.index).trim(), key: match[1]! }
    : { name: text.replace(CHECKED, '').trim() }
}

/** Every ribbon control and command-menu row that shows with this context, in ribbon order. */
function ribbonCommands(c: RibbonContext, ai: boolean): Found[] {
  const text = (label: Label | undefined): string =>
    label === undefined ? '' : typeof label === 'function' ? label(c) : c.t(label)
  const out: Found[] = []
  for (const tab of RIBBON) {
    if (tab.contextual && !tab.contextual(c.s)) continue
    const tabName = c.t(tab.label)
    tab.groups(c).forEach((group, index) => {
      const path = [tabName, text(group.label)]
      const place = { tab: tab.id, group: index }
      const add = (id: string | undefined, label: string, extra: Partial<SearchCommand> = {}) => {
        if (!id) return
        const { name, key } = nameOf(label)
        out.push({
          command: { id, name, path, place: 'ribbon', ...(key ? { shortcut: key } : {}), ...extra },
          place,
        })
      }
      const visit = (item: RibbonItem): void => {
        if (item.when?.(c) === false || (!ai && (item.ai || item.kind === 'ai-button'))) return
        switch (item.kind) {
          case 'box':
            return item.items.forEach(visit)
          case 'checks':
            for (const check of item.items) {
              const id = controlId(check, c)
              add(id, item.head ? text(check.tip) : text(check.label), id ? direct(id) : {})
            }
            return
          case 'widget':
            return add(controlId(item, c), c.t(WIDGET_NAMES[item.widget]))
          case 'ai-button':
            return add(controlId(item, c), text(item.label), {
              direct: true,
              ...(item.run !== 'toggle' && !c.s.sheetHasContent ? { disabled: true } : {}),
            })
          case 'large-menu':
          case 'row-menu':
          case 'select': {
            const id = controlId(item, c)
            const disabled = item.kind === 'large-menu' && item.disabled?.(c) === true
            add(id, text(item.label), disabled ? { disabled: true } : {})
            if (!id || item.values || disabled) return
            const menuPath = [...path, nameOf(text(item.label)).name]
            for (const option of item.options(c)) {
              const { name, key } = nameOf(option.label)
              out.push({
                command: {
                  id: `${id}/${option.value}`,
                  name,
                  path: menuPath,
                  place: 'ribbon',
                  ...(key ? { shortcut: key } : {}),
                  ...direct(`${id}/${option.value}`),
                },
                place: { ...place, menu: id },
              })
            }
            return
          }
          default: {
            const disabled = item.kind === 'large' && item.disabled?.(c) === true
            const kbd = 'kbd' in item && item.kbd ? platformShortcuts(item.kbd, c.lang) : undefined
            const id = controlId(item, c)
            return add(id, text(item.label), {
              ...(id ? direct(id) : {}),
              ...(kbd ? { shortcut: kbd } : {}),
              ...(disabled ? { disabled: true } : {}),
            })
          }
        }
      }
      group.items.forEach(visit)
    })
  }
  // a command shown twice (the same control in two places) is listed where it comes first
  const seen = new Set<string>()
  return out.filter(({ command }) => !seen.has(command.id) && !!seen.add(command.id))
}

/**
 * The adapter (`domSource`): the band's drawn controls come from the band; the other tabs, the
 * menus' rows and the keys no control shows come from the registry and the shortcut list.
 * `header` is the chrome's header (the File row, the tabs and the band).
 */
export async function source(chrome: SheetsChrome, header: () => HTMLElement | undefined) {
  const lang = chrome.lang
  const own = await shortcutStrings.stringsFor(lang)
  const aiOn = () => header()?.ownerDocument.documentElement.dataset.gladofficeAi !== 'off'
  const live = (c: RibbonContext = chrome.context) => ribbonCommands(c, aiOn())
  const english = () => live({ ...chrome.context, lang: 'en', t: translator('en') })
  /** names by command id, so the core finds a drawn control's English name */
  const names = (found: Found[]) =>
    Object.fromEntries(found.map(({ command }) => [command.id, command.name]))

  /** the registry's commands, with the shortcut list's keys on them, and the keys alone */
  function more(): SearchCommand[] {
    const list = live().map((entry) => entry.command)
    const byId = new Map(list.map((command) => [command.id, command]))
    const rowName = (label: ShortcutLabel | SheetsKey, inEnglish: boolean): string =>
      label in shortcutEnglish
        ? inEnglish
          ? shortcutEnglish[label as ShortcutLabel]
          : shortcutStrings.textIn(own, lang, label as ShortcutLabel)
        : (inEnglish ? translator('en') : chrome.t)(label as SheetsKey)
    for (const row of sheetsShortcutRows(chrome.inApp, IS_MAC)) {
      if (SHARED_ROWS.has(row.id) || row.id === 'command-search') continue
      const keys = row.keys.map((keys) => platformShortcuts(keys, lang)).join(' / ')
      const command = byId.get(ROW_CONTROLS[row.id] ?? '')
      if (command) {
        command.shortcut ??= keys
        continue
      }
      const name = nameOf(rowName(row.label, false)).name
      const nameEn = nameOf(rowName(row.label, true)).name
      list.push({
        id: `shortcut.${row.id}`,
        name,
        ...(nameEn !== name ? { nameEn } : {}),
        path: [],
        shortcut: keys,
        place: 'shortcut',
      })
    }
    return list
  }

  /** a command not drawn now: its tab (a collapsed band expands), its folded group, its menu */
  async function reveal(id: string): Promise<Element | null> {
    const root = header()
    const place = live().find((entry) => entry.command.id === id)?.place
    if (!root || !place) return null
    const tab = byCommand(root, `tab.${place.tab}`)
    if (!tab) return null
    // a press on the shown tab would collapse the band; any press on a collapsed one expands it
    if (root.classList.contains('ribbon-collapsed') || tab.getAttribute('aria-current') !== 'true')
      tab.click()
    const band = root.querySelector<HTMLElement>('.ribbon')
    const shown = () => (tab.getAttribute('aria-current') === 'true' ? tab : null)
    if (!band || !(await waitForElement(shown))) return null
    // the band refits to the tab's groups (Chrome.svelte, `fit`) before a group is looked at
    await settled()
    const group = await waitForElement(() => band.children[place.group])
    if (!group) return null
    let holder: Element = group
    if (group.classList.contains('folded')) {
      const fold = group.querySelector<HTMLButtonElement>('.ribbon-group-fold')
      if (fold?.getAttribute('aria-expanded') !== 'true') fold?.click()
      const pop = await waitForElement(() => group.querySelector('.ribbon-group-pop'))
      if (!pop) return null
      holder = pop
    }
    if (place.menu) {
      const trigger = await waitForElement(() => byCommand(holder, place.menu!))
      if (!trigger) return null
      if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click()
      return waitForElement(() => trigger.parentElement && byCommand(trigger.parentElement, id))
    }
    return waitForElement(() => byCommand(holder, id))
  }

  return domSource({
    editor: 'sheets',
    root: header,
    // the tabs are no commands of their own
    skip: '[data-command^="tab."]',
    dictionaries: () => [[names(live()), names(english())]],
    // the border colour's face opens its palette; the rest delete without asking
    noRun: ['ribbon.widget:border-color', ...DESTRUCTIVE],
    more,
    reveal,
  })
}

/**
 * The control with the command id `id` under `root`, compared as text: an id may hold characters
 * a selector would read otherwise ("Date & Time", and `&` is CSS nesting to some engines).
 */
function byCommand(root: ParentNode, id: string): HTMLElement | null {
  for (const element of root.querySelectorAll<HTMLElement>('[data-command]'))
    if (element.dataset.command === id) return element
  return null
}

/** two frames: a tab switch renders and the band's fit runs on its ticks */
async function settled(): Promise<void> {
  for (let i = 0; i < 2; i++)
    await new Promise<void>((done) =>
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => done())
        : setTimeout(done, 16),
    )
}
