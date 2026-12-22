// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A Sheets tab in the background (its frame hidden, so Univer's canvas is 0×0) still
// renders for the AI: the active sheet laid out as printed (docs/spec/sheets-agent.md, Render).
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/page-layout-actions', () => ({
  sheetPrintPayload: vi.fn(async () => ({ html: '' })),
}))
vi.mock('../src/web/print-pages', () => ({
  preparePictureFrame: vi.fn(async () => {
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const page = frame.contentDocument!.createElement('div')
    page.className = 'sheet-page'
    frame.contentDocument!.body.append(page)
    return frame
  }),
}))
vi.mock('modern-screenshot', () => ({ domToForeignObjectSvg: vi.fn(async () => '<svg/>') }))
vi.mock('@gladoffice/pdf-text', () => ({ pagePicture: vi.fn(async () => new Uint8Array([1, 2])) }))
vi.mock('@gladoffice/pdf-text/page-svg', () => ({
  ownOriginDataUrl: async () => '',
  pagePictures: vi.fn(() => ({ svg: async () => '<svg id="page"/>' })),
}))
const fontWalks = vi.hoisted(() => [] as Element[])
vi.mock('@gladoffice/fonts/picture', () => ({
  pictureFonts: () => async (node: Element) => {
    fontWalks.push(node)
    return { cssText: '@font-face{}' }
  },
}))

const { renderSheet } = await import('../src/renderer/ai/render')
const { sheetPrintPayload } = await import('../src/renderer/page-layout-actions')
const { domToForeignObjectSvg } = await import('modern-screenshot')
const { pagePictures } = await import('@gladoffice/pdf-text/page-svg')
const { pagePicture } = await import('@gladoffice/pdf-text')

afterEach(() => {
  vi.clearAllMocks()
  fontWalks.length = 0
})

function context(canvas: HTMLCanvasElement) {
  const worksheet = { getSheetName: () => 'Sheet1', getVisibleRange: () => null }
  return {
    workbook: { getActiveSheet: () => worksheet, getId: () => 'wb' },
    state: { flags: { preloadComplete: true } },
    runtime: {
      univer: {
        __getInjector: () => ({
          get: () => ({ getRenderById: () => ({ engine: { getCanvasElement: () => canvas } }) }),
        }),
      },
    },
  } as never
}

it('a background tab renders its active sheet as printed instead of refusing', async () => {
  const hidden = document.createElement('canvas')
  hidden.width = 0
  hidden.height = 0
  const result = await renderSheet(context(hidden), {})
  expect(sheetPrintPayload).toHaveBeenCalledOnce()
  expect(result.images).toHaveLength(1)
  expect(result.output).toMatch(/^This tab is in the background/)
  expect(result.output).toContain('Rendered 1 printed page(s) of sheet "Sheet1".')
})

it('a hidden window, which paints no frames, renders the sheet as printed at once', async () => {
  // the tab is in front, so its grid has a box, but Univer has not sized the canvas (1×1)
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: 1, height: 1 })
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  vi.stubGlobal('requestAnimationFrame', () => 0)
  try {
    const result = await renderSheet(context(canvas), {})
    expect(result.output).toContain('Rendered 1 printed page(s) of sheet "Sheet1".')
  } finally {
    vi.unstubAllGlobals()
    hidden.mockRestore()
  }
})

it("printed render pictures come from the print frame's markup, as Export PDF's do", async () => {
  const canvas = document.createElement('canvas')
  const result = await renderSheet(context(canvas), { print: true })
  expect(result.images).toHaveLength(1)
  expect(pagePictures).toHaveBeenCalledOnce()
  expect(vi.mocked(pagePictures).mock.calls[0]![1]).toBe('@font-face{}')
  expect(vi.mocked(pagePicture).mock.calls[0]![1]).toBe('<svg id="page"/>')
  expect(domToForeignObjectSvg).not.toHaveBeenCalled()
  // fonts are collected from the returned pages only, never the whole layout
  expect(fontWalks.map((node) => node.className)).toEqual(['sheet-page'])
})
