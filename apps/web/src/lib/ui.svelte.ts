// SPDX-License-Identifier: Apache-2.0
import { readLocalPref } from '@gladoffice/platform/local-pref'
import { homePageCards, type HomePageId } from '../shell-registry'

/** where a Home choice of the Settings dialog is kept, `hidden` when off (docs/spec/shell.md, Settings) */
export const homeKey = (name: 'heading' | 'descriptions') => `gladoffice-home-${name}`
/** whether that Home choice is off */
export const hiddenHome = (name: 'heading' | 'descriptions') => readLocalPref(homeKey(name)) === 'hidden'

/** Shell-level overlays that editors can also ask for (Ctrl+K inside an editor). */
export const ui = $state<{
  aiOpen: boolean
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
   * the page card's page shown in Home's place, Other viewers or Batch convert
   * (docs/spec/shell.md, Batch convert page), and the query of the address that opened it
   */
  page: HomePageId | undefined
  pageQuery: string
  /** the tab whose Version history is open (docs/spec/version-history.md) */
  versionHistory: string | undefined
  /** the tab whose Inspect document is open (docs/spec/office-hidden-data.md, Editors) */
  inspectDocument: string | undefined
}>({
  aiOpen: false,
  settingsOpen: false,
  homeHeading: !hiddenHome('heading'),
  homeDescriptions: !hiddenHome('descriptions'),
  homeLayout: 0,
  paletteOpen: false,
  templateLink: undefined,
  renaming: undefined,
  page: undefined,
  pageQuery: '',
  versionHistory: undefined,
  inspectDocument: undefined,
})

/** the page card a hash route names (`viewers`, `convert?to=pdf`), if any */
export function homePageRoute(route: string): HomePageId | undefined {
  const name = route.split('?')[0]
  return homePageCards.find((card) => card.id === name)?.id
}

/** A page card: its page in Home's place, with its own history entry. */
export function openHomePage(id: HomePageId): void {
  ui.page = id
  ui.pageQuery = ''
  const route = homePageCards.find((card) => card.id === id)!.route
  if (location.hash !== route) history.pushState(null, '', route)
}

/** The AI settings and Settings addresses open their dialogs over Home, as the header does. */
export function followDialogRoute(route: string): boolean {
  if (route !== 'ai-settings' && route !== 'settings') return false
  ui.aiOpen = route === 'ai-settings'
  ui.settingsOpen = route === 'settings'
  return true
}
