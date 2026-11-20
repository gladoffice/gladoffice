// SPDX-License-Identifier: Apache-2.0
// Which app this page runs in (docs/spec/desktop.md, docs/spec/mobile.md): the desktop app's
// main frame, one of its editor frames, or the mobile app. Light and import-free, so a page
// can ask without loading the platform (`app-kind`); ./tauri.ts builds on it.

export interface TauriInternals {
  invoke<T>(
    command: string,
    args?: unknown,
    options?: { headers?: Record<string, string> },
  ): Promise<T>
  transformCallback(callback: (event: unknown) => void, once?: boolean): number
}
export type TauriWindow = {
  __TAURI_INTERNALS__?: TauriInternals
  /** Set by the mobile app before the page runs (apps/desktop/src-tauri/src/mobile.rs). */
  __GLADOFFICE_MOBILE__?: unknown
}
export const own = () => (globalThis as TauriWindow).__TAURI_INTERNALS__
/**
 * Tauri gives its IPC entry point to the main frame only. An editor frame of the same
 * origin reaches it through the top window, as it could anyway; another origin cannot.
 */
export function topWindow(): TauriWindow | undefined {
  try {
    const top = (globalThis as { top?: unknown }).top as TauriWindow | null | undefined
    return top && top !== (globalThis as unknown) && top.__TAURI_INTERNALS__ ? top : undefined
  } catch {
    return undefined // a frame of another origin
  }
}
export const topInternals = () => topWindow()?.__TAURI_INTERNALS__
export const internals = () => own() ?? topInternals()

/** The desktop app's main frame (the shell). */
export function isTauri(): boolean {
  return own() !== undefined
}

/** A same-origin frame inside the desktop app (an editor): no files, but keychain and fetch. */
export function isTauriFrame(): boolean {
  return own() === undefined && topInternals() !== undefined
}

/** The mobile app's system, in its main frame or an editor frame; undefined elsewhere. */
export function tauriMobileSystem(): 'android' | 'ios' | undefined {
  const app = own() ? (globalThis as TauriWindow) : topWindow()
  const system = app?.__GLADOFFICE_MOBILE__
  return system === 'android' || system === 'ios' ? system : undefined
}

/** The mobile app, in its main frame or an editor frame. */
export function isTauriMobile(): boolean {
  return tauriMobileSystem() !== undefined
}

/** `platform.app` without loading the platform: 'desktop', 'mobile', or undefined in a browser. */
export function appKind(): 'desktop' | 'mobile' | undefined {
  if (internals() === undefined) return undefined
  return isTauriMobile() ? 'mobile' : 'desktop'
}
