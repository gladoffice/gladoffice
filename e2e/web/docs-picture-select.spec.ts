// SPDX-License-Identifier: Apache-2.0
// Selecting pictures with the mouse (docs/spec/docs-picture-tab-ui.md): run pictures show
// the selection frame, a behind-text picture selects where no glyph is hit, and a right
// click selects the picture before its menu opens, so the menu's items are active.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { dropFile, editor, fallbackFileApis, repoRoot } from './helpers'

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
