// SPDX-License-Identifier: Apache-2.0
// Export as Word for HTML files: html2docx converts the page's layout in a hidden frame of
// the content origin's `html2docx` page (apps/web/src/html2docx-page.ts; docs/spec/
// architecture.md, Outside content): sandboxed without same-origin, so the page, sanitised
// there, can reach nothing of the app. Only that frame's messages are taken.
import { CONTENT_SANDBOX, contentUrl, sendWhenReady } from '@gladoffice/ui/content-frame'

const TIMEOUT_MS = 120_000
/** the frame sizes the page may ask for, px; html2docx asks for 794 to a few thousand */
const MAX_SIDE = 8192

const side = (value: unknown, fallback: string) =>
  typeof value === 'number' && Number.isFinite(value)
    ? `${Math.min(MAX_SIDE, Math.max(1, Math.round(value)))}px`
    : fallback

export function htmlToDocx(html: string): Promise<Uint8Array> {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', CONTENT_SANDBOX.html2docx)
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  // A4 at 96 dpi; the page asks for another size as the converter needs
  frame.style.cssText =
    'position:fixed;left:-100000px;top:0;width:794px;height:1123px;border:0;pointer-events:none'
  let stop = () => {}
  return new Promise<Uint8Array>((resolve, reject) => {
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== 'null') return
      const data = event.data as Record<string, unknown> | null
      if (data?.type === 'gladoffice-html2docx-viewport') {
        frame.style.width = side(data.width, frame.style.width)
        frame.style.height = side(data.height, frame.style.height)
      } else if (data?.type === 'gladoffice-html2docx') {
        if (data.ok === true && data.docx instanceof Uint8Array) resolve(data.docx)
        else
          reject(new Error(typeof data.error === 'string' ? data.error : 'The conversion failed'))
      }
    }
    const timer = setTimeout(() => reject(new Error('The conversion took too long')), TIMEOUT_MS)
    const unready = sendWhenReady(frame, { html })
    addEventListener('message', listen)
    stop = () => {
      clearTimeout(timer)
      unready()
      removeEventListener('message', listen)
      frame.remove()
    }
    frame.src = contentUrl('html2docx')
    document.body.append(frame)
  }).finally(() => stop())
}
