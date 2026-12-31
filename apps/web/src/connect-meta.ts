// SPDX-License-Identifier: Apache-2.0
// The page narrows its connect-src before any request (docs/spec/architecture.md,
// Connections narrowed at startup): a meta policy adds to the header's and can only
// narrow it. The shell migrates stored keys before this reads the allowed hosts.
import {
  APPLIED_SOURCES_KEY,
  CONNECT_LOOPBACK,
  PROVIDER_API_ORIGINS,
  readAddedHosts,
} from '@gladoffice/ai-web/connect-hosts'
import { appIpc } from '@gladoffice/platform/desktop-window'

type Env = Record<string, string | boolean | undefined>

/** our own sites the build names, the providers, GitHub, local http, the user's hosts */
export function connectSources(env: Env, page: string, added: readonly string[]): string[] {
  const self = new URL(page).origin
  const sites = [
    ...String(env.GLADOFFICE_FONTS_URL ?? '').split(','),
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
      // Publish to the user's repository (docs/spec/publish-site.md, 7)
      'https://api.github.com',
      ...CONNECT_LOOPBACK,
      ...added,
    ]),
  ]
}

/** on the web only: not on the dev server, not in the desktop or mobile app (their own CSP and IPC) */
export function narrows(env: Env): boolean {
  return !env.DEV && !appIpc()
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
