// SPDX-License-Identifier: Apache-2.0
// Command search for Sheets (docs/spec/command-search.md) on the generic adapter (`domSource`):
// the band's drawn controls are read from the band. Here only what is not drawn now: every
// ribbon tab drawn once off screen from the live registry (contextual tabs only while present),
// with its command menus open so their rows are read too, and the Keyboard shortcuts list's
// keys that no control shows. Such a command is shown by switching to its tab (a collapsed band
// expands), opening its folded group and its menu. Loaded on use, never in a first open.
import { flushSync, mount, unmount } from 'svelte'
import { IS_MAC, platformShortcuts } from '@gladoffice/i18n'
import {
  domSource,
  drawnOffscreen,
  waitForElement,
  type SearchCommand,
} from '@gladoffice/ui/command-search'
import { RIBBON } from './commands'
import { chromeContext } from './context'
import { translator, type SheetsKey } from './i18n'
import type { RibbonTab, RibbonTabId } from './ribbon/model'
import RibbonItem from './RibbonItem.svelte'
import { SheetsChrome } from './store.svelte'
import { sheetsShortcutRows, type ShortcutLabel } from './shortcuts/rows'
import { shortcutStrings } from './shortcuts/strings'
import { en as shortcutEnglish } from './shortcuts/locales/en'

/** Destructive commands that act at once, with no dialog to confirm them: no Run. */
const NO_RUN = [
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
  // its face opens the border colour's palette
  'ribbon.widget:border-color',
]

/** Shortcut rows a drawn control, the File menu or quick access already shows. */
const SHOWN = new Set(
  'open save save-as print undo redo command-search cut copy paste paste-values fill-down fill-right clear find replace go-to flash-fill bold italic underline strike format-cells font-bigger font-smaller outline-border no-border insert-cells delete-cells group-rows ungroup-rows filter autosum insert-function name-manager show-formulas calculate-now calculate-sheet trace-precedents trace-dependents formula-bar link note zoom-reset'.split(
    ' ',
  ),
)

/** Where a command read off screen lives: its tab, its group's name, the menu that holds it. */
interface Place {
  tab: RibbonTabId
  group: string
  menu?: string
}

/**
 * A tab's commands, read by `domSource` from the tab drawn off screen as the band draws it, its
 * command menus open (a menu of values, `data-picker`, stays closed).
 */
async function tabCommands(chrome: SheetsChrome, tab: RibbonTab, skip: string) {
  return drawnOffscreen(
    chrome.t(tab.label),
    (target) => {
      const drawn = tab.groups(chrome.context).map((group) => {
        const section = target.appendChild(document.createElement('section'))
        section.className = 'ribbon-group'
        section.setAttribute('role', 'group')
        section.setAttribute(
          'aria-label',
          typeof group.label === 'function' ? group.label(chrome.context) : chrome.t(group.label),
        )
        return group.items.map((item) =>
          mount(RibbonItem, { target: section, props: { item }, context: chromeContext(chrome) }),
        )
      })
      flushSync()
      for (const opener of target.querySelectorAll<HTMLButtonElement>(
        '[data-command^="ribbon.menu:"][aria-haspopup="listbox"]:not([data-picker], :disabled)',
      ))
        opener.click()
      flushSync()
      return () => drawn.flat().forEach((part) => void unmount(part))
    },
    { noRun: NO_RUN, skip },
  )
}

/**
 * The adapter; `header` is the chrome's header (the File row, the tabs and the band). The
 * shortcut list's names in the interface language load first.
 */
export async function source(chrome: SheetsChrome, header: () => HTMLElement | undefined) {
  const lang = chrome.lang
  const own = await shortcutStrings.stringsFor(lang)
  const places = new Map<string, Place>()
  /** names by command id, in the interface language and in English */
  const names: [Record<string, string>, Record<string, string>] = [{}, {}]
  const aiOff = () => header()?.ownerDocument.documentElement.dataset.gladofficeAi === 'off'
  // the tabs are switched to, not commands; AI controls only with a provider
  const skip = () =>
    ['[data-command^="tab."]', ...(aiOff() ? ['.ai-entry', '.gladoffice-ai *'] : [])].join(', ')

  /** every tab shown now, drawn off screen (in English too, for the English names) */
  async function ribbon(): Promise<SearchCommand[]> {
    const english = lang === 'en' ? null : new SheetsChrome('en', chrome.inApp)
    if (english) {
      english.actions = chrome.actions
      english.publish(chrome.snapshot)
    }
    places.clear()
    const commands: SearchCommand[] = []
    for (const tab of RIBBON) {
      if (tab.contextual && !tab.contextual(chrome.snapshot)) continue
      for (const command of await tabCommands(chrome, tab, skip())) {
        // a menu's row is shown under its menu
        const menu = command.id.includes('/') ? command.id.slice(0, command.id.indexOf('/')) : ''
        const opener = menu ? commands.find((other) => other.id === menu) : undefined
        if (!places.has(command.id))
          places.set(command.id, {
            tab: tab.id,
            group: command.path[1] ?? '',
            ...(menu ? { menu } : {}),
          })
        commands.push(opener ? { ...command, path: [...command.path, opener.name] } : command)
        names[0][command.id] = command.name
      }
      if (english)
        for (const command of await tabCommands(english, tab, skip()))
          names[1][command.id] = command.name
    }
    return commands
  }

  /** the shortcut list's keys that no control shows */
  function keys(): SearchCommand[] {
    const name = (label: ShortcutLabel | SheetsKey, inEnglish: boolean): string =>
      label in shortcutEnglish
        ? inEnglish
          ? shortcutEnglish[label as ShortcutLabel]
          : shortcutStrings.textIn(own, lang, label as ShortcutLabel)
        : (inEnglish ? translator('en') : chrome.t)(label as SheetsKey)
    return sheetsShortcutRows(chrome.inApp, IS_MAC)
      .filter((row) => !SHOWN.has(row.id))
      .map((row) => {
        const local = name(row.label, false)
        const english = name(row.label, true)
        return {
          id: `shortcut.${row.id}`,
          name: local,
          ...(english !== local ? { nameEn: english } : {}),
          path: [],
          shortcut: row.keys.map((keys) => platformShortcuts(keys, lang)).join(' / '),
          place: 'shortcut' as const,
        }
      })
  }

  /** a command not drawn now: its tab (a collapsed band expands), its folded group, its menu */
  async function reveal(id: string): Promise<Element | null> {
    const root = header()
    const place = places.get(id)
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
    const group = await waitForElement(() =>
      [...band.children].find((section) => section.getAttribute('aria-label') === place.group),
    )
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
    get skip() {
      return skip()
    },
    noRun: NO_RUN,
    dictionaries: () => [names, [own, shortcutEnglish]],
    more: async () => [...(await ribbon()), ...keys()],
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
