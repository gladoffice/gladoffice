// SPDX-License-Identifier: Apache-2.0
// The template library's category groups and the Home template counts that open them
// (docs/spec/shell.md, Category groups and Library count buttons).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeSummary } from '@gladoffice/templates/summary-core'
import { expect, test } from '@playwright/test'
import { fallbackFileApis, featureVideo, repoRoot } from './helpers'

const summary = decodeSummary(
  JSON.parse(readFileSync(join(repoRoot, 'packages/templates/src/index.json'), 'utf8')),
)
const count = (...categories: string[]) =>
  summary.filter((meta) => categories.includes(meta.category)).length

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('the template library groups categories under their editors', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/#/templates')
  const gallery = page.locator('#template-gallery')
  const nav = gallery.locator('aside nav')
  await expect(nav).toBeVisible()
  const top = nav.locator(':scope > ul > li > div > a')
  await expect(top.first()).toHaveText('Presentation')
  await expect(top.nth(1)).toHaveText('Website & App')
  await expect(top.nth(2)).toHaveText(featureVideo ? 'Video' : 'Design')
  if (featureVideo) await expect(top.nth(3)).toHaveText('Design')

  // a parent's children are a nested list under it
  const children = (name: string) =>
    nav.locator(':scope > ul > li').filter({ has: page.getByRole('link', { name, exact: true }) })
  const web = children('Website & App')
  await expect(web.locator('ul a')).toHaveText(['Website', 'Mobile App'])
  if (featureVideo)
    await expect(children('Video').locator('ul a')).toHaveText([
      'Landscape Video',
      'Mobile Video',
      'Story',
    ])
  else await expect(nav.getByRole('link', { name: 'Landscape Video' })).toHaveCount(0)

  // the editor icons, decorative, after the names of the top-level entries
  for (const name of [
    'Presentation',
    'Website & App',
    'Design',
    ...(featureVideo ? ['Video'] : []),
  ]) {
    const icon = nav.getByRole('link', { name, exact: true }).locator('[aria-hidden="true"] svg')
    await expect(icon).toHaveCount(1)
    const box = (await icon.boundingBox())!
    expect(Math.round(box.width)).toBe(16)
  }

  // a parent keeps every template of its children
  await nav.getByRole('link', { name: 'Website & App', exact: true }).click()
  await expect(page).toHaveURL(/#\/templates\?category=website-app$/)
  await expect(gallery.getByTestId('template-count')).toHaveText(
    `${count('website', 'mobile-app')} templates`,
  )
  await expect(gallery.getByRole('heading', { level: 1 })).toHaveText('Website & App')

  // the fold button: a real button, by keyboard, a pointer cursor
  const fold = web.getByRole('button', { name: 'Hide Website & App categories' })
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
  await expect(fold).toHaveCSS('cursor', 'pointer')
  await fold.focus()
  await page.keyboard.press('Enter')
  const unfold = web.getByRole('button', { name: 'Show Website & App categories' })
  await expect(unfold).toHaveAttribute('aria-expanded', 'false')
  await expect(web.locator('ul a')).toHaveCount(0)
  // folding never changes the filter
  await expect(gallery.getByTestId('template-count')).toHaveText(
    `${count('website', 'mobile-app')} templates`,
  )
  await unfold.press('Space')
  await expect(web.locator('ul a')).toHaveText(['Website', 'Mobile App'])

  // a deep link to a parent survives a reload
  await page.reload()
  await expect(gallery.getByRole('heading', { level: 1 })).toHaveText('Website & App')

  // phones: the parents are chips before their children
  await page.setViewportSize({ width: 390, height: 844 })
  const chips = gallery.locator('main [data-category-chips] a')
  await expect(chips.nth(1)).toHaveText('Presentation')
  await expect(chips.nth(2)).toHaveText('Website & App')
  await expect(chips.nth(3)).toHaveText('Website')
  await chips.nth(1).click()
  await expect(gallery.getByTestId('template-count')).toHaveText(
    `${count('presentation')} templates`,
  )
  await chips.nth(2).click()
  await expect(gallery.getByTestId('template-count')).toHaveText(
    `${count('website', 'mobile-app')} templates`,
  )
})

test("a Home template count opens the gallery on its editor's entry with the same count", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/')
  const video = ['video', 'mobile-video', 'social-story']
  const design = [...new Set(summary.map((meta) => meta.category))].filter(
    (id) => !['presentation', 'website', 'mobile-app', ...video].includes(id),
  )
  const cards = [
    ['slides', 'Presentation', 'presentation', count('presentation')],
    ['web', 'Website & App', 'website-app', count('website', 'mobile-app')],
    ['design', 'Design', 'designs', count(...design)],
    ...(featureVideo ? [['movie', 'Video', 'videos', count(...video)] as const] : []),
  ] as const
  for (const [id, name, entry, n] of cards) {
    const shown = new Intl.NumberFormat('en').format(n)
    const link = page
      .locator(`.create-slot:has(.create-card.${id})`)
      .getByRole('link', { name: `${shown} templates: see the ${name} templates`, exact: true })
    await expect(link).toHaveText(`${shown} templates`)
    await expect(link).toHaveAttribute('href', `#/templates?category=${entry}`)
    await link.click()
    const gallery = page.locator('#template-gallery')
    await expect(gallery.getByRole('heading', { level: 1 })).toHaveText(name)
    await expect(gallery.locator('aside nav [aria-current="page"]')).toHaveText(name)
    // the gallery writes the number plainly
    await expect(gallery.getByTestId('template-count')).toHaveText(`${n} templates`)
    await page.goBack()
    await expect(gallery).toBeHidden()
  }
})
