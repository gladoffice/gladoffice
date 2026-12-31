// SPDX-License-Identifier: Apache-2.0
// Which window holds the app's IPC (docs/spec/desktop-electron.md, Page transport): the
// Electron desktop app's preload, or the mobile app's Tauri IPC (docs/spec/mobile.md). Both
// give it to the main frame only: an editor frame of the same origin reaches it through the
// top window, as it could anyway; a frame of another origin cannot. No imports but a
// type, so the content frame and the connect policy read it without the platform's main chunk.

import type { ElectronDesktop } from './desktop'

export interface AppWindow {
  /** Electron's preload (apps/desktop/electron/preload.ts) */
  gladofficeDesktop?: unknown
  /** Tauri's IPC, in the mobile app only */
  __TAURI_INTERNALS__?: unknown
  /** Set by the mobile app before the page runs (apps/mobile/src-tauri/src/mobile.rs). */
  __GLADOFFICE_MOBILE__?: unknown
}

export interface AppIpc {
  window: AppWindow
  /** the page is the app's main frame (the shell), not an editor frame */
  own: boolean
}

const MOBILE_SYSTEMS: unknown[] = ['android', 'ios']

function ipcOf(value: unknown, own: boolean): AppIpc | undefined {
  const window = value as AppWindow | null | undefined
  if (window?.gladofficeDesktop) return { window, own }
  if (window?.__TAURI_INTERNALS__ && MOBILE_SYSTEMS.includes(window.__GLADOFFICE_MOBILE__))
    return { window, own }
  return undefined
}

/** The app's IPC, the page's own or the top window's; undefined in a browser. */
export function appIpc(): AppIpc | undefined {
  const own = ipcOf(globalThis, true)
  if (own) return own
  try {
    const top = (globalThis as { top?: unknown }).top
    return top && top !== globalThis ? ipcOf(top, false) : undefined
  } catch {
    return undefined // a frame of another origin
  }
}

/** the desktop app's preload object; undefined in a browser and the mobile app */
export const electron = () => appIpc()?.window.gladofficeDesktop as ElectronDesktop | undefined

/**
 * Tells the desktop app's request guard that an embed's Preview starts (`frame`: the iframe
 * embed's address, null for a snippet), as it lets the embed's site in only until
 * `embedPreviewEnded` names the number this resolves to (docs/spec/desktop-electron.md, The
 * guard behind them). Undefined where no guard listens (a browser, the mobile app).
 */
export const embedPreviewed = (frame: string | null) =>
  electron()?.invoke('embed_previewed', { frame }) as Promise<number> | undefined

export const embedPreviewEnded = (id: number) => electron()?.invoke('embed_preview_ended', { id })
