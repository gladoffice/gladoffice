// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

async function startLanguage(page: Page, lang: string) {
  await fallbackFileApis(page)
  await page.addInitScript((value) => localStorage.setItem('gladoffice.ui.language', value), lang)
}

async function switchToRussian(page: Page) {
  await page.locator('#language-button').click()
  // the bar's list; the narrow Menu holds the same list (docs/spec/shell.md, Narrow bar)
  await page.locator('.language-menu [role="menuitemradio"][lang="ru-RU"]').click()
}

test('artboard shortcuts wrap translated labels and key caps without horizontal scrolling', async ({
  page,
}) => {
  test.slow()
  await startLanguage(page, 'ru')
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport)
    for (const kind of ['slides', 'design', 'website'] as const) {
      await page.goto(`/new/${kind}`)
      const frame = await editor(page, kind === 'website' ? 'design' : kind)
      await expect(frame.locator('html')).toHaveAttribute('lang', 'ru-RU')
      await frame.locator('body').evaluate(() => {
        window.focus()
        document.body.tabIndex = -1
        document.body.focus()
      })
      await page.keyboard.press('?')
      const dialog = frame.getByRole('dialog')
      await expect(dialog).toBeVisible()
      const overflow = await dialog.evaluate((element) => {
        const bounds = element.getBoundingClientRect()
        return {
          horizontal: element.scrollWidth - element.clientWidth,
          outside: [...element.querySelectorAll('dt, kbd')].filter((node) => {
            const box = node.getBoundingClientRect()
            return box.left < bounds.left || box.right > bounds.right
          }).length,
        }
      })
      expect(overflow, `${kind} at ${viewport.width}px`).toEqual({ horizontal: 0, outside: 0 })
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
    }
  }
})

test('Docs style cards expose their full translated names on hover', async ({ page }) => {
  await startLanguage(page, 'fr')
  await page.goto('/new/doc')
  const frame = await editor(page, 'docs')
  const card = frame.locator('.style-gallery .style-card[data-style-id="NoSpacing"]')
  const label = card.locator('.style-card-label')
  let previousName = ''
  for (const lang of ['fr-FR', 'ru-RU']) {
    await expect(frame.locator('html')).toHaveAttribute('lang', lang)
    await expect(label).not.toHaveText(previousName)
    await card.hover()
    const fullName = (await label.innerText()).trim()
    await expect(card).toHaveAttribute('title', fullName)
    await expect(label).toHaveCSS('text-overflow', 'ellipsis')
    previousName = fullName
    if (lang === 'fr-FR') await switchToRussian(page)
  }
})

test('Music lowest-note labels expose their full translated names on hover', async ({ page }) => {
  await startLanguage(page, 'fr')
  await page.goto('/new/music')
  const music = await editor(page, 'music')
  // the Register field is behind each row's Track settings (Tracks in the panel › Mixer rows)
  const more = music.locator('.music-track .music-track-more')
  await expect(more.first()).toBeVisible()
  for (const button of await more.all()) await button.click()
  const label = music
    .locator('.music-field')
    .filter({ has: page.locator('input[type="number"][min="12"][max="100"]') })
    .first()
    .locator('span')
  let previousName = ''
  for (const lang of ['fr-FR', 'ru-RU']) {
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await expect(label).not.toHaveText(previousName)
    await label.hover()
    const fullName = (await label.innerText()).trim()
    await expect(label).toHaveAttribute('title', fullName)
    previousName = fullName
    if (lang === 'fr-FR') await switchToRussian(page)
  }
})
