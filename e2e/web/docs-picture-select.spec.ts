// SPDX-License-Identifier: Apache-2.0
// Selecting pictures with the mouse (docs/spec/docs-picture-tab-ui.md): run pictures show
// the selection frame, a behind-text picture selects where no glyph is hit, and a right
// click selects the picture before its menu opens, so the menu's items are active.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { dropFile, editor, fallbackFileApis, repoRoot, saveDownload } from './helpers'
import { subEditorPicturesDocx } from '../../apps/docs/tests/helpers/sub-editor-pictures'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

async function open(page: Page, fixture: string): Promise<FrameLocator> {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(
    page,
    fixture,
    await readFile(resolve(repoRoot, 'fixtures/docs', fixture)),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const root = await editor(page, 'docs')
  await expect(root.locator('.editor-scroll .tiptap img[src^="data:image/"]').first()).toBeVisible()
  return root
}

const centre = async (el: Locator) => {
  await el.scrollIntoViewIfNeeded()
  const box = (await el.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

// a point on the picture that no glyph of the text above it covers, in page coordinates
const offGlyphPoint = async (img: Locator) => {
  await img.scrollIntoViewIfNeeded()
  const box = (await img.boundingBox())!
  const offset = await img.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const onGlyph = (x: number, y: number) => {
      const range = document.caretRangeFromPoint(x, y)
      const node = range?.startContainer
      if (!range || !(node instanceof Text)) return false
      const probe = document.createRange()
      probe.setStart(node, Math.max(0, range.startOffset - 1))
      probe.setEnd(node, Math.min(node.length, range.startOffset + 1))
      return [...probe.getClientRects()].some(
        (c) => x >= c.left && x <= c.right && y >= c.top && y <= c.bottom,
      )
    }
    for (let y = r.top + 4; y < r.bottom - 4; y += 3)
      for (let x = r.left + 4; x < r.right - 4; x += 5)
        if (!onGlyph(x, y) && !document.elementFromPoint(x, y)?.closest('img'))
          return { x: x - r.left, y: y - r.top }
    return null
  })
  return offset && { x: box.x + offset.x, y: box.y + offset.y }
}

// the picture's own node is the selected one (a run picture, or the block holding it)
const expectSelected = (picture: Locator) =>
  expect
    .poll(() =>
      picture.evaluate((el) => {
        const node = el.closest('.ProseMirror-selectednode')
        return !!node?.matches('img, .doc-inline-img-anchor, .doc-protected')
      }),
    )
    .toBe(true)

const menuItems = (root: FrameLocator) =>
  root
    .locator('.ctx-menu button[data-menu-id]')
    .evaluateAll((buttons) =>
      Object.fromEntries(
        buttons.map((b) => [
          (b as HTMLButtonElement).dataset.menuId,
          !(b as HTMLButtonElement).disabled,
        ]),
      ),
    )

test('Docs run pictures show a selection frame and a behind-text picture selects where no text is hit', async ({
  page,
}) => {
  const root = await open(page, '07-images-floating.docx')
  const square = root.locator('img.doc-inline-img--wrap-square-right')
  const at = await centre(square)
  await page.mouse.click(at.x, at.y)
  await expectSelected(square)
  await expect(square).toHaveCSS('outline-style', 'solid')

  const behind = root.locator('img.doc-inline-img--behind')
  await behind.scrollIntoViewIfNeeded()
  const point = await offGlyphPoint(behind)
  expect(point).not.toBeNull()
  await page.mouse.click(point!.x, point!.y)
  await expectSelected(behind)
  await expect(behind).toHaveCSS('outline-style', 'solid')
})

for (const fixture of ['06-images-inline.docx', '07-images-floating.docx'])
  test(`Docs right click on an unselected picture selects it and opens an active menu (${fixture})`, async ({
    page,
  }) => {
    const root = await open(page, fixture)
    const pictures =
      fixture === '06-images-inline.docx'
        ? [
            root.locator('.tiptap img.doc-protected-img').first(),
            root.locator('.tiptap p > img.doc-inline-img').first(),
          ]
        : [
            root.locator('img.doc-inline-img--wrap-square-right'),
            root.locator('img.doc-inline-img--behind'),
          ]
    for (const picture of pictures) {
      const behind = await picture.evaluate((el) => el.classList.contains('doc-inline-img--behind'))
      await picture.scrollIntoViewIfNeeded()
      const at = behind ? (await offGlyphPoint(picture))! : await centre(picture)
      await page.mouse.click(at.x, at.y, { button: 'right' })
      await expect(root.locator('.ctx-menu')).toBeVisible()
      await expectSelected(picture)
      // the menu answers that selection: the release of the right button changed nothing
      await page.waitForTimeout(300)
      const items = await menuItems(root)
      expect(items, JSON.stringify(items)).toMatchObject({
        viewImage: true,
        saveImage: true,
        cut: true,
        copy: true,
      })
      await page.keyboard.press('Escape')
      await expect(root.locator('.ctx-menu')).toHaveCount(0)
    }
  })

test('Docs right click inside a text selection keeps it', async ({ page }) => {
  const root = await open(page, '07-images-floating.docx')
  const paragraph = root.locator('.tiptap p', {
    hasText: 'Maintenance spending stayed within budget',
  })
  await paragraph.scrollIntoViewIfNeeded()
  await paragraph.dblclick({ position: { x: 40, y: 8 } })
  const selected = () => paragraph.evaluate(() => getSelection()?.toString() ?? '')
  const before = await selected()
  expect(before.trim().length).toBeGreaterThan(0)
  await paragraph.click({ position: { x: 40, y: 8 }, button: 'right' })
  await expect(root.locator('.ctx-menu')).toBeVisible()
  await page.waitForTimeout(300)
  expect(await selected()).toBe(before)
  const items = await menuItems(root)
  expect(items, JSON.stringify(items)).toMatchObject({ cut: true, copy: true })
})

test('Docs a run picture resizes with its handles and takes the Image Format tab', async ({
  page,
}) => {
  const root = await open(page, '07-images-floating.docx')
  const square = root.locator('img.doc-inline-img--wrap-square-right')
  const at = await centre(square)
  await page.mouse.click(at.x, at.y)
  const handles = root.locator('.doc-run-pic-frame:not([hidden]) .img-resize-handle')
  await expect(handles).toHaveCount(8)
  const tab = root.getByTestId('docs-picture-format')
  await expect(tab.locator('[data-command="picture.ribbonRotateRight"]')).toBeEnabled()
  await expect(tab.locator('[data-command="picture.align-center"]')).toBeEnabled()
  const before = (await square.boundingBox())!
  const corner = (await root.locator('.doc-run-pic-frame .img-resize-handle-sw').boundingBox())!
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2)
  await page.mouse.down()
  await page.mouse.move(corner.x - 60, corner.y + 40, { steps: 5 })
  await page.mouse.up()
  await expect
    .poll(async () => (await square.boundingBox())!.width)
    .toBeGreaterThan(before.width + 20)
  await expectSelected(square)
  await tab.locator('[data-command="picture.ribbonRotateRight"]').click()
  await expect(square).toHaveAttribute('style', /rotate\(90deg\)/)
  // one undo step each: the rotation, then the resize
  await page.keyboard.press('ControlOrMeta+z')
  await expect(square).not.toHaveAttribute('style', /rotate/)
  await page.keyboard.press('ControlOrMeta+z')
  await expect
    .poll(async () => Math.round((await square.boundingBox())!.width))
    .toBe(Math.round(before.width))
})

test('Docs a floating picture drags to a new place that saves and reopens there, and undo puts it back', async ({
  page,
}, testInfo) => {
  const root = await open(page, '07-images-floating.docx')
  const paper = async () => (await root.locator('.page-wrap').first().boundingBox())!
  // the picture's place on the paper
  const placeOf = async (picture: Locator) => {
    const [box, sheet] = [(await picture.boundingBox())!, await paper()]
    return { x: box.x - sheet.x, y: box.y - sheet.y }
  }
  const square = root.locator('img.doc-inline-img--wrap-square-right')
  const at = await centre(square)
  await page.mouse.click(at.x, at.y)
  const start = await placeOf(square)
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x - 120, at.y + 30, { steps: 6 })
  await page.mouse.up()
  const picture = root.locator('img[data-inline-image][src]').first()
  await expect
    .poll(async () => Math.round((await placeOf(picture)).x))
    .toBe(Math.round(start.x - 120))
  const moved = await placeOf(picture)
  expect(Math.abs(moved.y - (start.y + 30))).toBeLessThan(3)
  // Alt+arrow: one pixel
  await page.keyboard.press('Alt+ArrowRight')
  await expect
    .poll(async () => Math.round((await placeOf(picture)).x))
    .toBe(Math.round(moved.x + 1))
  const { bytes } = await saveDownload(page, testInfo, 'Moved.docx', 'docx')
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => Math.round((await placeOf(picture)).x)).toBe(Math.round(start.x))
  await dropFile(page, 'Moved.docx', bytes, DOCX)
  const reopened = await editor(page, 'docs')
  const again = reopened.locator('img[data-inline-image][src]').first()
  await again.scrollIntoViewIfNeeded()
  const sheet = (await reopened.locator('.page-wrap').first().boundingBox())!
  const box = (await again.boundingBox())!
  expect(Math.abs(box.x - sheet.x - (moved.x + 1))).toBeLessThan(2)
  expect(Math.abs(box.y - sheet.y - moved.y)).toBeLessThan(3)
})

test('Docs Align Left and Center place a floating run picture in its paragraph, and it saves and reopens there', async ({
  page,
}, testInfo) => {
  const root = await open(page, '07-images-floating.docx')
  const square = root.locator('img.doc-inline-img--wrap-square-right')
  const at = await centre(square)
  await page.mouse.click(at.x, at.y)
  const tab = root.getByTestId('docs-picture-format')
  const button = (value: string) => tab.locator(`[data-command="picture.align-${value}"]`)
  await expect(button('right')).toHaveAttribute('aria-pressed', 'true')
  // the picture's left edge from its paragraph's
  const inset = (img: Locator) =>
    img.evaluate((el) => {
      const para = el.closest('p')!.getBoundingClientRect()
      const box = el.getBoundingClientRect()
      return {
        left: box.left - para.left,
        centre: box.left + box.width / 2 - para.left - para.width / 2,
      }
    })
  // the wrap side follows the picture's place, so the wrap class changes as it moves
  const picture = root.locator('img[data-inline-image][src]').first()
  await button('left').click()
  await expect.poll(async () => Math.round((await inset(picture)).left)).toBe(0)
  await expect(button('left')).toHaveAttribute('aria-pressed', 'true')
  await button('center').click()
  await expect.poll(async () => Math.round((await inset(picture)).centre)).toBe(0)
  await expect(button('center')).toHaveAttribute('aria-pressed', 'true')
  const { bytes } = await saveDownload(page, testInfo, 'Aligned.docx', 'docx')
  await dropFile(page, 'Aligned.docx', bytes, DOCX)
  const reopened = await editor(page, 'docs')
  const again = reopened.locator('img[data-inline-image][src]').first()
  await again.scrollIntoViewIfNeeded()
  expect(Math.abs((await inset(again)).centre)).toBeLessThan(2)
})

test('a top-and-bottom picture at the start of a paragraph sits where Word puts it', async ({
  page,
}) => {
  const root = await open(page, '07-images-floating.docx')
  const chart = root.locator('img.doc-inline-img--wrap-topBottom')
  await chart.scrollIntoViewIfNeeded()
  // Word's PDF (Word LTSC): the chart's top is 20.8 pt below the top of the heading's glyphs
  const gap = await chart.evaluate((el) => {
    const heading = [...document.querySelectorAll('.tiptap p')].find((p) =>
      p.textContent?.startsWith('Top and bottom wrap'),
    )!
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    range.setStart(walker.nextNode()!, 0)
    range.setEnd(range.startContainer, 1)
    const ptPerPx = 595.3 / document.querySelector('.page-wrap')!.getBoundingClientRect().width
    return (el.getBoundingClientRect().top - range.getBoundingClientRect().top) * ptPerPx
  })
  expect(gap).toBeGreaterThan(18.8)
  expect(gap).toBeLessThan(22.8)
})

// a header's or a text box's picture is resized in that strip's or box's own editor
async function resizeIn(page: Page, root: FrameLocator, scope: Locator) {
  const picture = scope.locator('img.doc-inline-img')
  const at = await centre(picture)
  await page.mouse.click(at.x, at.y)
  const corner = scope.locator('.doc-run-pic-frame:not([hidden]) .img-resize-handle-se')
  await expect(scope.locator('.doc-run-pic-frame:not([hidden]) .img-resize-handle')).toHaveCount(8)
  // the Image Format tab acts on it; new picture bytes stay with body pictures
  const tab = root.getByTestId('docs-picture-format')
  await expect(tab.locator('[data-command="picture.ribbonRotateRight"]')).toBeEnabled()
  await expect(tab.locator('[data-command="picture.ribbonReplacePicture"]')).toBeDisabled()
  const before = (await picture.boundingBox())!
  const handle = (await corner.boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x + 60, handle.y + 30, { steps: 5 })
  await page.mouse.up()
  await expect
    .poll(async () => (await picture.boundingBox())!.width)
    .toBeGreaterThan(before.width + 20)
  return (await picture.boundingBox())!.width
}

test('Docs a picture in a header and in a text box resizes with its handles, saves and reopens at its new size', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Sub pictures.docx', Buffer.from(await subEditorPicturesDocx()), DOCX)
  const root = await editor(page, 'docs')
  const header = root.locator('.page-wrap .page-hf-header').first()
  await header.dblclick()
  await expect(header.locator('.page-hf-editor img.doc-inline-img')).toBeVisible()
  const headerWidth = await resizeIn(page, root, header)
  await page.keyboard.press('Escape')
  await expect(root.locator('.page-hf-editor')).toHaveCount(0)
  const box = root.locator('.editor-scroll .doc-textbox').first()
  await box.dblclick()
  const boxWidth = await resizeIn(page, root, box)
  const { bytes } = await saveDownload(page, testInfo, 'Sub pictures.docx', 'docx')
  await dropFile(page, 'Sub pictures saved.docx', bytes, DOCX)
  const reopened = await editor(page, 'docs')
  const offBy = async (picture: Locator, width: number) => {
    await picture.scrollIntoViewIfNeeded()
    return Math.abs((await picture.boundingBox())!.width - width)
  }
  await expect
    .poll(() => offBy(reopened.locator('.page-wrap .page-hf-header img').first(), headerWidth))
    .toBeLessThan(1.5)
  await expect
    .poll(() => offBy(reopened.locator('.editor-scroll .doc-textbox img').first(), boxWidth))
    .toBeLessThan(1.5)
})
