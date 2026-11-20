// SPDX-License-Identifier: Apache-2.0
import { platformShortcuts, type Lang } from '@gladoffice/i18n'
import { isRibbonToggleShortcut, readRibbonCollapsed, RIBBON_TOGGLE_SHORTCUT } from '@gladoffice/ui'

/**
 * Word for Mac "Collapse ribbon" for the Svelte ribbon: the selected tab doubles
 * as the collapse control, any tab expands a collapsed band, a double-click on a tab and
 * Ctrl+F1 (⌥⌘R on macOS) toggle, and the state persists in localStorage.
 */
export class RibbonCollapse {
  collapsed = $state(false)
  /** State before each of the last two presses (a double-click arrives after its clicks). */
  #presses: boolean[] = []

  constructor(private readonly storageKey: string) {
    this.collapsed = readRibbonCollapsed(storageKey)
  }

  get rootClass(): string {
    return `ribbon-collapsible${this.collapsed ? ' ribbon-collapsed' : ''}`
  }

  toggle = (): void => {
    this.collapsed = !this.collapsed
    try {
      localStorage.setItem(this.storageKey, this.collapsed ? '1' : '0')
    } catch {
      /* private mode or quota: the toggle still works for this session */
    }
  }

  /** Call from every tab's click handler. */
  onTabPress(wasActive: boolean): void {
    this.#presses = [...this.#presses.slice(-1), this.collapsed]
    if (this.collapsed || wasActive) this.toggle()
  }

  onTabsDoubleClick = (event: MouseEvent): void => {
    const button = (event.target as Element | null)?.closest('button')
    if (!button || button.closest('.gladoffice-quick-access, .gladoffice-file-menu')) return
    const before = this.#presses[0] ?? this.collapsed
    this.#presses = []
    if (this.collapsed === before) this.toggle()
  }

  /** `active` whenever the band shows: a collapsed tab row has no selected tab. */
  tabActive(isActive: boolean): boolean {
    return isActive && !this.collapsed
  }

  tabTip(
    isActive: boolean,
    labels: { collapse: string; expand: string },
    lang: Lang = 'en',
  ): string | undefined {
    const keys = platformShortcuts(RIBBON_TOGGLE_SHORTCUT, lang)
    if (this.collapsed) return `${labels.expand} (${keys})`
    return isActive ? `${labels.collapse} (${keys})` : undefined
  }

  /** Ctrl+F1 / ⌥⌘R; returns the listener's teardown. */
  listen(): () => void {
    const onKey = (event: KeyboardEvent): void => {
      if (!isRibbonToggleShortcut(event)) return
      event.preventDefault()
      this.toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }
}
