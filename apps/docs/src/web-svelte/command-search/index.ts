// SPDX-License-Identifier: Apache-2.0
// Command search for Docs (docs/spec/command-search.md) on the generic adapter (`domSource`):
// the shown tab's controls come from the ribbon itself; the other tabs and the menus' rows
// come from the ribbon index (ribbon-index.ts; contextual tabs only while the ribbon shows
// them, AI controls only with a provider), with File › Export's rows and the Keyboard shortcuts
// list's keys that no control shows. Showing one of those switches to its tab (a collapsed
// ribbon expands, a tab not loaded yet loads), opens its folded group and its menu.
import { IS_MAC, type Lang } from '@gladoffice/i18n'
import {
  commandSelector,
  domSource,
  revealFileMenuRow,
  waitForElement,
  type SearchCommand,
} from '@gladoffice/ui/command-search'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import type { DocsCommandRegistry } from '@gladoffice/docs-core/commands'
import { SHORTCUTS, shortcutKeys } from '../../renderer/shortcuts'
import {
  DESTRUCTIVE,
  OPENERS,
  RIBBON_INDEX,
  TAB_LABELS,
  VALUE_PICKERS,
  type DocsTab,
  type IndexEnv,
  type IndexLabel,
} from './ribbon-index'

export interface DocsSearchContext {
  /** the element that holds the ribbon (`.docs-ribbon`) */
  root: () => Element | null | undefined
  lang: () => Lang
  /** an AI provider is configured */
  ai: () => boolean
  /** the File menu's document commands (Export's submenu) */
  documentCommands: () => DocsCommandRegistry | undefined
}

/** File › Export's rows (renderer/document-commands.ts, `documentFileItems`) */
const EXPORT_ROWS = ['export-html', 'export-html-folder', 'export-epub']
/** The shortcut list's rows the File menu and quick access show (the shared code lists them). */
const SHARED_ROWS = new Set(['open', 'save', 'save-as', 'print', 'undo', 'redo'])

/** A command's place in the ribbon: its tab and the menu that holds a row. */
interface Place {
  tab: DocsTab
  menu?: string
}

const text = (lang: Lang, label: IndexLabel): string =>
  typeof label === 'function'
    ? label((key, params) => translate(lang, key, params))
    : translate(lang, label)

/** The control `id` names: `<command>` or the menu row `<command>=<value>`. */
export function locate(root: ParentNode, id: string): HTMLElement | null {
  const at = id.indexOf('=')
  if (at > 0) {
    const value = id.slice(at + 1).replace(/["\\]/g, '\\$&')
    return root.querySelector<HTMLElement>(
      `${commandSelector(id.slice(0, at))}[data-value="${value}"]`,
    )
  }
  return (
    root.querySelector<HTMLElement>(`${commandSelector(id)}:not([data-value])`) ??
    root.querySelector<HTMLElement>(commandSelector(id))
  )
}

/** Whether `element` is the control `id` names. */
export function carries(element: Element, id: string): boolean {
  const at = id.indexOf('=')
  return at > 0
    ? element.getAttribute('data-command') === id.slice(0, at) &&
        element.getAttribute('data-value') === id.slice(at + 1)
    : element.getAttribute('data-command') === id
}

const ribbonOf = (root: Element | null | undefined) =>
  root?.matches('.docs-ribbon') ? root : (root?.querySelector('.docs-ribbon') ?? null)

/** The index's commands with their places, for the tabs the ribbon shows now. */
function ribbonCommands(ribbon: Element, env: IndexEnv) {
  const shown = new Set(
    [...ribbon.querySelectorAll<HTMLElement>('[data-ribbon-tab]')].map(
      (tab) => tab.dataset.ribbonTab,
    ),
  )
  const keys = new Map(SHORTCUTS.map((def) => [def.id, def]))
  const out: { command: SearchCommand; place: Place; key?: string }[] = []
  for (const [tab, groups] of Object.entries(RIBBON_INDEX) as [
    DocsTab,
    (typeof RIBBON_INDEX)['home'],
  ][]) {
    if (!shown.has(tab)) continue
    const tabName = text(env.lang, TAB_LABELS[tab])
    for (const group of groups) {
      if (group.when && !group.when(env)) continue
      const path = [tabName, text(env.lang, group.label)]
      for (const entry of group.entries) {
        if (entry.when && !entry.when(env)) continue
        const def = entry.key ? keys.get(entry.key) : undefined
        out.push({
          command: {
            id: entry.id,
            name: text(env.lang, entry.label),
            path: entry.menu ? [...path, text(env.lang, entry.menu.label)] : path,
            ...(def ? { shortcut: shortcutKeys(def, IS_MAC, env.lang) } : {}),
            place: 'ribbon',
            // Run clicks the control (docs/spec/command-search.md, Run): no menu button, picker or
            // destructive command
            ...([VALUE_PICKERS, OPENERS, DESTRUCTIVE].some((set) => set.has(entry.id))
              ? {}
              : { direct: true }),
          },
          place: { tab, ...(entry.menu ? { menu: entry.menu.id } : {}) },
          ...(entry.key ? { key: entry.key } : {}),
        })
      }
    }
  }
  return out
}

export function source(ctx: DocsSearchContext) {
  const env = (lang = ctx.lang()): IndexEnv => ({ lang, ai: ctx.ai() })
  const ribbon = () => ribbonOf(ctx.root())
  const indexed = (lang?: Lang) => {
    const root = ribbon()
    return root ? ribbonCommands(root, env(lang)) : []
  }
  /** names by command id, so the core finds a drawn control's English name */
  const names = (lang?: Lang) =>
    Object.fromEntries(indexed(lang).map(({ command }) => [command.id, command.name]))

  /** the index's commands, File › Export's rows, and the keys no control shows */
  function more(): SearchCommand[] {
    const lang = ctx.lang()
    const found = indexed()
    const list = found.map((entry) => entry.command)
    const registry = ctx.documentCommands()
    if (registry) {
      const present = new Set(registry.list().map((state) => state.id))
      const file = ribbon()?.querySelector('.gladoffice-file-menu-trigger')?.textContent?.trim()
      for (const id of EXPORT_ROWS.filter((row) => present.has(row))) {
        const state = registry.state(id)
        const nameEn = translate('en', state.labelKey)
        list.push({
          id: `file.${id}`,
          name: state.label,
          ...(nameEn !== state.label ? { nameEn } : {}),
          path: [file ?? '', translate(lang, 'appExport')],
          ...(state.enabled ? {} : { disabled: true }),
          place: 'menu',
          direct: true,
        })
      }
    }
    const shown = new Set(found.flatMap((entry) => (entry.key ? [entry.key] : [])))
    for (const def of SHORTCUTS) {
      if (shown.has(def.id) || SHARED_ROWS.has(def.id) || def.id === 'command-search') continue
      if (def.ai && !ctx.ai()) continue
      const name = translate(lang, def.labelKey) + (def.labelSuffix ?? '')
      const nameEn = translate('en', def.labelKey) + (def.labelSuffix ?? '')
      list.push({
        id: `shortcut.${def.id}`,
        name,
        ...(nameEn !== name ? { nameEn } : {}),
        path: [],
        shortcut: shortcutKeys(def, IS_MAC, lang),
        place: 'shortcut',
      })
    }
    return list
  }

  /** a command not drawn now: its tab, its folded group, its menu; or File › Export's row */
  async function reveal(id: string): Promise<Element | null> {
    const root = ribbon()
    if (!root) return null
    if (id.startsWith('file.')) {
      const slot = root.querySelector('.docs-ribbon-slot')
      return slot ? revealFileMenuRow(slot, id, 'file.export') : null
    }
    const place = indexed().find((entry) => entry.command.id === id)?.place
    const tab = place && root.querySelector<HTMLButtonElement>(`[data-ribbon-tab="${place.tab}"]`)
    const body = root.querySelector<HTMLElement>('[data-ribbon-body]')
    if (!place || !tab || !body) return null
    // a press on the shown tab would collapse the band; any press on a collapsed one expands it
    if (root.classList.contains('ribbon-collapsed') || tab.getAttribute('aria-selected') !== 'true')
      tab.click()
    // a tab other than Home loads on its first use (ribbon-tabs.ts)
    const find = (name: string) => () => (body.hidden ? null : locate(body, name))
    const control = await waitForElement(find(place.menu ?? id), 5000)
    if (!control) return null
    await unfold(root, control)
    if (!place.menu) return control
    if (control.getAttribute('aria-expanded') !== 'true') control.click()
    return waitForElement(find(id))
  }

  return domSource({
    editor: 'docs',
    root: ribbon,
    // the split buttons' carets, whose faces are listed; More styles shows only on overflow
    skip: [
      '[data-command="home.color"]',
      '[data-command="home.paste-menu"]',
      '[data-command="table.tableBorders"]',
      '[data-command="home.more-styles"]',
    ].join(', '),
    dictionaries: () => [[names(), names('en')]],
    noRun: [...VALUE_PICKERS, ...DESTRUCTIVE],
    more,
    reveal,
  })
}

/** Opens the folded group that holds `control` (ribbon-layout.svelte.ts), as its button does. */
async function unfold(ribbon: Element, control: Element): Promise<void> {
  const group = control.closest<HTMLElement>('.docs-ribbon-group-folded')
  if (!group || group.classList.contains('docs-ribbon-group-open')) return
  ribbon
    .querySelector<HTMLButtonElement>(`[data-ribbon-fold][aria-controls="${group.id}"]`)
    ?.click()
  await waitForElement(() => (group.classList.contains('docs-ribbon-group-open') ? group : null))
}
