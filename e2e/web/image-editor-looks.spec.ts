// SPDX-License-Identifier: Apache-2.0
// Filter › Looks… (docs/spec/image-editor.md, Looks › The dialog): the thumbnails come, a
// chosen look previews on the canvas, Amount 0 shows the picture as it was, OK is one undo
// step, Cancel restores; the arrows move through the looks; on a phone it is a bottom sheet.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, JAR_PHOTO, openFile } from './helpers'

test.slow()

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** a sum over the whole canvas, to tell one picture from another */
function signature(canvas: Locator): Promise<number> {
  return canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    let sum = 0
    for (let i = 0; i < d.length; i += 4) sum += d[i]! + 3 * d[i + 1]! + 7 * d[i + 2]!
    return sum
  })
}

async function openPicture(page: Page) {
  await page.goto('/#/new/image')
  await editor(page, 'image')
  await openFile(page, JAR_PHOTO)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('jar')
  const root = await editor(page, 'image')
  await expect(root.locator('.pe-status')).toContainText('512 × 512')
  // drawn, not only named
  await expect.poll(() => signature(root.locator('[data-pe-canvas]'))).toBeGreaterThan(0)
  return root
}

async function newPicture(page: Page) {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  await expect(root.locator('[data-pe-canvas]')).toBeVisible()
  return root
}

async function openLooks(root: Locator) {
  await root.locator('[data-pe-filter-menu]').click()
  const row = root.locator('[data-pe-command-looks]')
  await expect(row).toHaveText(/Looks…/)
  await expect(row).toHaveAttribute('data-command', 'image.filter.looks')
  await row.click()
  const list = root.locator('[data-pe-dialog] [data-pe-looks]')
  await expect(list).toBeVisible()
  return list
}

test('looks: thumbnails come, a look previews, Amount 0 is the original, OK is one undo step', async ({
  page,
}) => {
  const root = await openPicture(page)
  const canvas = root.locator('[data-pe-canvas]')
  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button')).toHaveText(['Open'])
  const before = await signature(canvas)

  const list = await openLooks(root)
  const options = list.getByRole('option')
  expect(await options.count()).toBeGreaterThan(10)
  // every look's thumbnail is made, one after another, in the filter worker
  await expect(list.locator('[role="option"][aria-busy="true"]')).toHaveCount(0)
  await expect(options.first().locator('canvas')).not.toHaveAttribute('width', '1')
  // a screen reader hears the look's name
  await expect(list.getByRole('option', { name: 'Sepia' })).toBeVisible()

  await list.getByRole('option', { name: 'Sepia' }).click()
  await expect(list.getByRole('option', { name: 'Sepia' })).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => signature(canvas)).not.toBe(before)
  await expect(history.getByRole('button')).toHaveText(['Open'])

  const amount = root.locator('[data-pe-dialog] [data-pe-look-amount]')
  await expect(amount).toHaveValue('100')
  await amount.fill('0')
  await amount.press('Tab')
  await expect.poll(() => signature(canvas)).toBe(before)
  await amount.fill('100')
  await amount.press('Tab')
  await expect.poll(() => signature(canvas)).not.toBe(before)

  await root.locator('[data-pe-dialog] [data-pe-adjust-ok]').click()
  await expect(root.locator('[data-pe-dialog]')).toHaveCount(0)
  await expect(history.getByRole('button')).toHaveText(['Open', 'Looks'])
  const after = await signature(canvas)
  expect(after).not.toBe(before)
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => signature(canvas)).toBe(before)
})

test('looks: a look saved under a name is there after a reload, and is deleted', async ({
  page,
}) => {
  let root = await openPicture(page)
  let list = await openLooks(root)
  await list.getByRole('option', { name: 'Sepia' }).click()
  const amount = root.locator('[data-pe-dialog] [data-pe-look-amount]')
  await amount.fill('60')
  await amount.press('Tab')
  await root.locator('[data-pe-look-save]').click()
  const name = root.locator('[data-pe-look-name]')
  await expect(name).toBeFocused()
  await name.fill('Old postcard')
  await name.press('Enter')
  await expect(list.getByRole('option').first()).toHaveText('Old postcard')
  await expect(list.getByRole('option').first()).toHaveAttribute('aria-selected', 'true')

  await page.reload()
  root = await openPicture(page)
  list = await openLooks(root)
  const mine = list.getByRole('option', { name: 'Old postcard' })
  await mine.click()
  await expect(root.locator('[data-pe-dialog] [data-pe-look-amount]')).toHaveValue('60')
  await root.locator('[data-pe-look-delete]').click()
  await expect(mine).toHaveCount(0)
  await root.locator('[data-pe-look-undo-delete]').click()
  await expect(mine).toHaveAttribute('aria-selected', 'true')
})

test('looks: Cancel restores the picture, the arrows move through the looks, Enter applies', async ({
  page,
}) => {
  const root = await openPicture(page)
  const canvas = root.locator('[data-pe-canvas]')
  const history = root.locator('[data-pe-panel="history"]')
  const before = await signature(canvas)

  // the locator finds each new dialog's looks
  const options = (await openLooks(root)).getByRole('option')
  await options.first().click()
  await expect.poll(() => signature(canvas)).not.toBe(before)
  await root.locator('[data-pe-dialog]').getByRole('button', { name: 'Cancel' }).click()
  await expect(root.locator('[data-pe-dialog]')).toHaveCount(0)
  await expect.poll(() => signature(canvas)).toBe(before)
  await expect(history.getByRole('button')).toHaveText(['Open'])

  // the keys: the arrows move the choice (and its preview), Escape cancels
  await openLooks(root)
  await options.first().click()
  await expect(options.first()).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(options.nth(1)).toBeFocused()
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(options.first()).toHaveAttribute('aria-selected', 'false')
  await page.keyboard.press('ArrowDown')
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'false')
  await page.keyboard.press('Escape')
  await expect(root.locator('[data-pe-dialog]')).toHaveCount(0)
  await expect.poll(() => signature(canvas)).toBe(before)

  // Enter is OK
  await openLooks(root)
  await options.nth(2).click()
  await page.keyboard.press('Enter')
  await expect(root.locator('[data-pe-dialog]')).toHaveCount(0)
  await expect(history.getByRole('button')).toHaveText(['Open', 'Looks'])
})

test('looks: on a phone the dialog is a bottom sheet with one strip of looks', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const root = await openPicture(page)
  const list = await openLooks(root)
  const sheet = (await root.locator('[data-pe-dialog]').boundingBox())!
  const view = page.viewportSize()!
  expect(sheet.width).toBeGreaterThan(view.width * 0.8)
  expect(sheet.y + sheet.height).toBeGreaterThan(view.height - 120)
  // one row: the first and the last look on the same line, the strip scrolls across
  const first = (await list.getByRole('option').first().boundingBox())!
  const last = list.getByRole('option').last()
  await last.scrollIntoViewIfNeeded()
  const end = (await last.boundingBox())!
  expect(Math.abs(end.y - first.y)).toBeLessThan(4)
  expect(await list.evaluate((n) => n.scrollWidth > n.clientWidth)).toBe(true)
  await expect(root.locator('[data-pe-dialog] [data-pe-adjust-ok]')).toBeInViewport()
})

test('looks: in a right-to-left language ArrowLeft goes to the next look', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gladoffice.ui.language', 'ar'))
  // a new picture: opening a file goes through English names
  const root = await newPicture(page)
  await root.locator('[data-pe-filter-menu]').click()
  await root.locator('[data-pe-command-looks]').click()
  const list = root.locator('[data-pe-dialog] [data-pe-looks]')
  await expect(list).toHaveCSS('direction', 'rtl')
  const options = list.getByRole('option')
  // the first look has the focus when the dialog opens
  await expect(options.first()).toBeFocused()
  // the second tile sits left of the first, and ArrowLeft goes to it
  const first = (await options.first().boundingBox())!
  const second = (await options.nth(1).boundingBox())!
  expect(second.x).toBeLessThan(first.x)
  await page.keyboard.press('ArrowLeft')
  await expect(options.nth(1)).toBeFocused()
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowRight')
  await expect(options.first()).toBeFocused()
})

for (const language of ['en', 'de'])
  test(`looks: every caption shows its whole name on up to two lines, the rows aligned (${language})`, async ({
    page,
  }) => {
    await page.addInitScript(
      (code) => localStorage.setItem('gladoffice.ui.language', code),
      language,
    )
    const root = await newPicture(page)
    await root.locator('[data-pe-filter-menu]').click()
    await root.locator('[data-pe-command-looks]').click()
    const list = root.locator('[data-pe-dialog] [data-pe-looks]')
    await expect(list).toBeVisible()
    await expect(list.locator('[data-pe-look="highContrastBw"] span')).not.toBeEmpty()
    const captions = await list.locator('[role="option"] span').evaluateAll((spans) =>
      spans.map((s) => {
        const style = getComputedStyle(s)
        return {
          text: s.textContent,
          cut: s.scrollHeight > s.clientHeight + 1 || s.scrollWidth > s.clientWidth + 1,
          lines: Math.round(s.scrollHeight / parseFloat(style.lineHeight)),
          ellipsis: style.textOverflow === 'ellipsis',
        }
      }),
    )
    for (const caption of captions) {
      expect(caption, caption.text ?? '').toMatchObject({ cut: false, ellipsis: false })
      expect(caption.lines, caption.text ?? '').toBeLessThanOrEqual(2)
    }
    // a tile of one line and one of two are as high, so each row lines up
    const heights = await list
      .locator('[role="option"]')
      .evaluateAll((tiles) => tiles.map((t) => Math.round(t.getBoundingClientRect().height)))
    expect(new Set(heights).size).toBe(1)
  })
