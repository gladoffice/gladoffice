import { expect, test } from '@playwright/test'

test('home → templates → search → open a template in the editor', async ({ page }) => {
  // 1) home renders
  await page.goto('/')
  await expect(page.getByText('Artboard').first()).toBeVisible()

  // 2) the templates page lists the catalog
  await page.goto('/#/templates')
  const search = page.getByPlaceholder(/search by name/i)
  await expect(search).toBeVisible()
  const cards = page.getByTestId('template-card')
  const allCount = await cards.count()
  expect(allCount).toBeGreaterThan(100)

  // 3) search narrows the list
  await search.fill('resume')
  await expect.poll(() => cards.count()).toBeLessThan(allCount)
  expect(await cards.count()).toBeGreaterThan(0)

  // 4) opening a template routes into the editor and the shell loads
  await cards.first().click()
  await expect(page).toHaveURL(/#\/editor\//)
  await expect(page.getByText('Artboard').first()).toBeVisible({ timeout: 15_000 })
})
