// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The visible grid is rendered at the size Univer gives its canvas on screen, never at the
// 1×1 a canvas has before Univer sizes it (docs/spec/sheets-agent.md, Render).
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/platform/agent-render', async (original) => ({
  ...(await original<object>()),
  fitCanvas: (canvas: HTMLCanvasElement) => canvas,
  canvasImage: async (canvas: HTMLCanvasElement) => ({
    type: 'image',
    source: { type: 'base64', media_type: 'image/png', data: `${canvas.width}x${canvas.height}` },
  }),
}))

const { renderSheet } = await import('../src/renderer/ai/render')

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** a canvas shown at 800×600 that Univer has not sized */
function unsizedGrid() {
  const grid = document.createElement('canvas')
  grid.width = 1
  grid.height = 1
  vi.spyOn(grid, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: () => {},
    drawImage: () => {},
  } as never)
  return grid
}

function render(grid: HTMLCanvasElement) {
  const worksheet = { getSheetName: () => 'Sheet1', getVisibleRange: () => null }
  const ctx = {
    workbook: { getActiveSheet: () => worksheet, getId: () => 'wb' },
    state: { flags: { preloadComplete: true } },
    runtime: {
      univer: {
        __getInjector: () => ({
          get: () => ({ getRenderById: () => ({ engine: { getCanvasElement: () => grid } }) }),
        }),
      },
    },
  } as never
  return renderSheet(ctx, {})
}

it('a grid Univer has not sized yet is rendered once Univer sizes it', async () => {
  const grid = unsizedGrid()
  // Univer's resize, two frames after the render was asked for
  let frames = 0
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
    if (++frames === 2) Object.assign(grid, { width: 800, height: 600 })
    return setTimeout(run, 0)
  })
  const result = await render(grid)
  expect(result.output).toBe('Rendered the visible grid of sheet "Sheet1" at 800×600.')
})

it('a render where the browser draws no frames does not wait for one', async () => {
  const grid = unsizedGrid()
  vi.stubGlobal('requestAnimationFrame', () => 0)
  setTimeout(() => Object.assign(grid, { width: 800, height: 600 }), 50)
  const result = await render(grid)
  expect(result.output).toBe('Rendered the visible grid of sheet "Sheet1" at 800×600.')
})
