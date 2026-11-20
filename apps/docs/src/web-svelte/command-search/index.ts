// SPDX-License-Identifier: Apache-2.0
// Command search for Docs (docs/spec/command-search.md): the ribbon's commands (ribbon-index.ts;
// contextual tabs only while the ribbon shows them, AI controls only with a provider), the
// File menu's Export submenu, and the Keyboard shortcuts list's keys that no control shows.
// Showing one switches to its tab (a collapsed ribbon expands, a tab not loaded yet loads),
// opens its folded group and its menu, and returns the control. Loaded on use.
import { IS_MAC, type Lang } from '@gladoffice/i18n'
import {
  commandSelector,
  revealFileMenuRow,
  waitForElement,
  type CommandSearchSource,
  type SearchCommand,
} from '@gladoffice/ui/command-search'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import type { DocsCommandRegistry } from '@gladoffice/docs-core/commands'
import { SHORTCUTS, shortcutKeys } from '../../renderer/shortcuts'
import {
  DESTRUCTIVE,
  PICKERS,
  RIBBON_INDEX,
  TAB_LABELS,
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

const TRAILING_KEY = /\s+\(([^()]*[⌘⇧⌥⌃+][^()]*)\)$/u

function text(lang: Lang, label: IndexLabel): string {
  const value =
    typeof label === 'function'
      ? label((key, params) => translate(lang, key, params))
      : translate(lang, label)
  return value.replace(TRAILING_KEY, '').trim()
}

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

/** The ribbon's commands with their places, for the tabs the ribbon shows now. */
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
    typeof RIBBON_INDEX.home,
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
            // Run clicks the control (docs/spec/command-search.md, Run)
            ...(PICKERS.has(entry.id) || DESTRUCTIVE.has(entry.id) ? {} : { direct: true }),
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
  const env = (): IndexEnv => ({ lang: ctx.lang(), ai: ctx.ai() })

  function commands(): SearchCommand[] {
    const ribbon = ribbonOf(ctx.root())
    if (!ribbon) return []
    const lang = ctx.lang()
    const found = ribbonCommands(ribbon, env())
    if (lang !== 'en') {
      const english = new Map(
        ribbonCommands(ribbon, { ...env(), lang: 'en' }).map((entry) => [
          entry.command.id,
          entry.command.name,
        ]),
      )
      for (const { command } of found) {
        const name = english.get(command.id)
        if (name && name !== command.name) command.nameEn = name
      }
    }
    const list = found.map((entry) => entry.command)
    // File › Export's rows, from the document commands the File menu draws them from
    const registry = ctx.documentCommands()
    if (registry) {
      const present = new Set(registry.list().map((state) => state.id))
      const file = ribbon.querySelector('.gladoffice-file-menu-trigger')?.textContent?.trim() ?? ''
      const exportName = translate(lang, 'appExport')
      for (const id of EXPORT_ROWS.filter((row) => present.has(row))) {
        const state = registry.state(id)
        const nameEn = translate('en', state.labelKey)
        list.push({
          id: `file.${id}`,
          name: state.label,
          ...(nameEn !== state.label ? { nameEn } : {}),
          path: [file, exportName],
          ...(state.enabled ? {} : { disabled: true }),
          place: 'menu',
          direct: true,
        })
      }
    }
    // the keys of the Keyboard shortcuts list that no control shows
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

  async function reveal(id: string): Promise<Element | null> {
    const ribbon = ribbonOf(ctx.root())
    if (!ribbon) return null
    if (id.startsWith('file.')) {
      const slot = ribbon.querySelector('.docs-ribbon-slot')
      return slot ? revealFileMenuRow(slot, id, 'file.export') : null
    }
    const place = ribbonCommands(ribbon, env()).find((entry) => entry.command.id === id)?.place
    const tab = place && ribbon.querySelector<HTMLButtonElement>(`[data-ribbon-tab="${place.tab}"]`)
    const body = ribbon.querySelector<HTMLElement>('[data-ribbon-body]')
    if (!place || !tab || !body) return null
    // a press on the shown tab would collapse the band; any press on a collapsed one expands it
    if (
      ribbon.classList.contains('ribbon-collapsed') ||
      tab.getAttribute('aria-selected') !== 'true'
    )
      tab.click()
    // a tab other than Home loads on its first use (ribbon-tabs.ts)
    const find = (name: string) => () => (body.hidden ? null : locate(body, name))
    if (!place.menu) {
      const control = await waitForElement(find(id), 5000)
      if (control) await unfold(ribbon, control)
      return control
    }
    const trigger = await waitForElement(find(place.menu), 5000)
    if (!trigger) return null
    await unfold(ribbon, trigger)
    if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click()
    return waitForElement(find(id))
  }

  return { editor: 'docs', commands, reveal } satisfies CommandSearchSource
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
