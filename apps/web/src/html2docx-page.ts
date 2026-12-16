// SPDX-License-Identifier: Apache-2.0
// The content origin's `html2docx` page, which turns HTML into Word with html2docx
// (docs/spec/editors/code-text.md, HTML to Word; docs/spec/architecture.md, Outside content).
// The build bundles this module into that page (config/html2docx-extractor.ts), with the
// extractor assembled as code (the page allows scripts by hash only, so no eval) and
// html2canvas as a script before it. html2docx drives a browser page: here the page is this
// one. The sanitised HTML replaces its document, its functions run directly and html2canvas
// takes the screenshots. The answer goes to the parent alone.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type Html2canvas from 'html2canvas'
import {
  BROWSER_HELPER_SCRIPTS,
  EXTRACTOR_CALL,
  convertHtmlToDocx,
  type BrowserDriver,
  type ClipRect,
  type Viewport,
} from '@gladoffice/html2docx'
import { inertHtml } from '@gladoffice/code/inert-html'

/** what the build hands the page beside this module */
export interface PageTools {
  html2canvas: typeof Html2canvas
  extractIR(): unknown
  installHelpers(): void
}

/** the answer's message type, and the resize request's (apps/code/src/html-word.ts) */
const DONE = 'gladoffice-html2docx'
const VIEWPORT = 'gladoffice-html2docx-viewport'

/**
 * Nothing in the page may run or fetch: it is made inert as for the Code & Text preview
 * (scripts, frames, forms, meta refreshes, base URLs and `link` elements go; pictures and
 * CSS that are not inline data are dropped; links stay, as Word hyperlinks), and the
 * page's policy blocks the rest. Styles stay, since the layout is what the conversion keeps.
 */
export function sanitizePage(html: string): Document {
  return new DOMParser().parseFromString(
    trustedHtml(inertHtml(html, { wholeDocument: true }).html),
    'text/html',
  )
}

function show(page: Document): void {
  for (const attribute of [...page.documentElement.attributes])
    document.documentElement.setAttribute(attribute.name, attribute.value)
  for (const style of page.head.querySelectorAll('style'))
    document.head.append(document.importNode(style, true))
  document.body.replaceWith(document.importNode(page.body, true))
}

// Chromium runs no animation frame in a frame of another origin that is out of view, as this
// hidden one is: a timer stands in
const nextFrame = () =>
  new Promise((resolve) => {
    requestAnimationFrame(resolve)
    setTimeout(resolve, 50)
  })

/**
 * The parent sizes the frame: on another origin, the page cannot reach its frame element.
 * Settles once the window has the size, or after a second (the parent clamps what it is
 * asked for).
 */
function resize(width: number, height: number): Promise<void> {
  if (innerWidth === width && innerHeight === height) return Promise.resolve()
  return new Promise((resolve) => {
    const finish = () => {
      removeEventListener('resize', check)
      clearTimeout(timer)
      resolve()
    }
    const check = () => {
      if (innerWidth === width && innerHeight === height) finish()
    }
    const timer = setTimeout(finish, 1000)
    addEventListener('resize', check)
    parent.postMessage({ type: VIEWPORT, width, height }, '*')
  })
}

/** html2docx's browser contract, met by the page it runs in. */
function pageDriver(tools: PageTools): BrowserDriver {
  let scale = 2
  const capture = async (clip: ClipRect, transparent?: boolean) => {
    const canvas = await tools.html2canvas(document.documentElement, {
      x: clip.x,
      y: clip.y,
      width: clip.width,
      height: clip.height,
      scale,
      backgroundColor: transparent ? null : undefined,
      logging: false,
      useCORS: false,
      allowTaint: false,
    })
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Cannot draw the screenshot')
    return new Uint8Array(await blob.arrayBuffer())
  }
  return {
    async setViewport(viewport: Viewport) {
      scale = viewport.deviceScaleFactor
      await resize(viewport.width, viewport.height)
      await nextFrame()
      await nextFrame()
    },
    // the HTML is already this page; a resize reflows it
    async goto() {},
    async evaluate<T>(fn: string | ((arg?: unknown) => T | Promise<T>), arg?: unknown) {
      if (fn === EXTRACTOR_CALL) return tools.extractIR() as T
      if (typeof fn === 'string') throw new Error('Unexpected page script')
      return fn(arg)
    },
    async addScript(source: string) {
      // the helpers are installed once, before the conversion
      if (!BROWSER_HELPER_SCRIPTS.includes(source)) throw new Error('Unexpected page script')
    },
    // debug tracing only
    async addInitScript() {},
    screenshot: ({ clip, omitBackground }) =>
      capture(
        clip ?? {
          x: 0,
          y: 0,
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
        },
        omitBackground,
      ),
    async screenshotElement(selector, { omitBackground }) {
      const element = document.querySelector(selector)
      if (!element) return null
      const box = element.getBoundingClientRect()
      const clip = {
        x: Math.max(0, Math.round(box.left + window.scrollX)),
        y: Math.max(0, Math.round(box.top + window.scrollY)),
        width: Math.round(box.width),
        height: Math.round(box.height),
      }
      if (clip.width <= 0 || clip.height <= 0) return null
      return capture(clip, omitBackground)
    },
    elementExists: async (selector) => document.querySelector(selector) !== null,
    async close() {},
  }
}

/**
 * The page's answer to the app's `{ type: 'gladoffice-content', html }` (taken only from the
 * app that framed it: code/page-policy.mjs `contentReceiver`): the .docx, or what went wrong
 */
export async function answerParent(data: unknown, tools: PageTools): Promise<void> {
  type Reply = { type: typeof DONE } & (
    { ok: true; docx: Uint8Array } | { ok: false; error: string }
  )
  let reply: Reply
  try {
    const html = (data as { html?: unknown } | null)?.html
    if (typeof html !== 'string') throw new Error('Not a page to convert.')
    show(sanitizePage(html))
    tools.installHelpers()
    const { docx } = await convertHtmlToDocx({ url: location.href }, pageDriver(tools))
    reply = { type: DONE, ok: true, docx }
  } catch (error) {
    reply = { type: DONE, ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  parent.postMessage(reply, '*', reply.ok ? [reply.docx.buffer] : [])
}
