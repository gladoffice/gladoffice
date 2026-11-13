// SPDX-License-Identifier: Apache-2.0
// The page narrows its connect-src before any request (docs/spec/architecture.md,
// Connections narrowed at startup): a meta policy adds to the header's and can only
// narrow it. Imported by every page entry right after the Trusted Types default policy.
import {
  APPLIED_SOURCES_KEY,
  CONNECT_LOOPBACK,
  PROVIDER_API_ORIGINS,
  readAddedHosts,
  TIMESTAMP_ORIGINS,
} from '@gladoffice/ai-web/connect-hosts'

type Env = Record<string, string | boolean | undefined>

/** our own sites the build names, the providers, the timestamp servers, local http, the user's hosts */
export function connectSources(env: Env, page: string, added: readonly string[]): string[] {
  const self = new URL(page).origin
  const sites = [
    env.GLADOFFICE_FONTS_URL,
    env.GLADOFFICE_TEMPLATES_URL,
    env.GLADOFFICE_MUSIC_URL,
    ...String(env.GLADOFFICE_IMAGES_URL ?? '').split(','),
  ]
    .filter((url): url is string => typeof url === 'string' && url.trim() !== '')
    .map((url) => new URL(url.trim(), page).origin)
    .filter((origin) => origin !== self)
  return [
    ...new Set([
      "'self'",
      'blob:',
      ...sites,
      ...PROVIDER_API_ORIGINS,
      ...TIMESTAMP_ORIGINS,
      ...CONNECT_LOOPBACK,
      ...added,
    ]),
  ]
}

/** on the web only: not on the dev server, not in the desktop or mobile app (their own CSP and IPC) */
export function narrows(env: Env): boolean {
  if (env.DEV) return false
  const tauri = (w: unknown) => !!(w as { __TAURI_INTERNALS__?: unknown } | null)?.__TAURI_INTERNALS__
  if (tauri(globalThis)) return false
  try {
    if (tauri((globalThis as { top?: unknown }).top)) return false
  } catch {
    /* a frame of another origin: not the app's */
  }
  return true
}

export function installConnectMeta(env: Env): void {
  if (!narrows(env) || typeof document === 'undefined') return
  const sources = connectSources(env, location.href, readAddedHosts())
  const meta = document.createElement('meta')
  meta.httpEquiv = 'Content-Security-Policy'
  meta.content = `connect-src ${sources.join(' ')}`
  document.head.append(meta)
  ;(globalThis as { [APPLIED_SOURCES_KEY]?: string[] })[APPLIED_SOURCES_KEY] = sources
}

installConnectMeta({
  DEV: import.meta.env.DEV,
  GLADOFFICE_FONTS_URL: import.meta.env.GLADOFFICE_FONTS_URL,
  GLADOFFICE_TEMPLATES_URL: import.meta.env.GLADOFFICE_TEMPLATES_URL,
  GLADOFFICE_IMAGES_URL: import.meta.env.GLADOFFICE_IMAGES_URL,
  GLADOFFICE_MUSIC_URL: import.meta.env.GLADOFFICE_MUSIC_URL,
})
