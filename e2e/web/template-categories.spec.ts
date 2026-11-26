// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeSummary } from '@gladoffice/templates/summary-core'
import { expect, test } from '@playwright/test'
import { TEMPLATE_CATEGORIES } from '../../packages/templates/src/categories'
import { SHELF_CATEGORIES } from '../../packages/templates/scripts/shelf-core.mjs'
import { EDITOR_ENTRY, galleryEntries, homeChips } from '../../apps/web/src/template-counts'
import { editor, fallbackFileApis, featureVideo, repoRoot } from './helpers'

const summary = decodeSummary(
  JSON.parse(readFileSync(join(repoRoot, 'packages/templates/src/index.json'), 'utf8')),
)
const counts = new Map<string, number>()
for (const meta of summary) counts.set(meta.category, (counts.get(meta.category) ?? 0) + 1)
// by count, ties in the catalogue's own category order, as the app sorts them (catalogCategories)
const rank = (id: string) => TEMPLATE_CATEGORIES.findIndex((category) => category.id === id)
const ordered = (categories: readonly string[]) =>
  [...categories].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || rank(a) - rank(b))
const labels = (categories: readonly string[]) =>
  categories.map(
    (id) => TEMPLATE_CATEGORIES.find((category) => category.id === id)!.label.split('|')[0],
  )

/** the gallery's list: each editor's entry, then a parent's children (shell.md, Category groups) */
const galleryLabels = (categories: string[]) =>
  galleryEntries(categories).flatMap(({ id, editor, categories: children }) =>
    children.length === 1 && children[0] === id
      ? labels(children)
      : [EDITOR_NAMES[editor], ...labels(children)],
  )
const EDITOR_NAMES: Record<string, string> = {
  web: 'Website & App',
  movie: 'Video',
  design: 'Design',
}

test('category lists follow catalogue counts on Home, in the gallery, in Design and in Video', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const home = page.locator('.templates-section')
  // the chips, with Video after Mobile App while Video is on (shell.md, Home strip)
  await expect(home.locator('.artboard-scroll:not([data-strip-row]) > a')).toHaveText(
    homeChips(ordered(SHELF_CATEGORIES), featureVideo).map((id) =>
      id === EDITOR_ENTRY.movie ? EDITOR_NAMES.movie! : labels([id])[0]!,
    ),
  )
  await home.getByRole('link', { name: 'Story', exact: true }).click()
  const gallery = page.locator('#template-gallery')
  // every category under the editor that opens it (shell.md, Category groups); the SVG
  // Vector editor's samples are SVG assets, not a gallery category (svg-editor.md, SVG assets)
  // a category without templates yet is left out until it has some (template-semantics.md,
  // Design templates from video templates: Vertical Post before the conversion)
  const categoryLabels = galleryLabels(
    ordered(TEMPLATE_CATEGORIES.map((category) => category.id).filter((id) => counts.has(id))),
  )
  await expect(gallery.locator('aside nav a')).toHaveText(['All', ...categoryLabels])
  const verticalPost = gallery.locator('aside nav').getByRole('link', {
    name: 'Vertical Post',
    exact: true,
  })
  await expect(verticalPost).toHaveCount(counts.has('vertical-post') ? 1 : 0)
  await expect(gallery.getByTestId('template-count')).toHaveText(
    `${counts.get('social-story')} templates`,
  )
  await gallery
    .locator('aside nav')
    .getByRole('link', { name: 'Mobile Video', exact: true })
    .click()
  await expect(gallery.getByTestId('template-count')).toHaveText(
    `${counts.get('mobile-video')} templates`,
  )
  await page.setViewportSize({ width: 390, height: 844 })
  const mobile = gallery.locator('main [data-category-chips]')
  await expect(mobile.locator('a')).toHaveText(['All', ...categoryLabels])
  await mobile.getByRole('link', { name: 'Story', exact: true }).click()
  await expect(gallery.getByTestId('template-count')).toHaveText(
    `${counts.get('social-story')} templates`,
  )
  await gallery.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(gallery).not.toBeVisible()

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.locator('.create-card.design').click()
  const frame = await editor(page, 'design')
  const category = frame.getByRole('combobox', { name: 'Category', exact: true })
  if (!(await category.isVisible()))
    await frame.getByRole('button', { name: 'Templates', exact: true }).click()
  // the video categories belong to Video alone (docs/spec/video.md, 1)
  const video = ['video', 'mobile-video', 'social-story']
  const design = [...new Set(summary.map((meta) => meta.category))].filter(
    (id) => !['presentation', 'website', 'mobile-app', ...video].includes(id),
  )
  await expect(category.locator('option')).toHaveText([
    'All categories',
    ...labels(ordered(design)),
  ])
  if (!featureVideo) return

  await page.goto('/new/video')
  const movie = await editor(page, 'design')
  const videoCategory = movie.getByRole('combobox', { name: 'Category', exact: true })
  if (!(await videoCategory.isVisible()))
    await movie.getByRole('button', { name: 'Templates', exact: true }).click()
  await expect(videoCategory.locator('option')).toHaveText([
    'All categories',
    ...labels(ordered(video)),
  ])
  await videoCategory.selectOption('social-story')
  await expect(movie.getByPlaceholder('Search templates')).toBeVisible()
  await expect(videoCategory).toHaveValue('social-story')
  await expect(movie.getByText('Searching…', { exact: true })).toHaveCount(0)
  const stories = JSON.parse(
    readFileSync(join(repoRoot, 'packages/templates/src/catalog/social-story.json'), 'utf8'),
  ) as {
    name: string
    description?: string
  }[]
  await expect(
    movie.getByTitle(stories[0].description ?? stories[0].name, { exact: true }),
  ).toBeVisible()
})
