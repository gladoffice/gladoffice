// SPDX-License-Identifier: Apache-2.0
// The main process's rules that need no Electron object, so the tests run without it
// (docs/spec/desktop-electron.md, Security model).
import { APP_HOST } from './serve'

const APP_ORIGIN = `app://${APP_HOST}`

/** An address on the app's own origin: the origin itself or any URL of it. */
export function isAppUrl(url: string): boolean {
  try {
    const { protocol, host } = new URL(url)
    return protocol === 'app:' && host === APP_HOST
  } catch {
    return false
  }
}

/** A download the page itself made (`downloadFile`'s object URL), never an embed's. */
export const isAppDownload = (url: string) => url.startsWith(`blob:${APP_ORIGIN}/`)

const PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen', 'local-fonts', 'media'])

/**
 * Whether the page at `url` (Electron hands over an origin or the frame's full URL) gets
 * `permission`. Media is the microphone only (hum to score, recording), never the camera.
 */
export function permissionAllowed(
  permission: string,
  url: string,
  mediaTypes?: readonly string[],
): boolean {
  if (!isAppUrl(url) || !PERMISSIONS.has(permission)) return false
  if (permission !== 'media') return true
  return !!mediaTypes?.length && mediaTypes.every((type) => type === 'audio')
}

/** how long after a click or key press a page may still open a link */
const GESTURE_MS = 1_000

/**
 * Links a page opens in the system's browser (`window.open`, `target=_blank`). Electron has
 * no popup blocker, so a script in an embed the user previewed could open tabs without end:
 * one link per click or key press, soon after it, and only http(s).
 */
export class ExternalLinks {
  private gesture = -Infinity

  input(now: number): void {
    this.gesture = now
  }

  mayOpen(url: string, now: number): boolean {
    if (!/^https?:\/\//i.test(url) || now - this.gesture > GESTURE_MS) return false
    this.gesture = -Infinity
    return true
  }
}

/** The https origins the CSP names: our own sites (AGENTS.md, No third-party requests). */
export function ownOrigins(csp: string): Set<string> {
  return new Set([...csp.matchAll(/https:\/\/[^\s;]+/g)].map(([source]) => new URL(source).origin))
}

interface Outgoing {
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

/** GitHub's release pages and the host its downloads redirect to (checked 2026-12-11). */
const RELEASE_ORIGINS = new Set([
  'https://github.com',
  'https://release-assets.githubusercontent.com',
])

/**
 * Whether electron-updater's own session may send a request (desktop-electron.md, Updates):
 * only while a check or download the update policy allows runs, and only to GitHub's
 * releases or the test feed (`GLADOFFICE_UPDATE_URL`) it was given.
 */
export function updaterMayReach(url: string, running: boolean, feed?: string): boolean {
  if (!running) return false
  try {
    const { origin } = new URL(url)
    return RELEASE_ORIGINS.has(origin) || (!!feed && origin === new URL(feed).origin)
  } catch {
    return false
  }
}
