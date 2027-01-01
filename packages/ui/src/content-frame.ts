// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
/**
 * Frames that show content the app did not write (docs/spec/architecture.md, Outside
 * content) load their page from the content origin, never the app's: production
 * `usercontent.<site>` (or the build's GLADOFFICE_USERCONTENT_URL), a local app's port + 10,
 * the desktop app's `gladoffice-content` scheme. The page says when it is ready; the app
 * then sends it the content, once, and only to that frame. Origins, pages and policies:
 * apps/web/config/usercontent.ts.
 */
import { appIpc } from '@gladoffice/platform/desktop-window'

/** the content site's pages (config/usercontent.ts) */
export type ContentPage =
  | 'show'
  | 'embed'
  | 'present'
  | 'svg-run'
  | 'svg-record'
  | 'lottie'
  | 'measure-hyperframes'
  | 'code'
  | 'html2docx'

/** the sandbox each page is framed with; its own policy carries the same */
export const CONTENT_SANDBOX: Readonly<Record<ContentPage, string>> = {
  code: 'allow-scripts',
  show: 'allow-scripts allow-popups allow-popups-to-escape-sandbox',
  embed: 'allow-scripts allow-popups allow-popups-to-escape-sandbox',
  present: 'allow-scripts',
  'svg-run': 'allow-scripts',
  'svg-record': 'allow-scripts',
  lottie: 'allow-scripts',
  'measure-hyperframes': 'allow-scripts',
  // the one named exception (architecture.md, Outside content): html2canvas reads a child
  // frame of its own, which another opaque origin would refuse; still not the app's origin
  html2docx: 'allow-scripts allow-same-origin',
}

/** the origin a framed content page's messages come from: its own one, else opaque */
export function contentFrameOrigin(frame: HTMLIFrameElement): string {
  const flags = (frame.getAttribute('sandbox') ?? '').split(/\s+/)
  return flags.includes('allow-same-origin') ? contentOrigin() : 'null'
}

// each read as `import.meta.env.<name>`, which the build replaces by its value: a read of the
// whole `import.meta.env` would put every build variable into the chunk (about 1 KB Brotli)
const contentSiteUrl = (): string | undefined => import.meta.env.GLADOFFICE_USERCONTENT_URL
const contentPages = (): string | undefined => import.meta.env.GLADOFFICE_USERCONTENT_PAGES

/** the content origin for this app */
export function contentOrigin(): string {
  if (appIpc()) return 'gladoffice-content://localhost'
  const { protocol, hostname, port } = globalThis.location
  // a local app (this machine, or a preview on the LAN by its address): its own scheme and
  // host, ten ports up
  if (hostname === 'localhost' || /^(\d+\.){3}\d+$|^\[/.test(hostname))
    return `${protocol}//${hostname}:${Number(port || (protocol === 'https:' ? 443 : 80)) + 10}`
  const site = contentSiteUrl()
  if (site) return new URL(site).origin
  return `${protocol}//usercontent.${hostname.replace(/^www\./, '')}`
}

/** a page's address on the content origin */
export function contentUrl(page: ContentPage): string {
  let pages: Partial<Record<ContentPage, string>> = {}
  try {
    pages = JSON.parse(contentPages() ?? '{}') as typeof pages
  } catch {
    /* plain names */
  }
  return `${contentOrigin()}/${pages[page] ?? `${page}.html`}`
}

/**
 * Calls `on` with the type of each message `frame`'s content page sends, only from that frame
 * and from the origin its sandbox gives it (`contentFrameOrigin`); returns a function that
 * stops listening.
 */
function fromPage(frame: HTMLIFrameElement, on: (type: unknown, origin: string) => void) {
  const listen = (event: MessageEvent) => {
    const origin = contentFrameOrigin(frame)
    if (event.source !== frame.contentWindow || event.origin !== origin) return
    on((event.data as { type?: unknown } | null)?.type, origin)
  }
  addEventListener('message', listen)
  return () => removeEventListener('message', listen)
}

/** Sends `message` to `frame`'s page alone. */
function send(frame: HTMLIFrameElement, message: Record<string, unknown>, origin: string) {
  // an opaque origin can only be addressed as '*'; the frame is the only receiver either way
  frame.contentWindow?.postMessage(
    { ...message, type: 'gladoffice-content' },
    origin === 'null' ? '*' : origin,
  )
}

/**
 * Sends `message` to `frame` once its content page says it is ready, and again whenever it
 * reloads. Returns a function that stops listening.
 */
export function sendWhenReady(
  frame: HTMLIFrameElement,
  message: Record<string, unknown>,
): () => void {
  return fromPage(frame, (type, origin) => {
    if (type === 'gladoffice-content-ready') send(frame, message, origin)
  })
}

/**
 * Where each content frame's page is: loading, loaded without a ready (an error page), sent
 * its content, or showing it (it said so just before, `gladoffice-content-shown`). No entry:
 * never loaded.
 */
const phases = new WeakMap<HTMLIFrameElement, 'loading' | 'loaded' | 'sent' | 'shown'>()

/** what each content frame was given to show, for a picture of it (the AI's render) */
const shown = new WeakMap<HTMLIFrameElement, Record<string, unknown>>()

/** The message a content frame shows, or undefined for another frame. */
export function contentOf(frame: HTMLIFrameElement): Record<string, unknown> | undefined {
  return shown.get(frame)
}

/**
 * A Svelte attachment that frames `page` and shows `message` in it: the frame element gets
 * its address, its sandbox and the listener; removing it stops listening. New content
 * replaces what the frame shows: a page takes one message, so the frame loads its page again
 * for it, once the page has taken the last one. A page still loading gets the new content
 * when it is ready; a frame whose load ended without a ready loads its page again.
 */
export function contentFrame(page: ContentPage, message: Record<string, unknown>) {
  return (frame: HTMLIFrameElement) => {
    shown.set(frame, message)
    frame.setAttribute('sandbox', CONTENT_SANDBOX[page])
    const url = contentUrl(page)
    const load = () => {
      // the same page again: setting the same address does not reload it in every browser
      if (phases.has(frame) && frame.src === url) frame.contentWindow?.location.replace(url)
      else frame.src = url
      phases.set(frame, 'loading')
    }
    // a page shows what it was sent with document.open, which stops a load of its frame begun
    // before then: the load waits until the page says it took it
    let loadWhenShown = false
    const stop = fromPage(frame, (type, origin) => {
      if (type === 'gladoffice-content-ready') {
        // after shown, a ready may come from what the page shows (an embed snippet), which
        // never says shown: answered, in case the frame reloaded by itself, but not waited on
        if (phases.get(frame) !== 'shown') phases.set(frame, 'sent')
        send(frame, message, origin)
      } else if (type === 'gladoffice-content-shown' && phases.get(frame) === 'sent') {
        phases.set(frame, 'shown')
        if (loadWhenShown) load()
        loadWhenShown = false
      } else if (type === 'gladoffice-content-leave' && page === 'show') {
        // F6 pressed in the page, as if on the frame: the shell moves the focus. Only from the
        // page that runs no script of its content
        frame.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'F6', bubbles: true, cancelable: true }),
        )
      }
    })
    // a load that ends before a ready (in either order, the ready still counts) failed or is
    // not our page: new content loads it again
    const loaded = () => {
      if (phases.get(frame) === 'loading') phases.set(frame, 'loaded')
    }
    frame.addEventListener('load', loaded)
    const phase = phases.get(frame)
    if (phase === 'sent') loadWhenShown = true
    else if (phase !== 'loading' || frame.src !== url) load()
    return () => {
      stop()
      frame.removeEventListener('load', loaded)
    }
  }
}
