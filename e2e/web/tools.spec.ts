// SPDX-License-Identifier: Apache-2.0
// The Tools page, its tools and its shortcuts into the editors (docs/spec/tools.md).
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, repoRoot } from './helpers'

const tools = {
  calculator: 'Calculator',
  qr: 'QR code',
  zones: 'Time zones',
  timer: 'Timer',
  dates: 'Dates',
  units: 'Units',
  text: 'Text',
}
const fixture = (name: string) => resolve(repoRoot, name)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test("Home's Tools card opens the page, and the way back leads Home", async ({ page }) => {
  await page.goto('/')
  const card = page.locator('.create-card.tools')
  await expect(card).toHaveAttribute('href', '#/tools')
  await card.click()
  await expect(page).toHaveURL(/#\/tools$/)
  await expect(page.getByRole('heading', { name: 'Tools', level: 1 })).toBeVisible()
  await expect(page).toHaveTitle(/^Tools/)
  await page.locator('[data-tools]').getByRole('link', { name: 'Back to Home' }).click()
  await expect(card).toBeVisible()
})

for (const [id, name] of Object.entries(tools))
  test(`${name} opens from its tile and from its address`, async ({ page }) => {
    await page.goto('/#/tools')
    const tile = page.locator(`[data-tile="${id}"]`)
    await tile.click()
    await expect(page).toHaveURL(new RegExp(`#/tools/${id}(\\?|$)`))
    const heading = page.getByRole('heading', { name, level: 1 })
    // the tool itself, which loads after its frame
    const body = page.locator(`[data-tool="${id}"] > h1 + :not(.tool-failure)`)
    await expect(body).toBeVisible()
    // the calculator takes the focus to its line once it is there, to type at once
    const line = page.getByRole('textbox', { name: 'Calculation' })
    await expect(id === 'calculator' ? line : heading).toBeFocused()
    await page.locator('.tool-back').click()
    await expect(tile).toBeFocused()
    await page.goto(`/?again#/tools/${id}`)
    await expect(heading).toBeVisible()
    await expect(body).toBeVisible()
  })

test("files dropped on the Tools page are in Batch convert's list", async ({ page }) => {
  await page.goto('/#/tools')
  // beside the tiles too, on a wide screen
  const area = page.locator('.tools-page')
  await expect(page.locator('[data-tools]')).toBeVisible()
  const data = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['one'], 'notes.txt', { type: 'text/plain' }))
    return transfer
  })
  await area.dispatchEvent('drop', { dataTransfer: data })
  await expect(page).toHaveURL(/#\/convert$/)
  await expect(page.locator('.convert-page')).toContainText('notes.txt')
})

test('Merge PDFs opens one PDF of the picked files', async ({ page }) => {
  await page.goto('/#/tools')
  const chooser = page.waitForEvent('filechooser')
  await page.locator('[data-tile="merge-pdf"]').click()
  const folder = 'apps/pdf/tests/fixtures/stirling'
  await (
    await chooser
  ).setFiles([fixture(`${folder}/paragraph-sample.pdf`), fixture(`${folder}/rotated-pages.pdf`)])
  const pdf = await editor(page, 'pdf')
  await expect(pdf.getByTestId('page-count')).toContainText('5', { timeout: 60_000 })
})

test('Remove background opens the picture with its background tool', async ({ page }) => {
  await page.goto('/#/tools')
  const chooser = page.waitForEvent('filechooser')
  await page.locator('[data-tile="remove-background"]').click()
  await (await chooser).setFiles(fixture('e2e/fixtures/photo/jar.webp'))
  const image = await editor(page, 'image')
  await expect(image.getByRole('dialog', { name: 'Remove background' })).toBeVisible({
    timeout: 60_000,
  })
})
