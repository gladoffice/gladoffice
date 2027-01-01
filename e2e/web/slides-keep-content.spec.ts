// SPDX-License-Identifier: Apache-2.0
// Keeping content when a template is applied (docs/spec/template-semantics.md): a deck's
// titles, bullets and picture survive a presentation template from the template library,
// text that does not fit its new box shrinks (Pretext, in the browser), and one undo
// brings the deck back.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import {
  chooseEditorTemplate,
  dropFile,
  editor,
  fallbackFileApis,
  openEditorTemplateLibrary,
  previewEditorTemplate,
  repoRoot,
  saveDownload,
} from './helpers'
import { gladDocument } from './glad-file'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

test('the diagrams of a PowerPoint file go along to a template', async ({ page }) => {
  const bytes = readFileSync(resolve(repoRoot, 'fixtures/slides/06-smartart.pptx'))
  const mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  await dropFile(page, '06-smartart.pptx', bytes, mime)
  const frame = await editor(page, 'slides')
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  await expect(thumbs).toHaveCount(3)
  const steps = ['Parcel', 'Pallet', 'Cold chain', 'Freight', 'Returns']
  for (const step of steps) await expect(thumbs.nth(0)).toContainText(step)

  const library = await openEditorTemplateLibrary(frame)
  await previewEditorTemplate(library, 'Ledger Freight Green Lane Review')
  await chooseEditorTemplate(library, 'keep')
  await expect(frame.getByText(/^Template applied/)).toBeVisible()
  // on their slide or the one after it, all together
  const diagram = thumbs.filter({ hasText: 'Cold chain' })
  await expect(diagram).toHaveCount(1)
  for (const step of steps) await expect(diagram).toContainText(step)
  await expect.poll(() => diagram.locator('[data-el-type="shape"]').count()).toBeGreaterThan(4)
  expect(await thumbs.count()).toBeLessThanOrEqual(6)

  await frame.getByRole('button', { name: /^Undo/ }).first().click()
  await expect(thumbs).toHaveCount(3)
  await expect(thumbs.nth(0)).toContainText('Cold chain')
})

test("applying a presentation template keeps a deck's content", async ({ page }, testInfo) => {
  await page.locator('.create-card.slides').click()
  const frame = await editor(page, 'slides')
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')

  // 1: a title slide; 2: title and bullets; 3: a title and a picture
  await frame.locator(`${canvas} [data-prompt]`).first().dblclick()
  await page.keyboard.type('Annual report')
  await page.keyboard.press('Control+Enter')
  await page.keyboard.type('Fiscal year 2026')
  await page.keyboard.press('Control+Enter')
  await page.keyboard.type('Highlights')
  await page.keyboard.press('Control+Enter')
  const points = Array.from({ length: 20 }, (_, i) => `Point ${i + 1}: revenue and costs moved`)
  for (const [i, point] of points.entries()) {
    if (i) await page.keyboard.press('Enter')
    await page.keyboard.type(point)
  }
  await page.keyboard.press('Escape')
  await expect(thumbs).toHaveCount(2)
  await frame.locator('[data-add-slide-layout]').click()
  await frame.locator('[data-layout-grid] [data-layout="title-only"]').click()
  await expect(thumbs).toHaveCount(3)
  await frame.locator(`${canvas} [data-prompt]`).first().click()
  await page.keyboard.type('Our new depot')
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Uploads', exact: true }).first().click()
  const uploads = frame.locator('[aria-label="Uploads"]')
  await uploads
    .locator('[data-uploads-input]')
    .setInputFiles(resolve(repoRoot, 'apps/web/public/icon-192.png'))
  await uploads.locator('[role="button"][draggable="true"]').first().click()
  await expect(frame.locator(`${canvas} [data-el-type="image"] img`)).toHaveCount(1)
  const pictureSrc = await frame.locator(`${canvas} [data-el-type="image"] img`).getAttribute('src')
  await expect(thumbs.nth(0)).toContainText('Annual report')
  await expect(thumbs.nth(1)).toContainText('Point 20')

  // the template library: a presentation template, applied to every slide
  const library = await openEditorTemplateLibrary(frame)
  await previewEditorTemplate(library, 'Ledger Freight Green Lane Review')
  await chooseEditorTemplate(library, 'keep')
  await expect(frame.getByText(/^Template applied/)).toBeVisible()

  // every text and the picture survive, in the template's design
  await expect(thumbs).toHaveCount(3)
  await expect(thumbs.nth(0)).toContainText('Annual report')
  await expect(thumbs.nth(0)).toContainText('Fiscal year 2026')
  await expect(thumbs.nth(1)).toContainText('Highlights')
  await expect(thumbs.nth(1)).toContainText('Point 1:')
  await expect(thumbs.nth(1)).toContainText('Point 20')
  await expect(thumbs.nth(2)).toContainText('Our new depot')
  for (const thumb of await thumbs.all()) await expect(thumb).not.toContainText('Ledger Freight')
  await expect(thumbs.nth(2).locator(`img[src="${pictureSrc}"]`)).toHaveCount(1)
  // the template's design: more than the deck's own boxes (a thumbnail draws its elements a few
  // at a time, PageThumbnail.svelte)
  await expect.poll(() => thumbs.nth(0).locator('[data-el-type]').count()).toBeGreaterThan(2)

  // the bullets were fitted before their slide was drawn: Pretext ran in the page (the
  // canvas shrinks only boxes that already shrink, and this slide was never shown)
  const saved = await saveDownload(page, testInfo, 'kept.glad')
  type Text = { type: string; text?: string; autofit?: string; fontScale?: number }
  const doc = (await gladDocument(saved.bytes)) as unknown as { pages: { elements: Text[] }[] }
  const bullets = doc.pages[1]!.elements.find((e) => e.text?.includes('Point 20'))!
  expect(bullets.autofit).toBe('shrink')
  expect(bullets.fontScale).toBeLessThan(1)

  // one undo brings the deck back
  await frame.getByRole('button', { name: /^Undo/ }).first().click()
  await expect(thumbs).toHaveCount(3)
  await expect(thumbs.nth(0).locator('[data-el-type="text"]')).toHaveCount(2)
  await expect(thumbs.nth(0)).toContainText('Annual report')
  await expect(thumbs.nth(2)).toContainText('Our new depot')
  await expect(thumbs.nth(2).locator(`img[src="${pictureSrc}"]`)).toHaveCount(1)
})
