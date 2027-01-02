// SPDX-License-Identifier: Apache-2.0
// The main process's rules that need no Electron object, so the tests run without it
// (docs/spec/desktop-electron.md, Security model).
import { APP_HOST } from './serve'

export const APP_ORIGIN = `app://${APP_HOST}`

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

const PERMISSIONS = new Set([
  'clipboard-sanitized-write',
  // what is shared the person chooses each time (screen-share.ts)
  'display-capture',
  'fullscreen',
  'local-fonts',
  'media',
  'midi',
  // the timer's end, once the user turned that on (tools.md, Timer)
  'notifications',
  'screen-wake-lock',
])

/**
 * Whether the page at `url` (Electron hands over an origin or the frame's full URL) gets
 * `permission`. Media is the microphone (hum to score, recording) and the camera (a recorded
 * talk's picture, the QR code tool); a request that does not say which is refused.
 */
export function permissionAllowed(
  permission: string,
  url: string,
  mediaTypes?: readonly string[],
): boolean {
  if (!isAppUrl(url) || !PERMISSIONS.has(permission)) return false
  if (permission !== 'media') return true
  return !!mediaTypes?.length && mediaTypes.every((type) => type === 'audio' || type === 'video')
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

type Refusable = { preventDefault(): void }

/** the part of Electron's `WebContents` that navigation and webviews go through */
interface Navigable {
  on(
    event: 'will-navigate' | 'will-redirect',
    listener: (event: Refusable, url: string) => void,
  ): unknown
  on(event: 'will-attach-webview', listener: (event: Refusable) => void): unknown
}

/** Keeps a web contents on the app's origin (desktop-electron.md, Security model, Navigation). */
export function keepOnTheApp(contents: Navigable): void {
  const refuseOutside = (event: Refusable, url: string) => {
    if (!isAppUrl(url)) event.preventDefault()
  }
  contents.on('will-navigate', refuseOutside)
  contents.on('will-redirect', refuseOutside)
  contents.on('will-attach-webview', (event) => event.preventDefault())
}

/**
 * The update feed and signing key a run trusts (desktop-electron.md, Updates): a development
 * run takes test ones from its environment, a packaged app never does.
 */
export function updateTrust(
  packaged: boolean,
  env: Readonly<Record<string, string | undefined>>,
): { feed: string | undefined; key: string | null } {
  if (packaged) return { feed: undefined, key: null }
  return { feed: env.GLADOFFICE_UPDATE_URL, key: env.GLADOFFICE_UPDATE_PUBLIC_KEY ?? null }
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

/** how long after a press the page may report the Preview it started */
const PRESS_MS = 1_000

/**
 * The embed the user previews (desktop-electron.md, The guard behind them): the iframe
 * embed's origin, `null` for a snippet, undefined while none is.
 */
export class EmbedPreview {
  site: string | null | undefined
  private current = 0

  /** the Preview's number, which its end names */
  start(frame: string | null, now: number, lastPress: number): number {
    if (now - lastPress > PRESS_MS) throw new Error('Refused: a Preview follows a press.')
    let site: string | null = null
    if (frame !== null) {
      const url = URL.parse(frame)
      if (url?.protocol !== 'https:') throw new Error('Refused: an embed is https.')
      site = url.origin
    }
    this.site = site
    return ++this.current
  }

  /** ends Preview `id` unless a newer one has started; without `id` (a page load), any */
  end(id?: number): void {
    if (id === undefined || id === this.current) this.site = undefined
  }
}

/**
 * Whether a request may go out. The app page and Chromium itself (spellcheck dictionaries,
 * component updates) reach only our own sites. Only while an embed is previewed (`site`)
 * does the app page frame its site, and a frame of another origin (the embed, its frames,
 * the snippet's content page) ask for what it needs.
 */
export function mayLeave(
  own: ReadonlySet<string>,
  request: Outgoing,
  site?: string | null,
): boolean {
  const url = new URL(request.url)
  if (!/^(https?|wss?):$/.test(url.protocol)) return true
  if (own.has(url.origin)) return true
  if (site === undefined || !request.frameOrigin) return false
  if (request.frameOrigin !== APP_ORIGIN) return true
  return request.resourceType === 'subFrame' && url.origin === site
}

const CLOUDFLARE_PATHS =
  /^\/client\/v4\/accounts(?:\/[0-9a-f]{32}\/workers\/(?:subdomain|assets\/upload|scripts(?:\/[a-z0-9-]{1,63}(?:\/(?:assets-upload-session|subdomain))?)?))?$/

const GITHUB_PATHS =
  /^\/(?:repos\/[\w-]+\/[\w.-]+|repositories\/\d+)(?:\/git\/(?:ref|refs|commits|trees|blobs)(?:\/[\w./%-]+)?|\/contents\/[\w./-]*\.gladoffice\.json)?$/

/** what the content of a website reads besides: the repositories of a token and a commit's builds */
const GITHUB_READS =
  /^\/(?:user\/repos|repos\/[\w-]+\/[\w.-]+\/(?:commits\/[0-9a-f]{40}\/check-runs|actions\/runs))$/

/** a request of the publishing session, as Electron describes it */
interface Asked {
  url: string
  method: string
  uploadData?: { bytes?: Buffer }[] | undefined
}

/** GraphQL has one address for reading and changing everything the token reaches: only queries pass */
function onlyReads({ method, uploadData = [] }: Asked): boolean {
  if (method !== 'POST') return false
  try {
    const body = Buffer.concat(uploadData.map(({ bytes }) => bytes ?? Buffer.alloc(0)))
    const { query } = JSON.parse(body.toString('utf8')) as { query?: unknown }
    return (
      typeof query === 'string' &&
      /^\s*query\b/.test(query) &&
      !/\b(?:mutation|subscription)\b/.test(query)
    )
  } catch {
    return false
  }
}

/**
 * Whether the publishing session may send a request (docs/spec/publish-site.md, 3 and 7;
 * docs/spec/site-content.md, 7): only while a publish the person agreed to runs or a call for a website's
 * content is served, and only what they ask of Cloudflare or GitHub.
 */
export function publishMayReach(
  request: Asked,
  ...runs: { readonly requesting: boolean }[]
): boolean {
  const asked = URL.parse(request.url)
  if (!asked || !runs.some(({ requesting }) => requesting)) return false
  if (asked.origin === 'https://api.github.com')
    return asked.pathname === '/graphql'
      ? onlyReads(request)
      : GITHUB_PATHS.test(asked.pathname) ||
          (request.method === 'GET' && GITHUB_READS.test(asked.pathname))
  return asked.origin === 'https://api.cloudflare.com' && CLOUDFLARE_PATHS.test(asked.pathname)
}

const SIGN_IN_ADDRESSES = new Set([
  'POST https://github.com/login/device/code',
  'POST https://github.com/login/oauth/access_token',
  'POST https://api.github.com/credentials/revoke',
  'POST https://dash.cloudflare.com/oauth2/token',
  'POST https://dash.cloudflare.com/oauth2/revoke',
  'GET https://api.github.com/user',
  'GET https://api.github.com/user/installations',
  'GET https://api.cloudflare.com/client/v4/accounts',
])

/**
 * Whether the publishing session may send a request of a sign-in, a renewal or a list of what the
 * sign-in reaches (docs/spec/publish-sign-in.md, 4): only while one runs.
 */
export function signInMayReach(
  { url, method }: Asked,
  signIns: { readonly requesting: boolean },
): boolean {
  const asked = URL.parse(url)
  if (!asked || !signIns.requesting) return false
  const address = `${method} ${asked.origin}${asked.pathname}`
  return (
    SIGN_IN_ADDRESSES.has(address) ||
    /^GET https:\/\/api\.github\.com\/user\/installations\/\d+\/repositories$/.test(address)
  )
}

/** GitHub's release pages and the host its downloads redirect to (checked 2026-12-11). */
const RELEASE_ORIGINS = new Set([
  'https://github.com',
  'https://release-assets.githubusercontent.com',
])

/**
 * Whether electron-updater's own session may send a request (desktop-electron.md, Updates):
 * only while a check or download the update policy allows runs, and only to GitHub's
 * releases or the test feed (`GLADOFFICE_UPDATE_URL`) it was given. Work fully offline stops
 * it too (desktop.md, Offline mode: update checks included).
 */
export function updaterMayReach(
  url: string,
  updates: { readonly requesting: boolean },
  offline: { readonly noNetwork: boolean } | undefined,
  feed?: string,
): boolean {
  if (!updates.requesting || offline?.noNetwork) return false
  try {
    const { origin } = new URL(url)
    return RELEASE_ORIGINS.has(origin) || (!!feed && origin === new URL(feed).origin)
  } catch {
    return false
  }
}
