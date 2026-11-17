// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile } from '@gladoffice/platform'
import { homePageCards, type HomePageId } from '../shell-registry'

/** Shell-level overlays that editors can also ask for (Ctrl+K inside an editor). */
export const ui = $state<{
  aiOpen: boolean
  paletteOpen: boolean
  aboutOpen: boolean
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
  /** the SVG assets dialog, which opens an asset in a new SVG tab (svg-editor.md, SVG assets) */
  svgAssets: boolean
  /** set while the dialog is in insert mode: hands the picked asset's file (or null) back */
  svgAssetInsert: ((file: OfficeFile | null) => void) | undefined
}>({
  aiOpen: false,
  paletteOpen: false,
  aboutOpen: false,
  templateLink: undefined,
  renaming: undefined,
  page: undefined,
  pageQuery: '',
  svgAssets: false,
  svgAssetInsert: undefined,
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

/** Static site controls enter Home and open the same dialogs as the live header. */
export function followDialogRoute(route: string): boolean {
  if (route !== 'ai-settings' && route !== 'about') return false
  ui.aiOpen = route === 'ai-settings'
  ui.aboutOpen = route === 'about'
  return true
}
