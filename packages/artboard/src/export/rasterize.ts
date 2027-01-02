// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
import { flushSync, mount, unmount } from 'svelte'
import type { Options } from 'modern-screenshot'
import type { Page } from '../types'
import PageRenderer from '../components/canvas/PageRenderer.svelte'
import { STILL } from '../media/playing.svelte'
import { fontedPage, stillPage } from '../media/artwork'
import { hasChart, loadChartRenderer } from '../chart/render'
import { forEachElement } from '../utils/pages'
import { livingStills } from '../animation/living-still'
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import { pictureFonts, type PictureFont } from '@gladoffice/fonts/picture'
import type { FlyThroughShot } from '../fly-through/shot'

export { pictureFonts }

// modern-screenshot is only needed when the user actually exports —
// loading it lazily keeps it out of the editor's initial bundle
const screenshot = () => import('modern-screenshot')

const hasLightField = (page: Page) => {
  let any = false
  forEachElement(page, (el) => void (any ||= el.type === 'lightfield'))
  return any
}

/**
 * Offscreen page rasterizer. Renders a page with the exact same
 * `PageRenderer` used by the live canvas, waits for fonts and images to
 * settle, then snapshots the DOM with modern-screenshot.
 */

interface RasterizeOptions {
  /** device-pixel multiplier, default 2 */
  scale?: number
  /** default 'png' */
  format?: 'png' | 'jpeg'
  /** JPEG quality, default 0.92 */
  quality?: number
  /** the page's number, for slide number fields */
  number?: number
  /**
   * the page-picture fonts of an export of several pages (`pictureFonts()`), shared so
   * that each font file is fetched once; by default each page makes its own
   */
  fonts?: (node: Element) => Promise<PictureFont>
  /** the fly-through behind the page (`pageShot`): its still is drawn behind the elements */
  flyThrough?: FlyThroughShot
}

/**
 * For a capture's `onCloneNode`. WebKit decodes a photo in an SVG picture only once it is
 * drawn, and leaves it out of that drawing (docs/spec/editors/design-animation.md, Photos
 * decoded as they are drawn).
 */
export const decodeAtOnce = (clone: Node) => {
  for (const img of (clone as Element).querySelectorAll('img')) img.setAttribute('decoding', 'sync')
}

// Never modern-screenshot's backgroundColor: it is set on the page's own node with
// !important, so it would cover the page's background (docs/spec/editors.md, Exports).
// Only the font slices the page draws go into the picture (docs/spec/fonts.md, Exports).
const captureOptions = async (node: HTMLElement, opts: RasterizeOptions): Promise<Options> => ({
  scale: opts.scale ?? 2,
  font: await (opts.fonts ?? pictureFonts())(node),
  onCloneNode: decodeAtOnce,
})

/**
 * A capture as a file. JPEG has no alpha channel: what the page leaves see-through is
 * flattened onto white paper (document content, the same in both themes).
 */
async function encode(canvas: HTMLCanvasElement, opts: RasterizeOptions): Promise<Blob> {
  const jpeg = opts.format === 'jpeg'
  let out = canvas
  if (jpeg) {
    out = document.createElement('canvas')
    out.width = canvas.width
    out.height = canvas.height
    const context = out.getContext('2d')!
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, out.width, out.height)
    context.drawImage(canvas, 0, 0)
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    out.toBlob(resolve, jpeg ? 'image/jpeg' : 'image/png', opts.quality ?? 0.92),
  )
  if (!blob) throw new Error('The page picture could not be encoded.')
  return blob
}

/**
 * Mount the page offscreen and wait until it is fully painted: its node, and `dispose` to
 * take it off again (the video export keeps a page mounted while it plays).
 */
export async function mountRenderedPage(
  page: Page,
  width: number,
  height: number,
  number?: number,
  flyThrough?: FlyThroughShot,
): Promise<{ node: HTMLElement; dispose(): void }> {
  // the fly-through's still made first, so the page draws it as it mounts (fly-through.md, 5)
  const shot =
    flyThrough &&
    (await (await import('../fly-through/still')).withStill(flyThrough, { width, height }))
  // a chart draws once its renderer is there: load it before the page renders
  if (hasChart(page.elements)) await loadChartRenderer()
  // a living picture's still is drawn first, so the page shows it at once (living-photo.md)
  if (FEATURE_LIVING) await livingStills(page)
  // a light field without a fresh poster draws its still moment as it mounts: its drawing first
  if (hasLightField(page)) {
    await import('../lightfield/draw')
    // its targets sampled now, so the picture draws them as it mounts
    const { sampleField } = await import('../lightfield/sample')
    const jobs: Promise<unknown>[] = []
    forEachElement(
      page,
      (el) => void (el.type === 'lightfield' && jobs.push(sampleField(el.field))),
    )
    await Promise.all(jobs)
  }
  // an animated SVG picture shows its un-animated drawing, in every browser alike; an SVG
  // picture's text carries its fonts, which an image cannot see on the page
  const drawn = await fontedPage(stillPage(page))
  const container = document.createElement('div')
  // the editor's stylesheet applies inside its root class only
  container.className = 'gladoffice-artboard'
  container.style.position = 'fixed'
  container.style.left = '-100000px'
  container.style.top = '0'
  document.body.appendChild(container)
  const app = mount(PageRenderer, {
    target: container,
    props: { page: drawn, width, height, number, flyThrough: shot },
    context: new Map([[STILL, true]]),
  })
  const dispose = () => {
    void unmount(app)
    container.remove()
  }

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
    return { node, dispose }
  } catch (err) {
    dispose()
    throw err
  }
}

/** Mount the page offscreen, wait until it is fully painted, capture, clean up. */
export async function withRenderedPage<T>(
  page: Page,
  width: number,
  height: number,
  capture: (node: HTMLElement) => Promise<T>,
  number?: number,
  flyThrough?: FlyThroughShot,
): Promise<T> {
  const { node, dispose } = await mountRenderedPage(page, width, height, number, flyThrough)
  try {
    return await capture(node)
  } finally {
    dispose()
  }
}

/** Rasterize one page to a PNG/JPEG Blob. */
export async function rasterizePage(
  page: Page,
  width: number,
  height: number,
  opts: RasterizeOptions = {},
): Promise<Blob> {
  const { domToCanvas } = await screenshot()
  return withRenderedPage(
    page,
    width,
    height,
    async (node) => encode(await domToCanvas(node, await captureOptions(node, opts)), opts),
    opts.number,
    opts.flyThrough,
  )
}

/** Rasterize one page to a canvas (the AI's `render` tool encodes it itself). */
export async function rasterizePageToCanvas(
  page: Page,
  width: number,
  height: number,
  opts: Omit<RasterizeOptions, 'format' | 'quality'> = {},
): Promise<HTMLCanvasElement> {
  const { domToCanvas } = await screenshot()
  return withRenderedPage(
    page,
    width,
    height,
    async (node) => domToCanvas(node, await captureOptions(node, opts)),
    opts.number,
    opts.flyThrough,
  )
}

/** Rasterize one page to a PNG data URL (the slide sorter's zoom, the pages bar). */
export async function rasterizePageToDataUrl(
  page: Page,
  width: number,
  height: number,
  opts: Omit<RasterizeOptions, 'format' | 'quality'> = {},
): Promise<string> {
  const { domToPng } = await screenshot()
  return withRenderedPage(
    page,
    width,
    height,
    async (node) => domToPng(node, await captureOptions(node, opts)),
    opts.number,
    opts.flyThrough,
  )
}
