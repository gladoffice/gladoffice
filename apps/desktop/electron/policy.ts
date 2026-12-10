// SPDX-License-Identifier: Apache-2.0
// The main process's rules that need no Electron object, so the tests run without it
// (docs/spec/desktop-electron.md, Security model).
import { APP_HOST } from './serve'

const APP_ORIGIN = `app://${APP_HOST}`

/** The https origins the CSP names: our own sites (AGENTS.md, No third-party requests). */
export function ownOrigins(csp: string): Set<string> {
  return new Set([...csp.matchAll(/https:\/\/[^\s;]+/g)].map(([source]) => new URL(source).origin))
}

export interface Outgoing {
  url: string
  resourceType: string
  /** the requesting frame's origin; none for the browser's own requests and workers */
  frameOrigin?: string | null
}

/**
 * Whether a request may go out. The app page and Chromium itself (spellcheck dictionaries,
 * component updates) reach only our own sites. An embed the user added loads from its own
 * site once they press Preview: the page frames it only then (CSP `frame-src https:`), and
 * a frame of another origin (an embed, or a content page with its opaque origin) asks for
 * what it needs.
 */
export function mayLeave(own: ReadonlySet<string>, request: Outgoing): boolean {
  const url = new URL(request.url)
  if (!/^(https?|wss?):$/.test(url.protocol)) return true
  if (own.has(url.origin)) return true
  if (request.resourceType === 'subFrame' && request.frameOrigin) return true
  return !!request.frameOrigin && request.frameOrigin !== APP_ORIGIN
}
