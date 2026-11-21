// SPDX-License-Identifier: Apache-2.0
// Command search for Docs (docs/spec/command-search.md) on the generic adapter (`domSource`):
// the shown tab's controls are read from the ribbon. Here only what is not drawn now: every tab
// the ribbon offers, drawn once off screen by the ribbon itself (ribbon-drawer.ts) with its live
// props and read by the same `domSource`, each menu button opened there in turn so its rows are
// read too; File › Export's rows from the File menu's items; the Keyboard shortcuts list's keys
// that no control shows. Such a command is shown by switching to its tab (a collapsed ribbon
// expands, a tab not loaded yet loads), opening its folded group and its menu.
import { flushSync, tick } from 'svelte'
import { IS_MAC, type Lang } from '@gladoffice/i18n'
import {
  commandSelector,
  domSource,
  waitForElement,
  type SearchCommand,
} from '@gladoffice/ui/command-search'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import type { DocsCommandRegistry } from '@gladoffice/docs-core/commands'
import { documentFileItems } from '../../renderer/document-commands'
import { SHORTCUTS, shortcutKeys } from '../../renderer/shortcuts'
import { ribbonDrawers, type RibbonDrawer } from '../ribbon-drawer'
import { ribbonTabs } from '../ribbon-tabs'

export interface DocsSearchContext {
  /** the element that holds the ribbon (`.docs-ribbon`) */
  root: () => Element | null | undefined
  lang: () => Lang
  /** the File menu's document commands (Export's submenu) */
  documentCommands: () => DocsCommandRegistry | undefined
}

/** Commands that delete or discard at once, with no dialog to confirm them: no Run. */
const NO_RUN = [
  'home.clear-formatting',
  'insert.remove-cover-page',
  'insert.header-footer-remove=header',
  'insert.header-footer-remove=footer',
  'insert.page-number-remove',
  'design.watermark=remove',
  'draw.clear-all',
  'review.ribbonDeleteComment',
  'review.delete-resolved-comments',
  'review.delete-all-comments',
  'review.reject-one',
  'review.reject-all',
  'hf.remove=header',
  'hf.remove=footer',
  'hf.removePageNumbers',
  'table-layout.ribbonDeleteColumn',
  'table-layout.ribbonDeleteRow',
  'table-layout.ribbonDeleteTable',
]

/**
 * Controls that are no command of their own: the tabs, the split buttons' palette carets, and
 * the list galleries' presets (pictures of a list, named by no word).
 */
const SKIP = [
  '[data-ribbon-tab]',
  '[data-ribbon-fold]',
  '[data-command="home.color"]',
  '[data-command="table.tableBorders"]',
  '.list-gallery-card',
].join(', ')

/** Shortcut rows a drawn control, the File menu or quick access already shows. */
const SHOWN = new Set(
  'open save save-as print undo redo command-search cut copy paste paste-plain select-all find replace bold italic underline grow-font shrink-font superscript subscript change-case copy-format clear-formatting align-left align-center align-right align-justify indent outdent formatting-marks page-break link comment footnote endnote field-date field-time track-changes zoom-in zoom-out zoom-100'.split(
    ' ',
  ),
)

/** A menu row that shares its command with its siblings is `<command>=<value>`. */
const idOf = (control: HTMLElement): string | undefined =>
  control.dataset.value !== undefined && control.closest('[data-rb-panel]')
    ? `${control.dataset.command}=${control.dataset.value}`
    : undefined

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
  return (idOf(element as HTMLElement) ?? element.getAttribute('data-command')) === id
}

const ribbonOf = (root: Element | null | undefined) =>
  root?.matches('.docs-ribbon') ? root : (root?.querySelector('.docs-ribbon') ?? null)

/** a lazy tab's code, loaded before the tab is drawn */
const loadTab = (tab: string) =>
  (ribbonTabs as Record<string, { load(): Promise<unknown> } | undefined>)[tab]?.load()

type TabCommand = SearchCommand & { menu?: string }

/** the commands `domSource` reads in `root` */
const read = (root: Element) =>
  domSource({ editor: '', root: () => root, skip: SKIP, idOf, noRun: NO_RUN }).commands()

/**
 * A tab's commands, from the ribbon drawn off screen on that tab (in `lang`), each menu button
 * opened there in turn so its rows are read under it. The focus stays where it is.
 */
async function tabCommands(draw: RibbonDrawer, tab: string, lang?: string): Promise<TabCommand[]> {
  await loadTab(tab)
  const focused = document.activeElement as HTMLElement | null
  const host = document.body.appendChild(document.createElement('div'))
  host.style.cssText = 'position: fixed; left: -100000px; top: 0'
  const undraw = draw(tab, host, lang)
  try {
    const commands: TabCommand[] = [...(await read(host))]
    const body = host.querySelector('[data-ribbon-body]')!
    for (const button of body.querySelectorAll<HTMLButtonElement>(
      '[data-command][aria-haspopup]:not(:disabled)',
    )) {
      const opener = commands.find((command) => carries(button, command.id))
      if (!opener) continue
      button.click()
      flushSync()
      await tick()
      const panel = button.parentElement?.querySelector('[data-rb-panel]')
      for (const row of panel ? await read(panel) : [])
        commands.push({ ...row, path: [...opener.path, opener.name], menu: opener.id })
      if (button.getAttribute('aria-expanded') === 'true') button.click()
      flushSync()
    }
    return commands
  } finally {
    undraw()
    host.remove()
    focused?.focus?.({ preventScroll: true })
  }
}

export function source(ctx: DocsSearchContext) {
  /** where each command read off screen lives: its tab and the menu that holds it */
  const places = new Map<string, { tab: string; menu?: string }>()
  /** names by command id, in the interface language and in English */
  const names: [Record<string, string>, Record<string, string>] = [{}, {}]
  const ribbon = () => ribbonOf(ctx.root())

  /** every tab the ribbon offers now (contextual ones only while it shows them), off screen */
  async function tabs(): Promise<SearchCommand[]> {
    const root = ribbon()
    const draw = root && ribbonDrawers.get(root)
    if (!root || !draw) return []
    places.clear()
    const lang = ctx.lang()
    const out: SearchCommand[] = []
    for (const button of root.querySelectorAll<HTMLElement>('[data-ribbon-tab]')) {
      const tab = button.dataset.ribbonTab!
      for (const { menu, ...command } of await tabCommands(draw, tab)) {
        if (!places.has(command.id)) places.set(command.id, { tab, ...(menu ? { menu } : {}) })
        names[0][command.id] = command.name
        out.push(command)
      }
      if (lang !== 'en')
        for (const command of await tabCommands(draw, tab, 'en'))
          names[1][command.id] = command.name
    }
    return out
  }

  /** the shortcut list's keys that no control shows */
  function keys(): SearchCommand[] {
    const lang = ctx.lang()
    return SHORTCUTS.filter((def) => !SHOWN.has(def.id) && !def.ai).map((def) => {
      const name = translate(lang, def.labelKey) + (def.labelSuffix ?? '')
      const nameEn = translate('en', def.labelKey) + (def.labelSuffix ?? '')
      return {
        id: `shortcut.${def.id}`,
        name,
        ...(nameEn !== name ? { nameEn } : {}),
        path: [],
        shortcut: shortcutKeys(def, IS_MAC, lang),
        place: 'shortcut' as const,
      }
    })
  }

  /** File › Export's rows by id, in the interface language and in English */
  function fileNames(): [Record<string, string>, Record<string, string>] {
    const states = ctx.documentCommands()?.list() ?? []
    return [
      Object.fromEntries(states.map((state) => [state.id, state.label])),
      Object.fromEntries(states.map((state) => [state.id, translate('en', state.labelKey)])),
    ]
  }

  /** a command read off screen: its tab, its folded group, its menu */
  async function reveal(id: string): Promise<Element | null> {
    const root = ribbon()
    const place = places.get(id)
    const tab = place && root?.querySelector<HTMLButtonElement>(`[data-ribbon-tab="${place.tab}"]`)
    const body = root?.querySelector<HTMLElement>('[data-ribbon-body]')
    if (!root || !place || !tab || !body) return null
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
    skip: SKIP,
    idOf,
    noRun: NO_RUN,
    // File › Export's rows, from the items the File menu draws them from
    fileItems: () => {
      const registry = ctx.documentCommands()
      return registry ? documentFileItems(registry) : []
    },
    dictionaries: () => [names, fileNames()],
    more: async () => [...(await tabs()), ...keys()],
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
