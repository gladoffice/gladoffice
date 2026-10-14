// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, dropFile } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('each create card names its file types, and the template editors count their templates', async ({
  page,
}) => {
  await page.goto('/')
  const card = (id: string) => page.locator(`.create-card[data-kind="${id}"]`)
  await expect(card('docs').locator('.card-formats')).toHaveText('.docx .doc .odt')
  await expect(card('code').locator('.card-formats')).toHaveText('.md .txt .html')
  await expect(page.locator('.create-card .card-formats')).toHaveCount(7)
  for (const id of ['slides', 'design', 'web'])
    await expect(card(id).locator('.card-templates')).toHaveText(/^[\d,]+ templates$/)
  await expect(page.locator('.create-card .card-templates')).toHaveCount(3)
})

test('home is an immediately useful suite without accounts or external requests', async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin
  const external: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== origin && !request.url().startsWith('data:'))
      external.push(request.url())
  })
  await page.goto('/')
  await expect(
    page.getByRole('heading', {
      name: 'Free Office directly in your browser, no account, no tracking.',
    }),
  ).toBeVisible()
  for (const name of ['New Doc', 'New Sheet', 'New Slides', 'New PDF', 'New Text'])
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open file', exact: false })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Recent files' })).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(external).toEqual([])
  // The paint timing entry is queued shortly after the frame is presented.
  await expect
    .poll(() => page.evaluate(() => performance.getEntriesByName('first-contentful-paint').length))
    .toBeGreaterThan(0)
  const paints = await page.evaluate(() => ({
    fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0,
    wasm: performance
      .getEntriesByType('resource')
      .filter((entry) => entry.name.includes('.wasm'))
      .map((entry) => entry.startTime),
  }))
  expect(paints.fcp).toBeGreaterThan(0)
  expect(paints.wasm.every((start) => start > paints.fcp)).toBe(true)
})

test('mobile home fits the viewport and keeps every editor reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'New Doc', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'New Text', exact: true }).scrollIntoViewIfNeeded()
  await expect(page.getByRole('button', { name: 'New Text', exact: true })).toBeInViewport()
})

test('drag and drop, recent reopen, persistent tabs, and dirty close cancel', async ({ page }) => {
  await page.goto('/')
  await dropFile(
    page,
    'work.md',
    Buffer.from('# Working note\n\nOriginal text.\n'),
    'text/markdown',
  )
  const frame = await editor(page, 'code')
  const text = frame.locator('.cm-content').first()
  await expect(text).toContainText('Working note')
  // An in-page editor shares the page's theme.
  await page.getByRole('button', { name: 'Theme: light', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await text.locator('.cm-line').last().click()
  await expect(text).toBeFocused()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' Unsaved browser edit')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await page.getByRole('button', { name: 'New Doc', exact: true }).click()
  await editor(page, 'docs')
  await page.getByRole('tab').filter({ hasText: 'work.md' }).click()
  await expect(text).toContainText('Unsaved browser edit')
  await page.locator('.tab[aria-selected="true"] .tab-close').click()
  await expect(page.getByRole('dialog').filter({ hasText: 'Save your changes?' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(text).toContainText('Unsaved browser edit')
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await page
    .getByRole('button')
    .filter({ has: page.locator('.recent-file-name', { hasText: 'work.md' }) })
    .click()
  await expect(page.locator('.editor-page[data-editor-kind="code"]')).toHaveCount(1)
  await expect(text).toContainText('Unsaved browser edit')
})

test('unsupported drops are reported without opening an empty editor', async ({ page }) => {
  await page.goto('/')
  await dropFile(page, 'archive.zip', Buffer.from([0x50, 0x4b]), 'application/zip')
  await expect(page.getByRole('alert')).toContainText('not a supported file type')
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('settings stay local and AI settings require explicit intent', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Theme: light', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'AI settings', exact: true }).click()
  await expect(page.locator('#ai-dialog')).toBeVisible()
  await expect(page.locator('#ai-panel')).not.toContainText('could not load')
  await page.getByRole('button', { name: 'Close AI settings' }).click()
  await expect(page.locator('#ai-dialog')).not.toBeVisible()
})
