// SPDX-License-Identifier: Apache-2.0
// Text and shape formatting in Slides (docs/spec/parity/slides-replacement.md):
// text box options, paragraph direction, shadows, outlines, picture and texture fills,
// gradient variations, Shape Styles, WordArt and Themes.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
})

const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

async function addHeading(page: Page, frame: FrameLocator, lines: string[]) {
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  for (const [i, line] of lines.entries()) {
    if (i) await page.keyboard.press('Enter')
    await page.keyboard.type(line)
  }
  await page.keyboard.press('Escape')
  return frame.locator(`${canvas} [data-el-type="text"]`).last()
}

/** Insert › Shapes: a click inserts the shape, or arms it for the next click on the slide */
async function addShape(frame: FrameLocator, id = 'rect') {
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  const shapes = frame.locator(`${canvas} [data-el-type="shape"]`)
  const before = await shapes.count()
  await frame.locator(`[data-shape="${id}"]`).first().click()
  if ((await shapes.count()) === before) {
    const slide = frame.locator(canvas).first()
    const b = (await slide.boundingBox())!
    await slide.click({ position: { x: b.width * 0.3, y: b.height * 0.3 }, force: true })
  }
  await expect(shapes).toHaveCount(before + 1)
  return shapes.last()
}

const fontSizeOf = (el: import('@playwright/test').Locator) =>
  el
    .locator(':scope > div')
    .first()
    .evaluate((d) => parseFloat(getComputedStyle(d).fontSize))

test('shrink text on overflow', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const box = await addHeading(page, frame, ['Short'])
  const nominal = await fontSizeOf(box)
  await frame.getByRole('button', { name: 'Text box options', exact: true }).click()
  await frame.locator('[data-autofit="shrink"]').check()
  await page.keyboard.press('Escape')
  await box.dblclick()
  await page.keyboard.press('End')
  for (const line of ['two', 'three', 'four', 'five']) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(line)
  }
  await page.keyboard.press('Escape')
  await expect.poll(() => fontSizeOf(box)).toBeLessThan(nominal)
})

test('text box margins, wrapping and paragraph direction', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const box = await addHeading(page, frame, ['Hello'])
  await frame.getByRole('button', { name: 'Text box options', exact: true }).click()
  const left = frame.locator('[data-inset="l"] input')
  await left.fill('10')
  await left.press('Enter')
  await frame.locator('[data-wrap-text] [role="switch"]').click()
  const text = box.locator(':scope > div').first()
  await expect(text).toHaveCSS('padding-left', '20px')
  await expect(text).toHaveCSS('white-space', 'pre')
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Text direction', exact: true }).click()
  await frame.locator('[data-paragraph-direction="rtl"]').click()
  await expect(box.locator('[data-para]').first()).toHaveCSS('direction', 'rtl')
})

test('shadow presets, outline types and fills on a shape', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const shape = await addShape(frame)
  // Effects › Shadow: an inner preset, then a perspective one
  await frame.getByRole('button', { name: /Effects/ }).click()
  await frame.getByRole('switch', { name: 'Shadow', exact: true }).click()
  await frame.locator('[data-shadow-preset="inner-b"]').click()
  await expect(shape.locator('[data-shadow="inner"]')).toHaveCount(1)
  await frame.locator('[data-shadow-preset="perspective-ul"]').click()
  await expect(shape.locator('[data-shadow="perspective"]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  // Shape Styles: a dashed outline in the first accent
  await frame.getByRole('button', { name: 'Shape styles', exact: true }).click()
  await frame.locator('[data-shape-style="dashed-accent1"]').click()
  await expect(shape.locator('svg:not([data-shadow]) > path').first()).toHaveAttribute(
    'stroke-dasharray',
    /\d/,
  )
  // Border: a compound line
  await frame.getByRole('button', { name: 'Border', exact: true }).click()
  await frame.locator('[data-outline="strokeCompound"] select').selectOption('dbl')
  await page.keyboard.press('Escape')
  await expect(shape.locator('path[data-compound="dbl"]')).toHaveCount(1)
  // a texture fill (the Fill color popover's Texture tab, docs/spec/editors.md)
  await frame.getByRole('button', { name: 'Fill color', exact: true }).click()
  await frame.locator('[data-fill-tab="texture"]').click()
  await frame.locator('[data-texture="terrazzo"]').click()
  await expect(shape.locator('pattern image')).toHaveCount(1)
  await page.keyboard.press('Escape')
})

test('a line kind picked in the outline popover draws in layers', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const shape = await addShape(frame)
  await frame.getByRole('button', { name: 'Border', exact: true }).click()
  const kind = frame.locator('[data-outline="strokeKind"] select')
  // a visible outline first
  const width = frame.locator('[data-outline-width] input')
  await width.fill('4')
  await width.press('Enter')
  await kind.selectOption('machine-stitch')
  // a realistic kind is its own pattern: no dash style, no compound type
  await expect(frame.locator('[data-outline="strokeCompound"] select')).toBeDisabled()
  await expect(frame.getByRole('button', { name: 'Dashed', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  const drawn = shape.locator('[data-drawn="machine-stitch"] g[data-layers]')
  await expect(drawn).toHaveCount(1)
  await expect(drawn.locator('g[data-tone="shadow"]')).toHaveCount(1)
  await expect(drawn.locator('g[data-tone="body"] > path').first()).toBeVisible()
  // back to a plain outline
  await frame.getByRole('button', { name: 'Border', exact: true }).click()
  await kind.selectOption('')
  await expect(frame.getByRole('button', { name: 'Dashed', exact: true })).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(shape.locator('[data-drawn]')).toHaveCount(0)
})

test('Fade at end in the Border popover fades the stroke', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const shape = await addShape(frame)
  await frame.getByRole('button', { name: 'Border', exact: true }).click()
  const width = frame.locator('[data-outline-width] input')
  await width.fill('6')
  await width.press('Enter')
  const fade = frame.locator('[data-outline-fade] input')
  await expect(fade).toHaveValue('0')
  await expect(shape.locator('mask[id$="-fade"]')).toHaveCount(0)
  await fade.fill('40')
  await fade.press('Enter')
  await expect(shape.locator('mask[id$="-fade"]')).toHaveCount(1)
  await expect(shape.locator('path[mask$="-fade)"]')).toHaveCount(1)
  // 0 removes it
  await fade.fill('0')
  await fade.press('Enter')
  await expect(shape.locator('mask[id$="-fade"]')).toHaveCount(0)
  await page.keyboard.press('Escape')
})

test('gradient variations in the fill colour picker', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const shape = await addShape(frame)
  await frame.getByRole('button', { name: 'Fill color', exact: true }).click()
  await frame.getByRole('button', { name: 'gradient', exact: true }).click()
  await frame.locator('[data-gradient-variation="dark-left"]').click()
  await expect(shape.locator('linearGradient')).toHaveCount(1)
})

test('WordArt and Themes', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.locator('[data-wordart="3"]').first().click()
  await page.keyboard.press('Escape')
  const art = frame.locator(`${canvas} [data-el-type="text"]`).last()
  await expect(art).toContainText('Your text here')
  await expect(art.locator(':scope > div').first()).toHaveCSS('-webkit-text-stroke-width', /[1-9]/)
  // Design › Themes: the deck takes Ocean, and the WordArt in the heading font follows
  await frame
    .locator(`${canvas}`)
    .first()
    .click({ position: { x: 5, y: 5 } })
  await frame.locator('[data-themes]').click()
  await frame.locator('[data-theme="Ocean"]').click()
  await expect(art.locator(':scope > div').first()).toHaveCSS('font-family', /Montserrat/)
  await frame.locator('[data-themes]').click()
  await expect(frame.locator('[data-theme="Ocean"]')).toHaveAttribute('aria-pressed', 'true')
})

test("a deck's size field shows points and its list is PowerPoint's sizes", async ({ page }) => {
  const frame = await editor(page, 'slides')
  const box = await addHeading(page, frame, ['Sizes'])
  await box.click()
  const field = frame.locator('div:has(> button[aria-label="Decrease font size"]) input')
  // from the list: 10.5 pt is 21 px of a deck
  await frame.getByRole('button', { name: 'Font size', exact: true }).click()
  const list = frame.locator('[data-font-size-list] [data-font-size]')
  expect(await list.allTextContents()).toEqual(
    '8 9 10 10.5 11 12 14 16 18 20 24 28 32 36 40 44 48 54 60 66 72 80 88 96'.split(' '),
  )
  await frame.locator('[data-font-size="10.5"]').click()
  await expect(field).toHaveValue('10.5')
  await expect.poll(() => fontSizeOf(box)).toBe(21)
  // typed: points, to the nearest half point
  await field.fill('18.2')
  await field.press('Enter')
  await expect(field).toHaveValue('18')
  await expect.poll(() => fontSizeOf(box)).toBe(36)
  // grow steps along the same list
  await frame.getByRole('button', { name: 'Increase font size', exact: true }).click()
  await expect(field).toHaveValue('20')
})

test('Ctrl+K in a text box opens the Link popover and Ctrl+P the Print dialog', async ({
  page,
}) => {
  const frame = await editor(page, 'slides')
  const heading = async (text: string) => {
    const add = frame.getByRole('button', { name: 'Add a heading' }).first()
    // the Text panel stays open after the first heading
    if (!(await add.isVisible()))
      await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
    await add.click()
    await page.keyboard.type(text)
  }
  await heading('Printed')
  // the editor's Print dialog, never the browser's print of the app page
  type Keys = Window & { printKey?: boolean }
  await frame.locator('body').evaluate(() =>
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'p') setTimeout(() => ((window as Keys).printKey = e.defaultPrevented))
      },
      { capture: true },
    ),
  )
  await page.keyboard.press('Control+p')
  await expect
    .poll(() => frame.locator('body').evaluate(() => (window as Keys).printKey))
    .toBe(true)
  await expect(frame.locator('[data-print-dialog]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(frame.locator('[data-print-dialog]')).toHaveCount(0)

  await heading('Hello world')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('Control+k')
  // the selected text's link, as the text's context menu offers it
  await expect(frame.getByText('Go to page')).toBeVisible()
  await expect(frame.getByRole('dialog', { name: 'Commands' })).toHaveCount(0)
})

test('undo in a text box takes back typing and Ctrl+B in order', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  const box = frame.locator(`${canvas} [contenteditable="true"]`)
  // the text and the weight its first letter shows
  const shown = () =>
    box.evaluate((el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      const first = walker.nextNode()
      const weight = first?.parentElement ? getComputedStyle(first.parentElement).fontWeight : ''
      return `${el.textContent}|${weight}`
    })
  await page.keyboard.type('Hello')
  const plain = await shown()
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('Control+b')
  const styled = await shown()
  expect(styled).not.toBe(plain)
  await page.keyboard.press('End')
  await page.keyboard.type(' world')
  await page.keyboard.press('Control+z')
  await expect.poll(shown).toBe(styled)
  await page.keyboard.press('Control+z')
  await expect.poll(shown).toBe(plain)
  // redo replays the style command
  await page.keyboard.press('Control+y')
  await expect.poll(shown).toBe(styled)
})
