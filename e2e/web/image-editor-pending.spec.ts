// SPDX-License-Identifier: Apache-2.0
// Pending operations in the Image editor (docs/spec/image-editor.md, Pending operations):
// Ctrl/⌘+Z steps back inside a free transform or a crop and then cancels it, but never undoes
// the step before it; Ctrl/⌘+Shift+Z redoes; Escape cancels; Enter, a click outside the
// transform frame or another tool commits without a question. A Move drag and a run of nudges
// are applied at once, one undo step each. Each test starts from a new image: no template
// pictures (a sparse build runs it).
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const WHITE = [255, 255, 255]
const BLACK = [0, 0, 0]

/**
 * A new image with one earlier step: a black 80 × 80 px (on screen) rectangle whose middle is
 * 160 px left of and 70 px above the canvas's middle. Points are given from that middle as
 * it was at the start (the view does not move while the picture keeps its size).
 */
async function setup(page: Page) {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  const first = (await canvas.boundingBox())!
  const [ox, oy] = [first.width / 2, first.height / 2]
  /** a point on the page, (dx, dy) from the canvas's middle */
  const at = async (dx: number, dy: number) => {
    const box = (await canvas.boundingBox())!
    return [box.x + ox + dx, box.y + oy + dy] as [number, number]
  }
  /** the colour on the canvas at (dx, dy) from its middle */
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
  const drag = async (from: [number, number], to: [number, number]) => {
    await page.mouse.move(...(await at(...from)))
    await page.mouse.down()
    await page.mouse.move(...(await at(...to)), { steps: 8 })
    await page.mouse.up()
  }
  /** the History panel's names up to the current state */
  const done = () =>
    root
      .locator('[data-pe-panel="history"] [data-pe-history-step]')
      .evaluateAll((rows) =>
        rows.filter((r) => !r.classList.contains('pe-undone')).map((r) => r.textContent!.trim()),
      )
  /** keys go to the editor, not to a focused field */
  const keys = async (...presses: string[]) => {
    await canvas.focus()
    for (const key of presses) await page.keyboard.press(key)
  }
  const choose = async (group: string, tool: string) => {
    await root.locator(`[data-pe-group="${group}"]`).click({ button: 'right' })
    await root.locator(`[data-pe-flyout-tool="${tool}"]`).click()
    await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
      'data-pe-tool',
      tool,
    )
  }

  await expect.poll(() => colour(0, 0)).toEqual(WHITE)
  await choose('shapes', 'shapeRect')
  await drag([-200, -110], [-120, -30])
  await expect.poll(() => colour(-160, -70)).toEqual(BLACK)
  await expect.poll(done).toEqual(['Open', 'Rectangle'])
  return { root, canvas, at, colour, drag, done, keys, choose }
}

/** the Move tool with its options (Flip horizontally, Flip vertically, the pending Apply) */
async function moveTool(root: Locator) {
  await root.locator('[data-pe-group="move"]').click()
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    'move',
  )
  return {
    flipH: root.locator('[data-pe-flip-h]'),
    flipV: root.locator('.pe-options [aria-label="Flip vertically"]'),
    apply: root.locator('[data-pe-transform-apply]'),
  }
}

test('free transform: Ctrl+Z steps back, Ctrl+Shift+Z redoes, Escape cancels, a click outside commits', async ({
  page,
}) => {
  const { root, canvas, colour, done, keys } = await setup(page)
  const { flipH, flipV, apply } = await moveTool(root)
  // the rectangle is a shape layer, whose flips turn about its own centre (Layer bounds):
  // merged into the white picture, the transform's box is the whole picture
  await keys('Control+e')
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down'])

  // two adjustments: the rectangle goes to the right, then down
  await flipH.click()
  await expect(apply).toBeVisible()
  await expect.poll(() => colour(160, -70)).toEqual(BLACK)
  await flipV.click()
  await expect.poll(() => colour(160, 70)).toEqual(BLACK)

  // Ctrl+Z steps back the flip down, Ctrl+Shift+Z puts it back
  await keys('Control+z')
  await expect.poll(() => colour(160, -70)).toEqual(BLACK)
  await expect.poll(() => colour(160, 70)).toEqual(WHITE)
  await expect(apply).toBeVisible()
  await keys('Control+Shift+Z')
  await expect.poll(() => colour(160, 70)).toEqual(BLACK)

  // both stepped back: still pending; one more cancels it, and the rectangle stays
  await keys('Control+z', 'Control+z')
  await expect.poll(() => colour(-160, -70)).toEqual(BLACK)
  await expect(apply).toBeVisible()
  await keys('Control+z')
  await expect(apply).toBeHidden()
  await expect.poll(() => colour(-160, -70)).toEqual(BLACK)
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down'])

  // Escape cancels the whole transform
  await flipH.click()
  await flipV.click()
  await expect.poll(() => colour(160, 70)).toEqual(BLACK)
  await keys('Escape')
  await expect(apply).toBeHidden()
  await expect.poll(() => colour(-160, -70)).toEqual(BLACK)
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down'])

  // a click outside the frame (the margin round the picture) applies it as one step
  await flipH.click()
  await expect.poll(() => colour(160, -70)).toEqual(BLACK)
  const box = (await canvas.boundingBox())!
  await page.mouse.click(box.x + 4, box.y + 4)
  await expect(apply).toBeHidden()
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down', 'Free transform'])
  await expect.poll(() => colour(160, -70)).toEqual(BLACK)
  // Ctrl+Z now undoes the transform as a whole
  await keys('Control+z')
  await expect.poll(() => colour(-160, -70)).toEqual(BLACK)
  await expect.poll(() => colour(160, -70)).toEqual(WHITE)
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down'])
})

test('free transform: Enter commits, a tool switch commits without a question, and Ctrl+Z never undoes the step before', async ({
  page,
}) => {
  const { root, colour, done, keys } = await setup(page)
  const { flipH, flipV, apply } = await moveTool(root)
  // the rectangle is a shape layer, whose flips turn about its own centre (Layer bounds):
  // merged into the white picture, the transform's box is the whole picture
  await keys('Control+e')
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down'])

  await flipH.click()
  await flipV.click()
  await expect.poll(() => colour(160, 70)).toEqual(BLACK)
  await keys('Enter')
  await expect(apply).toBeHidden()
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down', 'Free transform'])
  // one Ctrl+Z takes back both flips, the next one the rectangle
  await keys('Control+z')
  await expect.poll(() => colour(-160, -70)).toEqual(BLACK)
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down'])
  await keys('Control+y')
  await expect.poll(() => colour(160, 70)).toEqual(BLACK)

  // another tool applies a pending transform at once, with no dialog
  await flipH.click()
  await expect.poll(() => colour(-160, 70)).toEqual(BLACK)
  await root.locator('[data-pe-group="brush"]').click()
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    'brush',
  )
  await expect(root.locator('[data-pe-dialog]')).toHaveCount(0)
  await expect
    .poll(done)
    .toEqual(['Open', 'Rectangle', 'Merge down', 'Free transform', 'Free transform'])
  await expect.poll(() => colour(-160, 70)).toEqual(BLACK)
})

test('crop: Ctrl+Z steps back the frame, then cancels, and never undoes the step before', async ({
  page,
}) => {
  const { root, done, keys } = await setup(page)
  const status = root.locator('.pe-status')
  await expect(status).toContainText('1200 × 800 px')
  await root.locator('[data-pe-group="crop"]').click()
  const aspect = root.locator('[data-pe-crop-aspect]')
  const apply = root.locator('[data-pe-crop-apply]')
  await expect(apply).toBeDisabled()

  // two adjustments
  await aspect.click()
  await root.locator('[role="option"][data-value="1:1"]').click()
  await aspect.click()
  await root.locator('[role="option"][data-value="4:3"]').click()
  await expect(apply).toBeEnabled()
  // each Ctrl+Z steps back one, Ctrl+Shift+Z redoes it
  await keys('Control+z')
  await expect(aspect).toHaveAttribute('value', '1:1')
  await keys('Control+z')
  await expect(aspect).toHaveAttribute('value', 'free')
  await expect(apply).toBeDisabled()
  await keys('Control+Shift+Z')
  await expect(aspect).toHaveAttribute('value', '1:1')
  await expect(apply).toBeEnabled()
  await keys('Control+z')
  await expect(aspect).toHaveAttribute('value', 'free')
  // the crop is still pending: this Ctrl+Z cancels it and leaves the rectangle
  await keys('Control+z')
  await expect.poll(done).toEqual(['Open', 'Rectangle'])
  await expect(status).toContainText('1200 × 800 px')
  // only the next one undoes the rectangle
  await keys('Control+z')
  await expect.poll(done).toEqual(['Open'])
  await expect(status).toContainText('1200 × 800 px')
})

test('crop: Escape cancels, Enter commits, and a tool switch commits without a question', async ({
  page,
}) => {
  const { root, done, keys } = await setup(page)
  const status = root.locator('.pe-status')
  await root.locator('[data-pe-group="crop"]').click()
  const aspect = root.locator('[data-pe-crop-aspect]')

  // Escape: no longer pending, so a tool switch crops nothing
  await aspect.click()
  await root.locator('[role="option"][data-value="16:9"]').click()
  await keys('Escape')
  await root.locator('[data-pe-group="brush"]').click()
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    'brush',
  )
  await expect(status).toContainText('1200 × 800 px')
  await expect.poll(done).toEqual(['Open', 'Rectangle'])

  // Enter crops to a square
  await root.locator('[data-pe-group="crop"]').click()
  await aspect.click()
  await root.locator('[role="option"][data-value="1:1"]').click()
  await keys('Enter')
  await expect(status).toContainText('800 × 800 px')
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Crop'])
  await keys('Control+z')
  await expect(status).toContainText('1200 × 800 px')
  await expect.poll(done).toEqual(['Open', 'Rectangle'])

  // a changed frame is applied when another tool is chosen, with no question
  await aspect.click()
  await root.locator('[role="option"][data-value="free"]').click()
  await aspect.click()
  await root.locator('[role="option"][data-value="1:1"]').click()
  await root.locator('[data-pe-group="move"]').click()
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    'move',
  )
  await expect(root.locator('[data-pe-dialog]')).toHaveCount(0)
  await expect(status).toContainText('800 × 800 px')
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Crop'])
})

test('content-aware fill: Ctrl+Z and Escape drop the outline being drawn, and the fill is one step', async ({
  page,
}) => {
  const { at, colour, done, keys, choose } = await setup(page)
  // the rectangle is a shape layer: merged into the picture, so the fill works on its pixels
  await keys('Control+e')
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down'])
  await choose('healing', 'contentAwareFill')
  /** an outline round the rectangle, drawn with the button held; `key` pressed before the release */
  const outline = async (key?: string) => {
    const corners: [number, number][] = [
      [-215, -125],
      [-105, -125],
      [-105, -15],
      [-215, -15],
      [-215, -120],
    ]
    await page.mouse.move(...(await at(...corners[0]!)))
    await page.mouse.down()
    for (const corner of corners.slice(1))
      await page.mouse.move(...(await at(...corner)), { steps: 6 })
    if (key) await page.keyboard.press(key)
    await page.mouse.up()
  }

  // Escape while drawing drops the outline: nothing is filled
  await outline('Escape')
  // Ctrl+Z while drawing drops it too, and never undoes the rectangle
  await outline('Control+z')
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down'])
  await expect.poll(() => colour(-160, -70)).toEqual(BLACK)

  // released, the outline's inside is filled from round it: one step
  await outline()
  await expect
    .poll(done, { timeout: 60_000 })
    .toEqual(['Open', 'Rectangle', 'Merge down', 'Content-aware fill'])
  await expect.poll(async () => (await colour(-160, -70))[0]!).toBeGreaterThan(200)
  await keys('Control+z')
  await expect.poll(() => colour(-160, -70)).toEqual(BLACK)
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down'])
})

test('image content-aware fill shows a percentage and Cancel leaves the picture and its undo history unchanged', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'chromium', 'CPU throttling is a Chromium CDP call')
  const { root, at, colour, done, keys, choose } = await setup(page)
  // the rectangle is a shape layer: merged into the picture, so the fill works on its pixels
  await keys('Control+e')
  await choose('healing', 'contentAwareFill')
  // a large outline round the rectangle, so the fill takes a while
  const corners: [number, number][] = [
    [-300, -200],
    [60, -200],
    [60, 120],
    [-300, 120],
    [-300, -195],
  ]
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 })
  try {
    await page.mouse.move(...(await at(...corners[0]!)))
    await page.mouse.down()
    for (const corner of corners.slice(1))
      await page.mouse.move(...(await at(...corner)), { steps: 6 })
    await page.mouse.up()
    const notice = root.locator('.pe-notice')
    await expect(notice).toHaveText(/^Filling… \d+\s?%$/, { timeout: 30_000 })
    await root.locator('[data-pe-long-cancel]').click()
    await expect(notice).toBeHidden()
    await expect(root.locator('[data-pe-long-cancel]')).toHaveCount(0)
  } finally {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {})
    await cdp.detach().catch(() => {})
  }
  // nothing filled, no step: the next Undo undoes the rectangle
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down'])
  await expect.poll(() => colour(-160, -70)).toEqual(BLACK)
  await page.waitForTimeout(500)
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down'])
})

test('move: a drag and a run of nudges are one undo step each', async ({ page }) => {
  const { root, colour, drag, done, keys } = await setup(page)
  const { apply } = await moveTool(root)

  // a drag is applied on release: no Apply, one step
  await drag([-160, -70], [-60, -20])
  await expect(apply).toBeHidden()
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Move'])
  await expect.poll(() => colour(-60, -20)).toEqual(BLACK)
  await expect.poll(() => colour(-160, -70)).toEqual(WHITE)

  // five nudges in a row: one more step
  await keys('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight')
  await expect(apply).toBeHidden()
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Move', 'Move'])

  // each Ctrl+Z takes back one of them
  await keys('Control+z')
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Move'])
  await expect.poll(() => colour(-60, -20)).toEqual(BLACK)
  await keys('Control+z')
  await expect.poll(done).toEqual(['Open', 'Rectangle'])
  await expect.poll(() => colour(-160, -70)).toEqual(BLACK)
})
