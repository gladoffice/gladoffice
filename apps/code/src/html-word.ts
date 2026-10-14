// SPDX-License-Identifier: Apache-2.0
// Export as Word for HTML files: html2docx converts the page's layout in a hidden frame
// of the app's own html2docx.html (apps/web/src/html2docx-host.ts). The frame is same
// origin so the converter can lay the page out and draw it; the HTML is sanitised there
// and the app's CSP lets no script of it run and nothing load.

const TIMEOUT_MS = 120_000

export function htmlToDocx(html: string): Promise<Uint8Array> {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-same-origin allow-scripts')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  // A4 at 96 dpi; the converter resizes the frame as it needs
  frame.style.cssText =
    'position:fixed;left:-100000px;top:0;width:794px;height:1123px;border:0;pointer-events:none'
  return new Promise<Uint8Array>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The conversion took too long')), TIMEOUT_MS)
    frame.addEventListener(
      'load',
      () => {
        const channel = new MessageChannel()
        channel.port1.onmessage = ({ data }) => {
          clearTimeout(timer)
          if (data?.ok) resolve(data.docx as Uint8Array)
          else reject(new Error(String(data?.error ?? 'The conversion failed')))
        }
        frame.contentWindow?.postMessage({ html }, location.origin, [channel.port2])
      },
      { once: true },
    )
    frame.src = new URL('html2docx.html', document.baseURI).href
    document.body.append(frame)
  }).finally(() => frame.remove())
}
