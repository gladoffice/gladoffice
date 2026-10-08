import { expect, test } from '@playwright/test'

test('home → templates → search → preview → open a template in the editor', async ({ page }) => {
  // 1) home renders
  await page.goto('/')
  await expect(page.getByText('Artboard').first()).toBeVisible()

  // 2) the templates page counts the whole catalog and renders the first page of cards
  await page.goto('/#/templates')
  const search = page.getByPlaceholder(/search by name/i)
  await expect(search).toBeVisible()
  const count = page.getByText(/^\d+ templates?$/)
  const total = Number((await count.textContent())!.split(' ')[0])
  expect(total).toBeGreaterThan(100)
  const cards = page.getByTestId('template-card')
  await expect.poll(() => cards.count()).toBeGreaterThan(0)

  // 3) search narrows the list
  await search.fill('resume')
  // the first search loads the search index chunk (slow on a cold dev server)
  await expect
    .poll(async () => Number((await count.textContent())!.split(' ')[0]), { timeout: 15_000 })
    .toBeLessThan(total)
  expect(await cards.count()).toBeGreaterThan(0)

  // 4) the preview button previews; clicking the card itself opens the editor
  await cards.first().hover()
  await cards.first().getByRole('button', { name: 'Preview' }).click()
  await expect(page.getByRole('button', { name: 'Use this template' })).toBeEnabled({
    timeout: 15_000,
  })
  await page.keyboard.press('Escape')
  await cards.first().click()
  await expect(page).toHaveURL(/#\/editor\//)
  await expect(page.getByText('Artboard').first()).toBeVisible({ timeout: 15_000 })

  // 5) the command palette and the keyboard cheat sheet are one key away
  await page.locator('.oab-viewport').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+k')
  await expect(page.getByPlaceholder(/type a command/i)).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('?')
  await expect(page.getByRole('heading', { name: 'Keyboard shortcuts' })).toBeVisible()
})

test('my designs lists what was created and backs it up', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start designing' }).click()
  await expect(page).toHaveURL(/#\/editor\//)
  await page.goto('/#/designs')
  await expect(page.getByRole('heading', { name: 'My designs' })).toBeVisible()
  await expect(page.getByText('Untitled design').first()).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Back up all' }).click()
  expect((await download).suggestedFilename()).toMatch(/^artboard-backup-.*\.json$/)
})

test('a template with artwork opens with self-contained images', async ({ page }) => {
  // the first visit compiles the gallery and inlines ~1 MB of artwork; give it room
  test.setTimeout(90_000)
  await page.goto('/#/templates/presentation?q=tidal')
  const card = page.getByTestId('template-card').first()
  await expect(card.locator('img').first()).toBeVisible({ timeout: 15_000 })
  await card.click()
  await expect(page).toHaveURL(/#\/editor\//, { timeout: 30_000 })
  const img = page.locator('.oab-viewport img').first()
  await expect(img).toBeVisible({ timeout: 30_000 })
  expect(await img.getAttribute('src')).toMatch(/^data:image\//)
})
