// SPDX-License-Identifier: Apache-2.0
/** Shell-level overlays that editors can also ask for (Ctrl+K inside an editor). */
export const ui = $state<{
  aiOpen: boolean
  paletteOpen: boolean
  aboutOpen: boolean
  /** a template link to show on Home: a template's id, or none for the gallery */
  templateLink: { id?: string; params?: string } | undefined
  /** the tab whose name is a field now (docs/spec/shell.md, Header › Tabs › Names) */
  renaming: string | undefined
}>({
  aiOpen: false,
  paletteOpen: false,
  aboutOpen: false,
  templateLink: undefined,
  renaming: undefined,
})

/** Static site controls enter Home and open the same dialogs as the live header. */
export function followDialogRoute(route: string): boolean {
  if (route !== 'ai-settings' && route !== 'about') return false
  ui.aiOpen = route === 'ai-settings'
  ui.aboutOpen = route === 'about'
  return true
}
