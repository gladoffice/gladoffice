// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Exports draw a page offscreen with the canvas's own renderer (docs/spec/editors.md, Charts).
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, mount, unmount } from 'svelte'
import { importPptx } from '@gladoffice/pptx-artboard'
import PageRenderer from '../components/canvas/PageRenderer.svelte'
import PrintSheets from '../components/print/PrintSheets.svelte'
import { mediaUi } from '../media/playing.svelte'
import { editor } from '../store/editorStore.svelte'
import { PRINT_DEFAULTS } from './print'
import { createChart } from '../chart/data'
import { createImage, createPage } from '../utils/factory'
import { svgDataUrl } from '../media/artwork'
import { serveOwnOrigin } from '../../../fonts/tests/helpers'
import { exportPptx } from '@gladoffice/pptx-artboard'
import { strFromU8, unzipSync } from 'fflate'
import { parseGladOfficeFile } from './gladoffice-file'
import { withStills } from './pptx-file'
import { rasterizePageToCanvas, withRenderedPage } from './rasterize'

const drawn = vi.hoisted(() => vi.fn())
vi.mock('modern-screenshot', () => ({ domToCanvas: drawn }))

// the chart layout arrives late, as a lazily loaded chunk does
vi.mock('@gladoffice/pptx-artboard/chart', async (original) => {
  await new Promise((resolve) => setTimeout(resolve, 200))
  return {
    ...(await original<typeof import('@gladoffice/pptx-artboard/chart')>()),
    chartToSvg: () => '<svg data-drawn-chart></svg>',
  }
})

beforeAll(() => {
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  mediaUi.playing = null
  document.body.replaceChildren()
})

it('an unknown element is drawn by the PDF, PNG and PPTX exports', async () => {
  const doc = parseGladOfficeFile(
    JSON.stringify({
      schema: 6,
      name: 'Future',
      width: 800,
      height: 600,
      pages: [
        {
          id: 'p',
          elements: [{ id: 'u', type: 'hologram', x: 20, y: 40, width: 300, height: 80 }],
        },
      ],
    }),
  )
  const label = 'Needs a newer GladOffice'
  await withRenderedPage(doc.pages[0]!, 800, 600, async (node) => {
    expect(node.textContent).toContain(label)
    expect(node.querySelector('[data-el-type="shape"]')).not.toBeNull()
  })
  const pptx = await exportPptx(await withStills(doc))
  expect(strFromU8(unzipSync(pptx.bytes)['ppt/slides/slide1.xml']!)).toContain(label)
})

it('a page exported before its chart renderer loaded still has its chart', async () => {
  const page = createPage()
  page.elements = [createChart({ type: 'column' })]
  const drawn = await withRenderedPage(page, 1920, 1080, async (node) =>
    Boolean(node.querySelector('[data-chart] [data-drawn-chart]')),
  )
  expect(drawn).toBe(true)
})

it('media posters export and print without play buttons while the editor can play', async () => {
  const { doc } = await importPptx(
    new Uint8Array(
      readFileSync(resolve(__dirname, '../../../../fixtures/slides/11-media-video-audio.pptx')),
    ),
  )
  // jsdom does not decode pictures; capture the real renderer's DOM after image loading.
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
  const mediaPages = doc.pages.filter((page) => page.elements.some((el) => el.type === 'media'))
  expect(mediaPages).toHaveLength(3)
  editor.loadDoc(doc)
  const canvas = document.body.appendChild(document.createElement('div'))
  const app = mount(PageRenderer, {
    target: canvas,
    props: { page: mediaPages[0]!, width: doc.width, height: doc.height },
  })
  const printHost = document.body.appendChild(document.createElement('div'))
  const print = mount(PrintSheets, {
    target: printHost,
    props: { doc, options: PRINT_DEFAULTS, sheets: doc.pages.map((_, i) => [i]) },
  })
  try {
    flushSync()
    canvas.querySelector<HTMLButtonElement>('[data-media-play]')!.click()
    flushSync()
    expect(canvas.querySelector('video[autoplay]')).not.toBeNull()

    for (const page of mediaPages) {
      const posters = page.elements.flatMap((el) => (el.type === 'media' ? [el.poster] : []))
      expect(posters.every(Boolean)).toBe(true)
      // PDF and PNG/JPEG capture this same offscreen page.
      await withRenderedPage(page, doc.width, doc.height, async (node) => {
        expect(
          Array.from(node.querySelectorAll('.artboard-media img'), (img) =>
            img.getAttribute('src'),
          ),
        ).toEqual(posters)
        expect(node.querySelector('[data-media-play], video, audio')).toBeNull()
      })
    }
    expect(printHost.querySelectorAll('.artboard-media img')).toHaveLength(3)
    expect(printHost.querySelector('[data-media-play], video, audio')).toBeNull()
    expect(canvas.querySelector('video[autoplay]')).not.toBeNull()
  } finally {
    await unmount(print)
    await unmount(app)
  }
})

it("a page picture hands the rasteriser svg pictures carrying their text's fonts", async () => {
  serveOwnOrigin()
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
  const artwork = svgDataUrl(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 20"><text font-family="Inter" font-weight="700">Glad</text></svg>',
  )
  const page = createPage()
  page.elements = [createImage({ src: artwork })]
  const src = await withRenderedPage(page, 800, 600, async (node) =>
    node.querySelector('img')!.getAttribute('src')!,
  )
  const markup = new TextDecoder().decode(
    Uint8Array.from(atob(src.split(',')[1]!), (c) => c.charCodeAt(0)),
  )
  expect(markup).toMatch(/<defs><style>@font-face\{font-family:"Inter";[^}]*data:font\/woff2/)
  // the document keeps the file as it is
  expect((page.elements[0] as { src: string }).src).toBe(artwork)
}, 30_000)

it('a photo in a page picture is decoded as the picture is drawn', async () => {
  await rasterizePageToCanvas(createPage(), 800, 600)
  const clone = document.createElement('div')
  clone.innerHTML = '<div><img src="data:,a"></div><img src="data:,b">'
  drawn.mock.calls[0]![1].onCloneNode(clone)
  for (const img of clone.querySelectorAll('img')) expect(img.getAttribute('decoding')).toBe('sync')
})
