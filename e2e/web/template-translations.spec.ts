// SPDX-License-Identifier: Apache-2.0
// docs/spec/template-semantics.md, Translations: a template's text shows in the
// reader's language, in the gallery's thumbnails and in the design it opens as.
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fallbackFileApis, repoRoot } from './helpers'

const id = 'poster-atlas-two-tone-weather-g3285'
const root = join(repoRoot, 'packages', 'templates')
const template = JSON.parse(readFileSync(join(root, 'templates', `${id}.json`), 'utf8')) as {
  name: string
  i18n: { fr: { name: string } }
}
const french = JSON.parse(readFileSync(join(root, 'translations', 'fr', `${id}.json`), 'utf8')) as {
  texts: Record<string, string>
}
// a body text (no capitals transform), its first words
const body = french.texts['p1/e113']!.replace(/\s+/g, ' ').split(' ').slice(0, 3).join(' ')

async function galleryCard(page: Page, name: string) {
  await page.locator('.templates-section').locator('[data-see-all]').click()
  const gallery = page.locator('#template-gallery')
  await expect(gallery).toBeVisible()
  await gallery.locator('input').first().fill('Atlas')
  const card = gallery.locator(`[data-testid="template-card"][title^="${name} — "]`)
  await expect(card).toBeVisible({ timeout: 30_000 })
  await card.scrollIntoViewIfNeeded()
  return card
}

test.describe('a French reader', () => {
  test.use({ locale: 'fr-FR' })

  test('translated thumbnails, and a template opens in the reader’s language', async ({ page }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr-FR')
    const card = await galleryCard(page, template.i18n.fr.name)
    // the live render of page 1 draws the French text
    await expect(card.locator('[data-el-type="text"]').first()).toBeAttached({ timeout: 30_000 })
    await expect(card).toContainText(body, { timeout: 30_000 })
    // the card opens its preview; Enter there is Use this template
    await card.click()
    await expect(page.locator('.template-preview')).toContainText(body, { timeout: 30_000 })
    await page.keyboard.press('Enter')
    const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
    await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
      timeout: 30_000,
    })
    // the canvas only: the editor's template panel previews other layouts with this text
    await expect(
      frame.locator('.artboard-page-shell [data-el-type="text"]').filter({ hasText: body }),
    ).toHaveCount(1, { timeout: 30_000 })
    // the document is named the interface's "Untitled …" of its kind, never after the template
    // (shell.md, Names never come from a template)
    await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toContainText(
      'Design sans titre',
    )
  })
})

test.describe('a Traditional Chinese reader', () => {
  test.use({ locale: 'zh-TW' })

  // Every Japanese template has a zh translation now (2026-10-15); a Japanese template
  // without one (unit: `Japanese originals never generate zh-TW without a zh translation`)
  // keeps its original text.
  test('a Traditional Chinese reader sees a Japanese template in its converted zh translation', async ({
    page,
  }) => {
    const japaneseId = 'logo-local1000-dental-clinic-gritty-textured-g20690'
    const japanese = JSON.parse(readFileSync(join(root, 'templates', `${japaneseId}.json`), 'utf8'))
    const zh = JSON.parse(
      readFileSync(join(root, 'translations', 'zh', `${japaneseId}.json`), 'utf8'),
    ) as { texts: Record<string, string> }
    const [key, simplified] = Object.entries(zh.texts)[0]!
    const original = japanese.pages[0].elements.find(
      (el: { id: string }) => el.id === key.split('/')[1],
    )
    const { toTraditional } = await import('../../tools/zh-tw.mjs')
    const toTw = (text: string) => toTraditional(text, 'packages/templates/translations/zh')
    const traditional = toTw(simplified)
    expect(traditional).not.toBe(original.text)
    await fallbackFileApis(page)
    await page.goto(`/#/templates/${japaneseId}`)
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-TW')
    // the name comes from the template's zh name, converted too
    const preview = page.getByRole('dialog', { name: toTw(japanese.i18n.zh.name) })
    await expect(preview.locator(`[data-el-id="${original.id}"]`)).toHaveText(traditional, {
      timeout: 120_000,
    })
    await page.keyboard.press('Enter')
    const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
    await expect(
      frame.locator('.artboard-page-shell [data-el-type="text"]').filter({ hasText: traditional }),
    ).toHaveCount(1, { timeout: 30_000 })
  })
})

test('a template without a translation for the reader opens in its own language', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const card = await galleryCard(page, template.name)
  await expect(card).toContainText('Forty portraits', { timeout: 30_000 })
  await expect(card).not.toContainText(body)
})
