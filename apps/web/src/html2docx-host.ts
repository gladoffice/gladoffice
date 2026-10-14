// SPDX-License-Identifier: Apache-2.0
// The page that turns HTML into Word with html2docx (html2docx.html, docs/spec/editors.md,
// Code & Text › Export as Word). html2docx drives a browser page: it runs its own
// functions in the page and screenshots what Word cannot express. Here the page is this
// one: the converter runs inside it, the sanitised HTML replaces its document, its
// functions run directly, the extractor is bundled code (no eval under the app's CSP)
// and html2canvas takes the screenshots. Code & Text opens it in a hidden same-origin
// frame and talks to it over a MessagePort.
import DOMPurify from 'dompurify'
import html2canvas from 'html2canvas'
import {
  BROWSER_HELPER_SCRIPTS,
  EXTRACTOR_CALL,
  convertHtmlToDocx,
  type BrowserDriver,
  type ClipRect,
  type Viewport,
} from '@gladoffice/html2docx'
import { extractIR, installHelpers } from 'virtual:html2docx-extractor'

export interface Html2DocxRequest {
  html: string
}
export type Html2DocxReply = { ok: true; docx: Uint8Array } | { ok: false; error: string }

const remoteUrl = /url\(\s*(['"]?)(?!data:|#)[^)]*\1\s*\)/gi

/**
 * Nothing in the page may run or fetch: scripts, frames, forms, meta refreshes and base
 * URLs go, and pictures or CSS URLs that are not inline data are dropped (the CSP blocks
 * them too). Styles stay, since the layout is what the conversion keeps.
 */
export function sanitizePage(html: string): Document {
  const purify = DOMPurify(window)
  purify.addHook('uponSanitizeAttribute', (_node, data) => {
    if (data.attrName === 'style') data.attrValue = data.attrValue.replace(remoteUrl, 'none')
    if (
      (data.attrName === 'src' || data.attrName === 'srcset') &&
      !/^data:image\//i.test(data.attrValue)
    )
      data.keepAttr = false
  })
  purify.addHook('uponSanitizeElement', (node) => {
    if (node.nodeName.toLowerCase() === 'style' && node.textContent)
      node.textContent = node.textContent.replace(/@import[^;]*;?/gi, '').replace(remoteUrl, 'none')
  })
  const clean = purify.sanitize(html, {
    WHOLE_DOCUMENT: true,
    ADD_TAGS: ['style'],
    FORBID_TAGS: ['meta', 'base', 'link', 'iframe', 'frame', 'object', 'embed', 'form', 'script'],
  })
  return new DOMParser().parseFromString(clean, 'text/html')
}

function show(page: Document): void {
  for (const attribute of [...page.documentElement.attributes])
    document.documentElement.setAttribute(attribute.name, attribute.value)
  for (const style of page.head.querySelectorAll('style'))
    document.head.append(document.importNode(style, true))
  document.body.replaceWith(document.importNode(page.body, true))
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)))

async function capture(clip: ClipRect, scale: number, transparent?: boolean) {
  const canvas = await html2canvas(document.documentElement, {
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

/** html2docx's browser contract, met by the page it runs in. */
export function pageDriver(): BrowserDriver {
  let scale = 2
  return {
    async setViewport(viewport: Viewport) {
      scale = viewport.deviceScaleFactor
      const frame = window.frameElement as HTMLElement | null
      if (frame) {
        frame.style.width = `${viewport.width}px`
        frame.style.height = `${viewport.height}px`
      }
      await nextFrame()
      await nextFrame()
    },
    // the HTML is already this page; a resize reflows it
    async goto() {},
    async evaluate<T>(fn: string | ((arg?: any) => T | Promise<T>), arg?: unknown) {
      if (fn === EXTRACTOR_CALL) return extractIR() as T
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
        scale,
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
      return capture(clip, scale, omitBackground)
    },
    elementExists: async (selector) => document.querySelector(selector) !== null,
    async close() {},
  }
}

window.addEventListener('message', (event: MessageEvent) => {
  const port = event.ports[0]
  if (event.origin !== location.origin || !port) return
  const { html } = event.data as Html2DocxRequest
  void (async (): Promise<Html2DocxReply> => {
    try {
      show(sanitizePage(html))
      installHelpers()
      const { docx } = await convertHtmlToDocx({ url: location.href }, pageDriver())
      return { ok: true, docx }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })().then((reply) => port.postMessage(reply, reply.ok ? [reply.docx.buffer] : []))
})
