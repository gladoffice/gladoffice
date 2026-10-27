// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { TEMPLATE_CATEGORIES } from '../../packages/templates/src/categories'
import { SHELF_CATEGORIES } from '../../packages/templates/scripts/shelf-core.mjs'
import { editor, fallbackFileApis, repoRoot } from './helpers'

const summary = JSON.parse(
  readFileSync(join(repoRoot, 'packages/templates/src/index.json'), 'utf8'),
) as {
  id: string
  category: string
}[]
const counts = new Map<string, number>()
for (const meta of summary) counts.set(meta.category, (counts.get(meta.category) ?? 0) + 1)
const ordered = (categories: readonly string[]) =>
  [...categories].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))
const labels = (categories: readonly string[]) =>
  categories.map((id) => TEMPLATE_CATEGORIES.find((category) => category.id === id)!.label)

test('category lists follow catalogue counts on Home, in the gallery and in Design', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const home = page.locator('.templates-section')
  await expect(home.locator('.artboard-scroll button')).toHaveText(
    labels(ordered(SHELF_CATEGORIES)),
  )
  await home.getByRole('button', { name: 'Story', exact: true }).click()
  const gallery = page.locator('#template-gallery')
  const categoryLabels = labels(ordered(TEMPLATE_CATEGORIES.map((category) => category.id)))
  await expect(gallery.locator('aside nav button')).toHaveText([
    'Template library',
    ...categoryLabels,
  ])
  await expect(gallery.getByTestId('template-count')).toHaveText(
    `${counts.get('social-story')} templates`,
  )
  await gallery
    .locator('aside nav')
    .getByRole('button', { name: 'Mobile Video', exact: true })
    .click()
  await expect(gallery.getByTestId('template-count')).toHaveText(
    `${counts.get('mobile-video')} templates`,
  )
  await page.setViewportSize({ width: 390, height: 844 })
  const mobile = gallery.locator('main .lg\\:hidden')
  await expect(mobile.locator('button')).toHaveText(['All', ...categoryLabels])
  await mobile.getByRole('button', { name: 'Story', exact: true }).click()
  await expect(gallery.getByTestId('template-count')).toHaveText(
    `${counts.get('social-story')} templates`,
  )
  await gallery.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(gallery).not.toBeVisible()

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('button', { name: 'New Design', exact: true }).click()
  const frame = await editor(page, 'design')
  const category = frame.getByRole('combobox', { name: 'Category', exact: true })
  if (!(await category.isVisible()))
    await frame.getByRole('button', { name: 'Templates', exact: true }).click()
  const design = [...new Set(summary.map((meta) => meta.category))].filter(
    (id) => !['presentation', 'website', 'mobile-app'].includes(id),
  )
  await expect(category.locator('option')).toHaveText([
    'All categories',
    ...labels(ordered(design)),
  ])
  await category.selectOption('social-story')
  await expect(frame.getByPlaceholder('Search templates')).toBeVisible()
  await expect(category).toHaveValue('social-story')
  await expect(frame.getByText('Searching…', { exact: true })).toHaveCount(0)
  const stories = JSON.parse(
    readFileSync(join(repoRoot, 'packages/templates/src/catalog/social-story.json'), 'utf8'),
  ) as {
    name: string
    description?: string
  }[]
  await expect(
    frame.getByTitle(stories[0].description ?? stories[0].name, { exact: true }),
  ).toBeVisible()
})
