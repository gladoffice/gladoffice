// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import {
  DEFAULT_AI_PANEL_PREFS,
  aiPanelZoom,
  normalizeAiPanelPrefs,
  sameAiPanelPrefs,
  type AiPanelPrefs,
} from './ai-panel-prefs'

let current: AiPanelPrefs = DEFAULT_AI_PANEL_PREFS

/**
 * Renderer-side entry for the shell's AI panel preferences: mirrors the font
 * size onto `<html data-ai-font-size>` plus `--ai-font-zoom` (see
 * ai-panel-prefs.css) and the panel side onto `<html data-ai-panel-side>`.
 */
export function applyAiPanelPrefs(raw: unknown): void {
  const next = normalizeAiPanelPrefs(raw)
  if (sameAiPanelPrefs(next, current)) return
  current = next
  const html = document.documentElement
  html.dataset.aiPanelSide = next.side
  if (next.fontSize === 'default') {
    delete html.dataset.aiFontSize
    html.style.removeProperty('--ai-font-zoom')
  } else {
    html.dataset.aiFontSize = next.fontSize
    html.style.setProperty('--ai-font-zoom', String(aiPanelZoom(next)))
  }
}

/** Panels meet the window edge on either side; each app retains its own width limits. */
export function aiPanelWidthAtPointer(clientX: number): number {
  return current.side === 'right' ? window.innerWidth - clientX : clientX
}

/**
 * Initial open state of an app's AI panel: the app's remembered last state,
 * unless the user turned off "open the AI panel in new documents". Call after
 * the shell prefs have been applied (the apps await them before first render).
 */
export function aiPanelInitiallyOpen(storageKey: string): boolean {
  if (!current.openInNewDocs) return false
  return readLocalPref(storageKey) !== '0'
}

/** Persist the panel state for `aiPanelInitiallyOpen`; a no-op while the setting is off so the memory survives */
export function rememberAiPanelOpen(storageKey: string, open: boolean): void {
  if (!current.openInNewDocs) return
  writeLocalPref(storageKey, open ? '1' : '0')
}
