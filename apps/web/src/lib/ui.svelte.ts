// SPDX-License-Identifier: Apache-2.0
import { readLocalPref } from '@gladoffice/platform/local-pref'
import { pageCards } from '../page-cards'
import { homePageCards, type PageId } from '../shell-registry'
import { hashOverlay } from './hash-overlay'
import { historyStep } from './history-queue'
import { openAgentDock } from './agent-dock.svelte'

/** where a Home choice of the Settings dialog is kept, `hidden` when off (docs/spec/shell.md, Settings) */
export const homeKey = (name: 'heading' | 'descriptions') => `gladoffice.home.${name}`
/** whether that Home choice is off */
export const hiddenHome = (name: 'heading' | 'descriptions') =>
  readLocalPref(homeKey(name)) === 'hidden'

/** Shell-level overlays that editors can also ask for (Ctrl+K inside an editor). */
export const ui = $state<{
  /** the Settings dialog (docs/spec/shell.md, Settings) and its Home choices, which it writes */
  settingsOpen: boolean
  homeHeading: boolean
  homeDescriptions: boolean
  /** bumped when Settings replaces the stored Home layout, so Home reads it again */
  homeLayout: number
  paletteOpen: boolean
  /** a template link to show on Home: a template's id, or none for the gallery */
  templateLink: { id?: string; params?: string } | undefined
  /** the tab whose name is a field now (docs/spec/shell.md, Header › Tabs › Names) */
  renaming: string | undefined
  /**
   * the page shown in Home's place (docs/spec/shell.md, Tools card), the query of the address
   * that opened it, what the address names in it (`#/tools/<id>`), and its own document title
   */
  page: PageId | undefined
  pageQuery: string
  /** bumped when an address opens with another query than the page shows */
  pageVisit: number
  pagePart: string
  pageTitle: string
  /** the tab whose Version history is open (docs/spec/version-history.md) */
  versionHistory: string | undefined
  /** the tab whose Inspect document is open (docs/spec/office-hidden-data.md, Editors) */
  inspectDocument: string | undefined
}>({
  settingsOpen: false,
  homeHeading: !hiddenHome('heading'),
  homeDescriptions: !hiddenHome('descriptions'),
  homeLayout: 0,
  paletteOpen: false,
  templateLink: undefined,
  renaming: undefined,
  page: undefined,
  pageQuery: '',
  pageVisit: 0,
  pagePart: '',
  pageTitle: '',
  versionHistory: undefined,
  inspectDocument: undefined,
})

const partOf = (route: string) => route.split('?')[0]!.split('/').slice(1).join('/')

/** the page a hash route names (`viewers`, `convert?to=pdf`, `tools/units?from=km`), if any */
export function homePageRoute(route: string): PageId | undefined {
  const name = route.split('?')[0]!
  if (name === 'convert') return name
  return homePageCards.find(({ id }) => id === (id === 'tools' ? name.split('/')[0] : name))?.id
}

/** the page of an address, with what the address says of it (App.svelte, main.ts) */
export function showPage(page: PageId, route: string, query: string): void {
  ui.page = page
  ui.pagePart = partOf(route)
  if (query !== ui.pageQuery) ui.pageVisit++
  ui.pageQuery = query
}

/** A page in Home's place, with its own history entry; `part` is a tool's id. */
export function openHomePage(id: PageId, part = ''): void {
  const route = part
    ? `#/${id}/${part}`
    : (pageCards().find((card) => card.id === id)?.href ?? `#/${id}`)
  showPage(id, route.slice(2), route.split('?')[1] ?? '')
  void historyStep(() => {
    if (location.hash !== route) history.pushState(null, '', route)
  })
}

/** The Settings dialog's address (docs/spec/shell.md, Settings › Address). */
export const SETTINGS_ROUTE = '#/settings'

const settingsAddress = hashOverlay((hash) => /^#\/?settings\/?$/.test(hash))

/** The gear or the Menu's row opened Settings: over whatever is in front, in a history entry. */
export function openSettings(): void {
  ui.settingsOpen = true
  settingsAddress.pushed(SETTINGS_ROUTE)
}

/**
 * Settings closed: back to the address it was opened over (Home's when opened by address);
 * resolves once that Back has landed.
 */
export function settingsClosed(): Promise<void> {
  ui.settingsOpen = false
  return settingsAddress.closed()
}

/**
 * The Settings address opens its dialog over Home, and the AI settings address the agent dock
 * over Home with its settings expanded, as the header does; any other address closes
 * Settings, as it does the Install dialog.
 */
export function followDialogRoute(route: string): boolean {
  if (route === 'settings') {
    if (!ui.settingsOpen) settingsAddress.followed('#/home')
    ui.settingsOpen = true
    return true
  }
  if (ui.settingsOpen) {
    ui.settingsOpen = false
    settingsAddress.left()
  }
  if (route !== 'ai-settings') return false
  openAgentDock('key')
  return true
}
