// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import { flushSync, mount, unmount } from 'svelte'
import type { Options } from 'modern-screenshot'
import type { Page } from '../types'
import PageRenderer from '../components/canvas/PageRenderer.svelte'
import { hasChart, loadChartRenderer } from '../chart/render'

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
  /** the page's number, for slide number fields */
  number?: number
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
export async function withRenderedPage<T>(
  page: Page,
  width: number,
  height: number,
  capture: (node: HTMLElement) => Promise<T>,
  number?: number,
): Promise<T> {
  // a chart draws once its renderer is there: load it before the page renders
  if (hasChart(page.elements)) await loadChartRenderer()
  const container = document.createElement('div')
  // the editor's stylesheet applies inside its root class only
  container.className = 'gladoffice-artboard'
  container.style.position = 'fixed'
  container.style.left = '-100000px'
  container.style.top = '0'
  document.body.appendChild(container)
  const app = mount(PageRenderer, { target: container, props: { page, width, height, number } })

  try {
    // render (and start font loading) synchronously so the DOM exists before we wait on it
    flushSync()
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
    void unmount(app)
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
  return withRenderedPage(
    page,
    width,
    height,
    (node) => domToBlob(node, captureOptions(opts)),
    opts.number,
  )
}

/** Rasterize one page to a data URL (used by PDF export). */
export async function rasterizePageToDataUrl(
  page: Page,
  width: number,
  height: number,
  opts: RasterizeOptions = {},
): Promise<string> {
  const { domToDataUrl } = await screenshot()
  return withRenderedPage(
    page,
    width,
    height,
    (node) => domToDataUrl(node, captureOptions(opts)),
    opts.number,
  )
}
