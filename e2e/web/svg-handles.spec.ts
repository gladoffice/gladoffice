// SPDX-License-Identifier: Apache-2.0
// SVG Vector's Inkscape-style handles in a real browser (docs/spec/svg-editor.md: Rotate handle,
// Shape handles, Basic shapes, Canvas focus, Pen): the rotate cursor, a rectangle's size and
// corner handles, an ellipse's radii and arc handles, Escape after a press, the Pen closing on
// a double-click and a gallery shape's yellow handle.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, featureSvg, featureSvgOff } from './helpers'

test.skip(!featureSvg, featureSvgOff)

test.setTimeout(120_000)

type Point = [number, number]

async function newDrawing(page: Page): Promise<Locator> {
  await page.goto('/')
  await page.locator('.create-card[data-kind="svg"]').click()
  const root = (await editor(page, 'svg')) as Locator
  await expect(root.locator('.artboard-background')).toBeVisible({ timeout: 60_000 })
  return root
}

/** A point of the artboard in fractions of its size. */
async function at(root: Locator, [fx, fy]: Point): Promise<Point> {
  const box = (await root.locator('.artboard-background').boundingBox())!
  return [box.x + box.width * fx, box.y + box.height * fy]
}

async function centre(element: Locator): Promise<Point> {
  const box = (await element.boundingBox())!
  return [box.x + box.width / 2, box.y + box.height / 2]
}

async function drag(page: Page, [x1, y1]: Point, [x2, y2]: Point): Promise<void> {
  await page.mouse.move(x1, y1)
  await page.mouse.down()
  await page.mouse.move(x2, y2, { steps: 8 })
  await page.mouse.up()
}

/** Drags `handle` by `dx`, `dy` screen pixels from `offset` off its centre. */
async function dragBy(page: Page, handle: Locator, dx: number, dy: number, offset: Point = [0, 0]) {
  const [x, y] = await centre(handle)
  await drag(page, [x + offset[0], y + offset[1]], [x + offset[0] + dx, y + offset[1] + dy])
}

async function draw(page: Page, root: Locator, tool: string, from: Point, to: Point) {
  await root.locator(`[data-command="svg.tool.${tool}"]`).click()
  await drag(page, await at(root, from), await at(root, to))
}

const number = async (element: Locator, name: string) =>
  Number((await element.getAttribute(name)) ?? 0)

test('the rotate handle shows the rotate cursor', async ({ page }) => {
  const root = await newDrawing(page)
  await draw(page, root, 'rect', [0.3, 0.4], [0.6, 0.7])
  const rotate = root.locator('.canvas-hit[data-transform-handle="rotate"]')
  const [x, y] = await centre(rotate)
  await page.mouse.move(x, y)
  // the element the pointer is over, the drawn handle above its target
  const cursor = await root
    .locator('.canvas-viewport')
    .evaluate(
      (_, [px, py]) => getComputedStyle(document.elementFromPoint(px!, py!)!).cursor,
      [x, y],
    )
  expect(cursor).toContain('url(')
})

test('a second finger during a handle drag changes nothing', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'two fingers need the DevTools protocol')
  const root = await newDrawing(page)
  await draw(page, root, 'rect', [0.1, 0.1], [0.3, 0.3])
  await draw(page, root, 'rect', [0.6, 0.6], [0.8, 0.8])
  const shapes = root.locator('[data-node-type="rect"]')
  await expect(shapes).toHaveCount(2)
  const place = await shapes.first().getAttribute('transform')
  const second = shapes.nth(1).locator('rect')
  const width = await number(second, 'width')
  const [hx, hy] = await centre(root.locator('.shape-handle[data-shape-handle="rect-size"]'))
  const [x, y] = await at(root, [0.2, 0.2])
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: Point[]) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([px, py], id) => ({ x: px, y: py, id })),
    })
  await touch('touchStart', [hx, hy])
  await touch('touchStart', [hx, hy], [x, y])
  for (const step of [10, 20, 30])
    await touch('touchMove', [hx + step, hy + step], [x + step, y + step])
  await touch('touchEnd')
  await expect.poll(() => number(second, 'width')).toBeGreaterThan(width)
  expect(await shapes.first().getAttribute('transform')).toBe(place)
  await expect(root.locator('.shape-handle[data-shape-handle="rect-size"]')).toHaveCount(1)
})

test("a rectangle's size and corner handles resize and round it", async ({ page }) => {
  const root = await newDrawing(page)
  await draw(page, root, 'rect', [0.3, 0.3], [0.6, 0.6])
  const shape = root.locator('[data-node-type="rect"] rect')
  const width = await number(shape, 'width')
  const height = await number(shape, 'height')
  await dragBy(page, root.locator('.shape-handle[data-shape-handle="rect-size"]'), 40, 30)
  await expect.poll(() => number(shape, 'width')).toBeGreaterThan(width)
  expect(await number(shape, 'height')).toBeGreaterThan(height)
  expect(await number(shape, 'rx')).toBe(0)
  // the circle on the top edge rounds the corners along the edge
  await dragBy(page, root.locator('.shape-handle[data-shape-handle="rect-rx"]'), -30, 0)
  await expect.poll(() => number(shape, 'rx')).toBeGreaterThan(0)
})

test("an ellipse's radius handles and its arc handles make an arc and a slice", async ({
  page,
}) => {
  const root = await newDrawing(page)
  await draw(page, root, 'ellipse', [0.3, 0.3], [0.7, 0.6])
  const ellipse = root.locator('[data-node-type="ellipse"] ellipse')
  const rx = await number(ellipse, 'rx')
  const ry = await number(ellipse, 'ry')
  await dragBy(page, root.locator('.shape-handle[data-shape-handle="ellipse-rx"]'), 30, 0)
  await expect.poll(() => number(ellipse, 'rx')).toBeGreaterThan(rx)
  await dragBy(page, root.locator('.shape-handle[data-shape-handle="ellipse-ry"]'), 0, -20)
  await expect.poll(() => number(ellipse, 'ry')).toBeGreaterThan(ry)
  // on a whole ellipse both arc handles sit on the rx handle: moved clockwise (down on the
  // right) it is the start; released outside the ellipse, an open arc
  const box = (await ellipse.boundingBox())!
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2]
  const right = await centre(root.locator('.shape-handle[data-shape-handle="arc-start"]'))
  await page.mouse.move(...right)
  await page.mouse.down()
  await page.mouse.move(right[0], right[1] + 6)
  await page.mouse.move(cx, cy + box.height, { steps: 10 })
  await page.mouse.up()
  const arc = root.locator('[data-node-type="ellipse"] path')
  await expect(arc).toHaveCount(1)
  expect(await arc.getAttribute('d')).not.toMatch(/z/i)
  // the end handle, still on the rx handle, moved round the outline (anticlockwise, up) and
  // released inside the ellipse closes it through the centre: a slice
  const [ex, ey] = await centre(root.locator('.shape-handle[data-shape-handle="arc-end"]'))
  await page.mouse.move(ex, ey)
  await page.mouse.down()
  await page.mouse.move(ex, ey - 6)
  await page.mouse.move(cx, cy - box.height * 0.3, { steps: 10 })
  await page.mouse.up()
  await expect.poll(async () => (await arc.getAttribute('d')) ?? '').toMatch(/L[^A]*Z$/i)
})

test('Escape after a press on the canvas leaves the focus ring off', async ({ page }) => {
  const root = await newDrawing(page)
  const viewport = root.locator('.canvas-viewport')
  await page.mouse.click(...(await at(root, [0.1, 0.1])))
  await expect(viewport).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(viewport).toBeFocused()
  expect(await viewport.evaluate((node) => getComputedStyle(node).outlineStyle)).toBe('none')
})

test('a double-click with the Pen adds its point and closes the shape', async ({ page }) => {
  const root = await newDrawing(page)
  await root.locator('[data-command="svg.tool.pen"]').click()
  for (const point of [
    [0.3, 0.3],
    [0.6, 0.3],
  ] as Point[])
    await page.mouse.click(...(await at(root, point)))
  await page.mouse.dblclick(...(await at(root, [0.45, 0.6])))
  const path = root.locator('[data-node-type="path"] path')
  await expect(path).toHaveCount(1)
  expect(await path.getAttribute('d')).toMatch(/z\s*$/i)
})

test("a gradient's end is dragged on the canvas and the picker stays open", async ({ page }) => {
  const root = await newDrawing(page)
  await root.locator('[data-command="svg.tool.rect"]').click()
  await drag(page, await at(root, [0.3, 0.3]), await at(root, [0.6, 0.6]))
  await expect(root.locator('.artboard [data-node-type="rect"]')).toHaveCount(1)
  const picker = root.locator('[data-command="svg.paint.fill"]')
  await picker.click()
  await root
    .locator('.color-popover')
    .getByRole('button', { name: 'Gradient', exact: true })
    .click()
  const handle = root.locator('.gradient-handle[data-gradient-handle="to"]')
  await expect(handle).toBeVisible()
  const gradient = root.locator('.artboard linearGradient')
  await expect(gradient).toHaveCount(1)
  const before = Number(await gradient.getAttribute('y2'))
  await dragBy(page, handle, 0, 40)
  await expect.poll(async () => Number(await gradient.getAttribute('y2'))).toBeGreaterThan(before)
  await expect(picker).toHaveAttribute('aria-expanded', 'true')
})

test('a Basic shape is inserted and its yellow handle changes it, also when pressed beside the diamond', async ({
  page,
}) => {
  const root = await newDrawing(page)
  await root.locator('[data-command="svg.tool.shapes"]').click()
  await root.locator('.shapes-flyout [data-shape="rounded-rect"]').click()
  await drag(page, await at(root, [0.3, 0.3]), await at(root, [0.7, 0.6]))
  const shape = root.locator('[data-node-type="shape"] path')
  await expect(shape).toHaveCount(1)
  const first = await shape.getAttribute('d')
  const handle = root.locator('.shape-adjust-handle[data-adjust]').first()
  await expect(handle).toBeVisible()
  await dragBy(page, handle, 25, 0)
  await expect.poll(() => shape.getAttribute('d')).not.toBe(first)
  // the hit target is a 24 px square around the 10 px diamond
  const second = await shape.getAttribute('d')
  await dragBy(page, handle, 20, 0, [0, 9])
  await expect.poll(() => shape.getAttribute('d')).not.toBe(second)
})
