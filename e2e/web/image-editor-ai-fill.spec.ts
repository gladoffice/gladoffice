// SPDX-License-Identifier: Apache-2.0
// The AI mode of Content-aware fill (docs/spec/image-editor.md, Content-aware fill, AI mode):
// with AI ticked, an outline round an object fills it by MI-GAN in its worker, as one undo
// step, with the model and the runtime from our own origin's versioned folder. Chromium only:
// the model run is slow on the other engines' WebAssembly in CI. Needs the build's
// `cutout/<hash>/` folder (a full build, or the dev server).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(240_000)

test.beforeEach(async ({ page }) => {
  test.skip(test.info().project.name !== 'chromium', 'the model run is checked on Chromium only')
  await fallbackFileApis(page)
})

test('AI fill removes the selected object in one undo step, from our own origin', async ({
  page,
}) => {
  const requests: string[] = []
  // the page's and its workers' own requests: in a build the service worker keeps the model
  // (docs/spec/image-editor.md, AI mode: "the offline cache keeps them"; architecture.md, Heavy
  // files on use), and its fetch of a file the page asked for is reported again, as its own
  const own: string[] = []
  page.context().on('request', (request) => {
    requests.push(request.url())
    if (!request.serviceWorker()) own.push(request.url())
  })
  await page.goto('/#/new/image')
  const origin = new URL(page.url()).origin
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  const first = (await canvas.boundingBox())!
  const [ox, oy] = [first.width / 2, first.height / 2]
  const at = async (dx: number, dy: number) => {
    const box = (await canvas.boundingBox())!
    return [box.x + ox + dx, box.y + oy + dy] as [number, number]
  }
  const colour = (dx: number, dy: number) =>
    canvas.evaluate(
      (node, [x, y]) => {
        const c = node as HTMLCanvasElement
        const k = c.width / c.getBoundingClientRect().width
        const d = c
          .getContext('2d')!
          .getImageData(Math.floor(x! * k), Math.floor(y! * k), 1, 1).data
        return [d[0]!, d[1]!, d[2]!]
      },
      [ox + dx, oy + dy],
    )
  const path = async (...points: [number, number][]) => {
    await page.mouse.move(...(await at(...points[0]!)))
    await page.mouse.down()
    for (const point of points.slice(1))
      await page.mouse.move(...(await at(...point)), { steps: 6 })
    await page.mouse.up()
  }
  const done = () =>
    root
      .locator('[data-pe-panel="history"] [data-pe-history-step]')
      .evaluateAll((rows) =>
        rows.filter((r) => !r.classList.contains('pe-undone')).map((r) => r.textContent!.trim()),
      )
  const choose = async (group: string, tool: string) => {
    await root.locator(`[data-pe-group="${group}"]`).click({ button: 'right' })
    await root.locator(`[data-pe-flyout-tool="${tool}"]`).click()
    await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
      'data-pe-tool',
      tool,
    )
  }

  // a black object on the white picture
  await expect.poll(() => colour(0, 0)).toEqual([255, 255, 255])
  await choose('shapes', 'shapeRect')
  await path([-20, -20], [20, 20])
  await expect.poll(() => colour(0, 0)).toEqual([0, 0, 0])
  await expect.poll(done).toEqual(['Open', 'Rectangle'])
  // the rectangle is a shape layer: merged into the picture, so the fill works on its pixels
  await canvas.focus()
  await page.keyboard.press('Control+e')

  // AI is off until ticked; nothing of the model is fetched before
  await choose('healing', 'contentAwareFill')
  const ai = root.locator('[data-pe-options] [data-pe-ai-fill]')
  await root.locator('[data-pe-options] [data-pe-fill]').waitFor()
  // a build without the inpaint pack has no model and no AI option
  test.skip((await ai.count()) === 0, 'built without the inpaint pack')
  await expect(ai).not.toBeChecked()
  expect(requests.filter((url) => url.includes('migan'))).toEqual([])
  await ai.check()

  // an outline round the object fills it on release
  await path([-40, -40], [40, -40], [40, 40], [-40, 40], [-40, -40])
  await expect(root.locator('.pe-notice')).toHaveText(/^Filling…/)
  await expect(root.locator('.pe-notice')).toBeHidden({ timeout: 180_000 })
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down', 'Content-aware fill'])
  const [r, g, b] = await colour(0, 0)
  expect(Math.min(r, g, b)).toBeGreaterThan(200)

  // the model and the runtime came from our own origin's versioned folder, the model asked
  // for once (docs/spec/image-editor.md, Content-aware fill, AI mode: "download then (once")
  const model = own.filter((url) => url.endsWith('/migan_pipeline_fp16.onnx'))
  expect(model).toHaveLength(1)
  expect(model[0]!.startsWith(`${origin}/cutout/`)).toBe(true)
  expect(
    requests.filter(
      (url) => !url.startsWith(origin) && !url.startsWith('data:') && !url.startsWith('blob:'),
    ),
  ).toEqual([])

  // one step: Undo brings the object back
  await page.keyboard.press('Control+z')
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down'])
  await expect.poll(() => colour(0, 0)).toEqual([0, 0, 0])
})
