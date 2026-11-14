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
vi.mock('@gladoffice/fonts/picture', () => ({ pictureFonts: () => async () => undefined }))

const { renderSheet } = await import('../src/renderer/ai/render')
const { sheetPrintPayload } = await import('../src/renderer/page-layout-actions')

afterEach(() => vi.clearAllMocks())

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
