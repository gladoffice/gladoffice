// SPDX-License-Identifier: Apache-2.0
// Editing in Slides (docs/spec/parity/slides-replacement.md): superscript and
// subscript, slide number fields, Enter to edit a text box, Change Shape, transitions
// applied to all slides.
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, insertSlideShape, repoRoot } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.slides').click()
})

const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

test('a text box takes Enter to edit, and superscript from the toolbar', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  // selected, not editing: Enter edits, typing replaces the text
  await page.keyboard.press('Enter')
  await page.keyboard.type('x2')
  await page.keyboard.press('Shift+ArrowLeft')
  await frame.getByRole('button', { name: 'Superscript', exact: true }).click()
  await page.keyboard.press('Escape')
  const sup = frame.locator(`${canvas} [data-el-type="text"] span[data-run*='"baseline":"super"']`)
  await expect(sup).toHaveText('2')
})

test('uppercase on a selection changes only its runs', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await page.keyboard.type('big deal')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft')
  await frame.getByRole('button', { name: 'Uppercase', exact: true }).click()
  await page.keyboard.press('Escape')
  const caps = frame.locator(
    `${canvas} [data-el-type="text"] span[data-run*='"textTransform":"uppercase"']`,
  )
  await expect(caps).toHaveText('deal')
  await expect(caps).toHaveCSS('text-transform', 'uppercase')
})

test("a slide number shows each slide's number", async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.locator('[data-insert-slide-number]').click()
  await expect(frame.locator(`${canvas} [data-el-type="text"]`).last()).toHaveText('1')
})

test('a picked shape is drawn by dragging on the slide; Shift keeps it square; Esc cancels', async ({
  page,
}) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  const slide = frame.locator(canvas).first()
  // the canvas may refit its zoom after an insert: measure the slide each time
  const slideBox = async () => (await slide.boundingBox())!
  const shapes = frame.locator(`${canvas} [data-el-type="shape"]`)
  const drag = async (from: [number, number], to: [number, number], shift = false) => {
    const box = await slideBox()
    await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
    if (shift) await page.keyboard.down('Shift')
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 5 })
    await page.mouse.up()
    if (shift) await page.keyboard.up('Shift')
  }

  // the picked shape is armed, not inserted; the gallery shows it pressed
  await frame.locator('[data-shape="rect"]').first().click()
  await expect(shapes).toHaveCount(0)
  await expect(frame.locator('[data-shape="rect"]').first()).toHaveAttribute('aria-pressed', 'true')
  // (the slide's left edge sits under the panels; drag inside its visible part)
  await drag([0.2, 0.1], [0.5, 0.3])
  await expect(shapes).toHaveCount(1)
  // polled: the two boxes are read one after the other, and a refit may fall between them
  await expect
    .poll(async () => {
      const [drawn, box] = [await shapes.first().boundingBox(), await slide.boundingBox()]
      if (!drawn || !box) return NaN
      return Math.max(
        Math.abs(drawn.width / box.width - 0.3),
        Math.abs(drawn.height / box.height - 0.2),
      )
    })
    .toBeLessThan(0.01)
  // one shape per pick, as in PowerPoint
  await expect(frame.locator('[data-shape="rect"]').first()).toHaveAttribute(
    'aria-pressed',
    'false',
  )

  await frame.locator('[data-shape="circle"]').first().click()
  await drag([0.55, 0.4], [0.75, 0.5], true)
  await expect(shapes).toHaveCount(2)
  const square = (await shapes.nth(1).boundingBox())!
  expect(Math.abs(square.width - square.height)).toBeLessThan(3)

  await frame.locator('[data-shape="rect"]').first().click()
  await page.keyboard.press('Escape')
  await drag([0.25, 0.45], [0.35, 0.55])
  await expect(shapes).toHaveCount(2)
})

test('an elbow connector glues to a shape and follows it', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await insertSlideShape(frame, 'rect', { x: 0.65, y: 0.4 })
  const rect = frame.locator(`${canvas} [data-el-type="shape"]`)
  await expect(rect).toHaveCount(1)
  await frame.locator('[data-line-preset="elbow"]').click()
  await expect(frame.locator(`${canvas} [data-connector="elbow"]`)).toHaveCount(1)

  // drag the connector's end onto the middle of the rectangle's left side
  const end = frame.locator('[data-connector-end="end"]')
  const center = async (l: typeof end) => {
    const b = (await l.boundingBox())!
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }
  const from = await center(end)
  const r = (await rect.boundingBox())!
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(r.x + 3, r.y + r.height / 2 + 3, { steps: 8 })
  await expect(frame.locator('[data-glue-site]')).toBeVisible()
  await page.mouse.up()
  await expect(end).toHaveClass(/glued/)
  const glued = await center(end)
  expect(Math.abs(glued.x - r.x)).toBeLessThan(3)
  expect(Math.abs(glued.y - (r.y + r.height / 2))).toBeLessThan(3)

  // the rectangle moves (nudged with the keyboard); the glued end goes with it
  await rect.click()
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowDown')
  const moved = (await rect.boundingBox())!
  expect(moved.y).toBeGreaterThan(r.y + 5)
  await frame.locator(`${canvas} [data-connector="elbow"]`).click({ force: true })
  const followed = await center(end)
  expect(Math.abs(followed.x - moved.x)).toBeLessThan(3)
  expect(Math.abs(followed.y - (moved.y + moved.height / 2))).toBeLessThan(3)
})

test('the Draw tab inks with a pen, erases strokes, and erases all ink', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Draw', exact: true }).first().click()
  const slide = frame.locator(canvas).first()
  const ink = frame.locator(`${canvas} [data-el-type="shape"]`)
  const stroke = async (points: [number, number][]) => {
    const box = (await slide.boundingBox())!
    const at = ([x, y]: [number, number]) =>
      [box.x + box.width * x, box.y + box.height * y] as const
    await page.mouse.move(...at(points[0]!))
    await page.mouse.down()
    for (const p of points.slice(1)) await page.mouse.move(...at(p), { steps: 4 })
    await page.mouse.up()
  }

  await frame.locator('[data-pen="1"]').click()
  await expect(frame.locator('[data-pen="1"]')).toHaveAttribute('aria-pressed', 'true')
  await frame.locator('[data-pen-color="#0070c0"]').click()
  await stroke([
    [0.3, 0.2],
    [0.4, 0.3],
    [0.5, 0.2],
  ])
  await stroke([
    [0.3, 0.5],
    [0.6, 0.5],
  ])
  await expect(ink).toHaveCount(2)
  // the pen stays down: strokes are not selected, nothing moved
  await expect(frame.locator('.artboard-selection-frame')).toHaveCount(0)

  // the eraser removes the stroke it passes over, and only that one
  await frame.locator('[data-eraser]').click()
  await stroke([
    [0.45, 0.45],
    [0.45, 0.55],
  ])
  await expect(ink).toHaveCount(1)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
  await expect(ink).toHaveCount(2)

  await frame.locator('[data-erase-all]').click()
  await expect(ink).toHaveCount(0)
  // Esc puts the pen down
  await frame.locator('[data-pen="0"]').click()
  await page.keyboard.press('Escape')
  await expect(frame.locator('[data-pen="0"]')).toHaveAttribute('aria-pressed', 'false')
})

test("a rounded rectangle's yellow handle changes its corners", async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await insertSlideShape(frame, 'rounded-rect', { x: 0.4, y: 0.3 })
  const shape = frame.locator(`${canvas} [data-el-type="shape"]`)
  const handle = frame.locator('[data-adjust="adj"]')
  await expect(handle).toBeVisible()
  const before = await shape.locator('path').first().getAttribute('d')
  const h = (await handle.boundingBox())!
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await page.mouse.down()
  await page.mouse.move(h.x + h.width / 2 + 25, h.y + h.height / 2, { steps: 5 })
  await page.mouse.up()
  // the corner grew: the outline changed, and the handle moved along
  await expect.poll(() => shape.locator('path').first().getAttribute('d')).not.toBe(before)
  expect((await handle.boundingBox())!.x).toBeGreaterThan(h.x + 10)
  // one undo step puts the corners back
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
  await expect.poll(() => shape.locator('path').first().getAttribute('d')).toBe(before)
})

test('Change Shape keeps the shape and swaps its outline', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await insertSlideShape(frame, 'rect')
  await frame.getByRole('button', { name: 'Change shape', exact: true }).click()
  await frame.locator('[data-change-shape] [data-shape="circle"]').click()
  await expect(frame.locator(`${canvas} [data-el-type="shape"]`)).toHaveCount(1)
  await frame.getByRole('button', { name: 'Change shape', exact: true }).click()
  await expect(frame.locator('[data-change-shape] [data-shape="circle"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('align and indent paragraphs from the toolbar and the keyboard', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await page.keyboard.type('One')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Two')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Three')
  await page.keyboard.press('ArrowUp')
  // the caret's paragraph only
  await page.keyboard.press('ControlOrMeta+e')
  await page.keyboard.press('Alt+Shift+ArrowRight')
  const box = frame.locator(`${canvas} [data-el-type="text"]`)
  const para = (text: string) => box.locator('[data-para]', { hasText: text })
  await expect(para('Two')).toHaveAttribute('data-para', /"align":"center"/)
  await expect(para('Two')).toHaveAttribute('data-para', /"level":1/)
  await expect(para('One')).toHaveCount(0)
  // the whole box from the toolbar
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Increase list level', exact: true }).click()
  await expect(para('One')).toHaveAttribute('data-para', /"level":1/)
  await expect(para('Two')).toHaveAttribute('data-para', /"level":2/)
})

test("context menus follow PowerPoint's order, and text has its own", async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await insertSlideShape(frame, 'rect')
  const shape = frame.locator(`${canvas} [data-el-type="shape"]`)
  await shape.click({ button: 'right' })
  const items = frame.getByRole('menuitem')
  const labels = (await items.allTextContents()).map((s) => s.replace(/\s+/g, ' ').trim())
  const at = (name: string) => labels.findIndex((l) => l.startsWith(name))
  expect(at('Cut')).toBe(0)
  expect(at('Copy')).toBeLessThan(at('Paste'))
  expect(at('Change shape')).toBeLessThan(at('Edit points'))
  expect(at('Edit points')).toBeLessThan(at('Bring to front'))
  expect(at('Save as image…')).toBeLessThan(at('Size and position…'))
  expect(at('Format…')).toBeLessThan(at('New comment'))
  expect(at('Bring to front')).toBeLessThan(at('Save as image…'))
  expect(at('Delete')).toBe(labels.length - 1)
  // the shape's drawing is mirrored on the canvas (ShapeBody's scale), and nothing else is
  const drawing = shape.locator('svg').first()
  // unflipped, ShapeBody's scale(1, 1): the identity matrix
  await expect(drawing).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
  await frame.getByRole('menuitem', { name: 'Flip horizontally' }).click()
  await expect(frame.getByRole('menuitem')).toHaveCount(0)
  await expect(drawing).toHaveCSS('transform', 'matrix(-1, 0, 0, 1, 0, 0)')

  // the text menu, inside a text being edited
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Plain')
  await page.keyboard.press('Escape')
  const word = frame.locator(`${canvas} [data-el-type="text"]`).last().getByText('Plain')
  const weight = () => word.evaluate((el) => getComputedStyle(el).fontWeight)
  const before = await weight()
  // Enter edits with the whole text selected
  await page.keyboard.press('Enter')
  await frame.locator('[contenteditable="true"]').click({ button: 'right' })
  await frame.getByRole('menuitem', { name: /^Bold/ }).click()
  await page.keyboard.press('Escape')
  await expect.poll(weight).not.toBe(before)
})

test('Tab steps through the elements and the Format Painter paints', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await insertSlideShape(frame, 'rect', { x: 0.2, y: 0.2 })
  await insertSlideShape(frame, 'circle', { x: 0.6, y: 0.5 })
  const shapes = frame.locator(`${canvas} [data-el-type="shape"]`)
  await expect(shapes).toHaveCount(2)
  // nothing selected, then Shift+Tab picks the topmost element (the shape toolbar shows)
  await page.keyboard.press('Escape')
  await expect(frame.getByRole('button', { name: 'Change shape', exact: true })).toHaveCount(0)
  await frame.locator('.artboard-viewport').focus()
  await page.keyboard.press('Shift+Tab')
  await expect(frame.getByRole('button', { name: 'Change shape', exact: true })).toBeVisible()

  // copy a heading's style and paint it onto body text
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Add a little body text' }).first().click()
  await page.keyboard.press('Escape')
  const texts = frame.locator(`${canvas} [data-el-type="text"]`)
  // the two just added come last, after the title slide's placeholders
  const n = await texts.count()
  const size = (i: number) =>
    texts
      .nth(i)
      .locator('div')
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize)
  const heading = await size(n - 2)
  expect(await size(n - 1)).not.toBe(heading)
  // the body text lies over the heading: pick the heading with Shift+Tab
  await page.keyboard.press('Escape')
  await frame.locator('.artboard-viewport').focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await frame.locator('[data-format-painter] button').click()
  await texts.nth(n - 1).click()
  await expect.poll(() => size(n - 1)).toBe(heading)
})

test('find and replace across the slides', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  await frame.locator('[data-add-slide]').click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')

  await page.keyboard.press('ControlOrMeta+h')
  const bar = frame.locator('[data-find-bar]')
  await bar.locator('[data-find-query]').fill('heading')
  await expect(bar.locator('[data-find-count]')).toHaveText('0 / 2')
  await bar.locator('[data-find-query]').press('Enter')
  await expect(bar.locator('[data-find-count]')).toHaveText('1 / 2')
  await bar.locator('[data-find-replacement]').fill('title')
  await bar.locator('[data-replace-all]').click()
  await expect(bar.locator('[data-find-count]')).toHaveText('0 / 0')
  await expect(
    frame.locator(`${canvas} [data-el-type="text"]`, { hasText: 'Add a title' }),
  ).toHaveCount(1)
  await bar.locator('[data-find-query]').press('Escape')
  await expect(bar).toHaveCount(0)
})

test('header and footer on every slide', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.locator('[data-add-slide]').click()
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.locator('[data-open-header-footer]').click()
  const dialog = frame.locator('[data-header-footer]')
  await dialog.getByRole('switch', { name: 'Slide number' }).click()
  await dialog.getByRole('switch', { name: 'Footer' }).click()
  await dialog.locator('[data-footer-text]').fill('Quarterly review')
  await dialog.locator('[data-footer-apply-all]').click()
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  for (const i of [0, 1]) {
    await thumbs.nth(i).click()
    await expect(
      frame.locator(`${canvas} [data-el-type="text"]`, { hasText: 'Quarterly review' }),
    ).toHaveCount(1)
    await expect(
      frame.locator(`${canvas} [data-el-type="text"]`, { hasText: String(i + 1) }),
    ).not.toHaveCount(0)
  }
})

test('edit points drags a vertex of a shape', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  // Insert › Shapes arms the shape; a click on the slide draws it (PowerPoint)
  await frame.locator('[data-shape="rect"]').first().click()
  const slide = frame.locator(canvas).first()
  const b = (await slide.boundingBox())!
  await slide.click({ position: { x: b.width * 0.3, y: b.height * 0.3 }, force: true })
  const shape = frame.locator(`${canvas} [data-el-type="shape"]`)
  await expect(shape).toHaveCount(1)
  await shape.click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Edit points' }).click()
  const points = frame.locator('[data-edit-points] [data-point]')
  await expect(points).toHaveCount(4)
  const path = () => shape.locator('path').first().getAttribute('d')
  const before = await path()
  const box = (await points.first().boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 40, box.y + 30, { steps: 4 })
  await page.mouse.up()
  await expect.poll(path).not.toBe(before)
  await page.keyboard.press('Escape')
  await expect(points).toHaveCount(0)
})

test('the equation dialog inserts and updates a formula', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-insert-equation]').click()
  await frame.locator('[data-equation-latex]').fill('a^2 + b^2 = c^2')
  await expect(frame.locator('[data-equation-preview] math')).toHaveCount(1)
  await frame.locator('[data-equation-apply]').click()
  const pictures = frame.locator(`${canvas} [data-el-type="image"]`)
  await expect(pictures).toHaveCount(1)
  const before = await pictures.locator('img').getAttribute('src')
  await frame.locator('[data-edit-equation]').click()
  await expect(frame.locator('[data-equation-latex]')).toHaveValue('a^2 + b^2 = c^2')
  await frame.locator('[data-equation-latex]').fill('E = mc^2')
  await frame.locator('[data-equation-apply]').click()
  await expect(pictures).toHaveCount(1)
  await expect.poll(() => pictures.locator('img').getAttribute('src')).not.toBe(before)
})

test('SmartArt inserts a group of shapes with text', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-smartart="basic-process"]').click()
  const group = frame.locator(`${canvas} [data-el-type="group"]`)
  await expect(group).toHaveCount(1)
  await expect(group.locator('[data-el-type="text"]')).toHaveCount(3)
  await expect(group.locator('[data-el-type="shape"]')).toHaveCount(5)
})

test('remove background by color makes a transparent picture', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Uploads', exact: true }).first().click()
  const uploads = frame.locator('[aria-label="Uploads"]')
  await uploads
    .locator('[data-uploads-input]')
    .setInputFiles(resolve(repoRoot, 'apps/web/public/icon-192.png'))
  await uploads.locator('[role="button"][draggable="true"]').first().click()
  const picture = frame.locator(`${canvas} [data-el-type="image"] img`)
  await expect(picture).toHaveCount(1)
  const before = await picture.getAttribute('src')
  await frame.locator('[data-remove-background-open]').click()
  await frame.locator('[data-cutout-method="colour"]').click()
  const apply = frame.locator('[data-cutout-apply]')
  await expect(apply).toBeEnabled()
  await apply.click()
  await expect.poll(() => picture.getAttribute('src')).not.toBe(before)
  expect(await picture.getAttribute('src')).toMatch(/^data:image\/png;base64,/)
})
