import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { Options } from 'modern-screenshot'
import type { Page } from '../types'
import { PageRenderer } from '../components/canvas/renderers'

// modern-screenshot is only needed when the user actually exports —
// loading it lazily keeps it out of the editor's initial bundle
const screenshot = () => import('modern-screenshot')

/**
 * Offscreen page rasterizer. Renders a page with the exact same
 * `PageRenderer` used by the live canvas, waits for fonts and images to
 * settle, then snapshots the DOM with modern-screenshot.
 */

export interface RasterizeOptions {
  /** device-pixel multiplier, default 2 */
  scale?: number
  /** default 'png' */
  format?: 'png' | 'jpeg'
  /** flatten onto this color (jpeg always gets a solid background) */
  background?: string
}

function captureOptions(opts: RasterizeOptions): Options {
  const jpeg = opts.format === 'jpeg'
  return {
    scale: opts.scale ?? 2,
    type: jpeg ? 'image/jpeg' : 'image/png',
    quality: 0.92,
    // jpeg has no alpha channel — always flatten onto a solid background
    backgroundColor: jpeg ? (opts.background ?? '#ffffff') : opts.background,
  }
}

/** Mount the page offscreen, wait until it is fully painted, capture, clean up. */
async function withRenderedPage<T>(
  page: Page,
  width: number,
  height: number,
  capture: (node: HTMLElement) => Promise<T>,
): Promise<T> {
  const container = document.createElement('div')
  container.style.position = 'fixed'
  container.style.left = '-100000px'
  container.style.top = '0'
  document.body.appendChild(container)
  const root = createRoot(container)

  try {
    // commit synchronously so the DOM exists before we start waiting on it
    flushSync(() => {
      root.render(createElement(PageRenderer, { page, width, height }))
    })

    // let passive effects run (font loading kicks off in useEffect)
    await new Promise((r) => setTimeout(r, 0))
    await document.fonts.ready

    // wait for every image to finish loading (or fail — export anyway)
    const imgs = Array.from(container.querySelectorAll('img'))
    await Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.addEventListener('load', () => resolve(), { once: true })
              img.addEventListener('error', () => resolve(), { once: true })
            }),
      ),
    )

    // small settle for layout/decoding
    await new Promise((r) => setTimeout(r, 50))

    const node = container.firstElementChild as HTMLElement
    if (!node) throw new Error('Page failed to render')
    return await capture(node)
  } finally {
    root.unmount()
    container.remove()
  }
}

/** Rasterize one page to a PNG/JPEG Blob. */
export async function rasterizePage(
  page: Page,
  width: number,
  height: number,
  opts: RasterizeOptions = {},
): Promise<Blob> {
  const { domToBlob } = await screenshot()
  return withRenderedPage(page, width, height, (node) => domToBlob(node, captureOptions(opts)))
}

/** Rasterize one page to a data URL (used by PDF export). */
export async function rasterizePageToDataUrl(
  page: Page,
  width: number,
  height: number,
  opts: RasterizeOptions = {},
): Promise<string> {
  const { domToDataUrl } = await screenshot()
  return withRenderedPage(page, width, height, (node) => domToDataUrl(node, captureOptions(opts)))
}
