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
  'show' | 'embed' | 'present' | 'svg-run' | 'lottie' | 'measure-hyperframes' | 'code' | 'html2docx'

/** the sandbox each page is framed with; its own policy carries the same */
export const CONTENT_SANDBOX: Readonly<Record<ContentPage, string>> = {
  code: 'allow-scripts',
  show: 'allow-scripts allow-popups allow-popups-to-escape-sandbox',
  embed: 'allow-scripts allow-popups allow-popups-to-escape-sandbox',
  present: 'allow-scripts',
  'svg-run': 'allow-scripts',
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

/** the content frames whose page has said it is ready, and has not navigated since */
const readyFrames = new WeakSet<HTMLIFrameElement>()

/**
 * Sends `message` to `frame` once its content page says it is ready, and again whenever it
 * reloads; at once when the page is ready already (the content changed, the page did not).
 * Only that frame's ready counts, from the origin its sandbox gives it (`contentFrameOrigin`),
 * and the message goes to it alone. Returns a function that stops listening.
 */
export function sendWhenReady(
  frame: HTMLIFrameElement,
  message: Record<string, unknown>,
): () => void {
  // an opaque origin can only be addressed as '*'; the frame is the only receiver either way
  const send = (origin: string) =>
    frame.contentWindow?.postMessage(
      { ...message, type: 'gladoffice-content' },
      origin === 'null' ? '*' : origin,
    )
  const ready = (event: MessageEvent) => {
    const origin = contentFrameOrigin(frame)
    if (event.source !== frame.contentWindow || event.origin !== origin) return
    if ((event.data as { type?: unknown } | null)?.type !== 'gladoffice-content-ready') return
    readyFrames.add(frame)
    send(origin)
  }
  addEventListener('message', ready)
  return () => removeEventListener('message', ready)
}

/** what each content frame was given to show, for a picture of it (the AI's render) */
const shown = new WeakMap<HTMLIFrameElement, Record<string, unknown>>()

/** The message a content frame shows, or undefined for another frame. */
export function contentOf(frame: HTMLIFrameElement): Record<string, unknown> | undefined {
  return shown.get(frame)
}

/**
 * A Svelte attachment that frames `page` and shows `message` in it: the frame element gets
 * its address, its sandbox and the listener; removing it stops listening. New content for a
 * frame whose page is loaded replaces what it shows: a page takes one message, so the
 * frame loads its page again for it.
 */
export function contentFrame(page: ContentPage, message: Record<string, unknown>) {
  return (frame: HTMLIFrameElement) => {
    shown.set(frame, message)
    frame.setAttribute('sandbox', CONTENT_SANDBOX[page])
    const stop = sendWhenReady(frame, message)
    const url = contentUrl(page)
    if (readyFrames.has(frame) && frame.src === url) {
      // the same page with new content: load it again (setting the same address does not
      // reload it in every browser)
      readyFrames.delete(frame)
      frame.contentWindow?.location.replace(url)
    } else frame.src = url
    return stop
  }
}
