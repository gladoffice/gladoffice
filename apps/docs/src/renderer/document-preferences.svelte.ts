// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: own document preferences with Svelte runes and injected subscriptions.
import {
  DEFAULT_AI_PANEL_PREFS,
  normalizeAiPanelPrefs,
} from '../../../../packages/ui/src/ai-panel-prefs'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'

export function createDocumentTheme(host: DesktopApi) {
  function uiDark() {
    const value = document.documentElement.dataset.theme
    return (
      value === 'dark' ||
      (value !== 'light' && (window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false))
    )
  }
  function documentDark() {
    const value = document.documentElement.dataset.docTheme
    return value === 'dark' || (value !== 'light' && uiDark())
  }
  let ui = $state(uiDark())
  let page = $state(documentDark())
  $effect(() => {
    const update = () => {
      ui = uiDark()
      page = documentDark()
    }
    const offUi = host.onThemeChanged?.(update)
    const offPage = host.onDocumentThemeChanged?.(update)
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    media?.addEventListener('change', update)
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-doc-theme'],
    })
    return () => {
      offUi?.()
      offPage?.()
      observer.disconnect()
      media?.removeEventListener('change', update)
    }
  })
  return {
    get uiDark() {
      return ui
    },
    get documentDark() {
      return page
    },
  }
}

export function createDocumentAutoSavePreference(host: DesktopApi) {
  let global = { on: false, updatedAt: 0 }
  function resolve(raw: string | null) {
    if (raw === '1' || raw === '0') return global.updatedAt === 0 ? raw === '1' : global.on
    try {
      const value = JSON.parse(raw ?? 'null')
      if (value && typeof value.on === 'boolean' && value.base === global.updatedAt)
        return value.on as boolean
    } catch {
      /* Invalid preferences follow the shell default. */
    }
    return global.on
  }
  let value = $state(resolve(localStorage.getItem('aidocs.autoSave')))
  $effect(() => {
    let alive = true
    const apply = (next: typeof global) => {
      if (!alive || !next || typeof next.on !== 'boolean' || typeof next.updatedAt !== 'number')
        return
      global = next
      value = resolve(localStorage.getItem('aidocs.autoSave'))
    }
    void host
      .getAutoSaveDefault?.()
      .then(apply)
      .catch(() => {})
    const off = host.onAutoSaveDefaultChanged?.(apply)
    return () => {
      alive = false
      off?.()
    }
  })
  return {
    get value() {
      return value
    },
    set(on: boolean) {
      localStorage.setItem('aidocs.autoSave', JSON.stringify({ on, base: global.updatedAt }))
      value = on
    },
  }
}

export function createDocumentAiPanelPreference(host: DesktopApi) {
  let prefs = $state.raw(DEFAULT_AI_PANEL_PREFS)
  $effect(() => {
    let alive = true
    const apply = (next: unknown) => {
      if (alive) prefs = normalizeAiPanelPrefs(next)
    }
    void host
      .getAiPanelPrefs()
      .then(apply)
      .catch(() => {})
    const off = host.onAiPanelPrefsChanged(apply)
    return () => {
      alive = false
      off()
    }
  })
  return {
    get openInNewDocs() {
      return prefs.openInNewDocs
    },
    initialOpen(available: boolean): boolean {
      return available && prefs.openInNewDocs && localStorage.getItem('aidocs.showAi') !== '0'
    },
    remember(open: boolean, available: boolean): void {
      if (available && prefs.openInNewDocs) localStorage.setItem('aidocs.showAi', open ? '1' : '0')
    },
  }
}
