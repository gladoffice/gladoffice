// SPDX-License-Identifier: Apache-2.0
// The template library in the editor (docs/spec/editors/design.md, Template library in the
// editor; docs/spec/template-semantics.md, The choice): the rail's Templates opens the Home
// gallery over the editor, scoped to its kind; a template's preview offers the ways to use it
// with this document, a choice applies as one undo step and closes the library. An empty
// deck's "Or Choose a template" opens it too, never over the slide's placeholders
// (docs/spec/editors/presentation.md, Choose a template).
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import {
  chooseEditorTemplate,
  editor,
  fallbackFileApis,
  openEditorTemplateLibrary,
  previewEditorTemplate,
} from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.setViewportSize({ width: 1440, height: 900 })
})

/** the editing canvas's page, without the slide thumbnails' copies */
const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

/** a new deck from Home's Slides card */
async function newDeck(page: Page): Promise<FrameLocator> {
  await page.goto('/')
  await page.locator('.create-card.slides').click()
  const frame = await editor(page, 'slides')
  await expect(frame.locator(`${canvas} [data-prompt]`).first()).toBeVisible({ timeout: 30_000 })
  return frame
}

/** the ids of the elements on the canvas's slide, in order */
const elementIds = (frame: FrameLocator) =>
  frame
    .locator(`${canvas} [data-el-id]`)
    .evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.elId).join(' '))

type Box = { x: number; y: number; width: number; height: number }
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * Whether the Choose a template pill is clear of every placeholder on the slide: true when it
 * shows nowhere (it never covers anything), else when its box meets no placeholder's box
 */
async function pillClear(pill: Locator, placeholders: Locator): Promise<boolean> {
  if (!(await pill.isVisible())) return true
  const box = await pill.boundingBox()
  if (!box) return true
  for (const placeholder of await placeholders.all()) {
    const other = await placeholder.boundingBox()
    if (other && overlaps(box, other)) return false
  }
  return true
}

test("the rail's Templates button opens the library over the editor", async ({ page }) => {
  const frame = await newDeck(page)
  // content: a title typed into the title placeholder
  await frame.locator(`${canvas} [data-prompt]`).first().dblclick()
  await page.keyboard.type('Quarterly review')
  await page.keyboard.press('Escape')
  const title = frame.locator(`${canvas} [data-el-type="text"]`).filter({
    hasText: 'Quarterly review',
  })
  await expect(title).toHaveCount(1)
  const before = await elementIds(frame)
  // selected, so a Delete that reached the editor would remove it
  await title.click()

  const library = await openEditorTemplateLibrary(frame)
  // a deck's library: presentations only
  const cards = library.getByTestId('template-card')
  await expect(cards.first()).toBeVisible({ timeout: 30_000 })
  // the editor's shortcuts never reach the selection behind the library
  await page.keyboard.press('Delete')
  // the deck's own elements come first; the cards' thumbnails (which may say "Quarterly
  // review" too) follow while the library is open
  await expect.poll(async () => (await elementIds(frame)).startsWith(`${before} `)).toBe(true)
  await expect(library.locator('[data-gallery-frame] aside nav .category-name')).toHaveText([
    'All',
    'Presentation',
  ])
  const titles = await cards.evaluateAll((all) => all.map((card) => card.getAttribute('title')))
  expect(titles.length).toBeGreaterThan(0)
  expect(titles.filter((name) => !/ — Presentation$/.test(name ?? ''))).toEqual([])

  // a deck with content: the five choices, Apply to every slide first
  await previewEditorTemplate(library)
  const choices = library.locator('[data-template-choice]')
  await expect(choices).toHaveCount(5, { timeout: 30_000 })
  expect(
    await choices.evaluateAll((all) => all.map((el) => el.getAttribute('data-template-choice'))),
  ).toEqual(['keep', 'keep-page', 'add', 'design', 'new'])
  await expect(library.locator('[data-template-preview]')).toBeVisible()

  // Apply to every slide: the template's design, the title kept, the library closed
  await chooseEditorTemplate(library, 'keep')
  await expect(frame.getByText(/^Template applied/)).toBeVisible({ timeout: 15_000 })
  await expect(title).toHaveCount(1)
  await expect.poll(() => elementIds(frame)).not.toBe(before)

  // one undo brings the deck back
  await frame.locator('.artboard-root').press('Control+z')
  await expect.poll(() => elementIds(frame)).toBe(before)
  await expect(title).toHaveCount(1)
})

test("the empty deck's Choose a template pill never covers the slide's placeholders", async ({
  page,
}) => {
  const frame = await newDeck(page)
  const pill = frame.locator('[data-choose-template]')
  const placeholders = frame.locator(`${canvas} [data-el-id]:has([data-prompt])`)
  await expect(pill).toBeVisible()
  await expect(placeholders).not.toHaveCount(0)
  expect(await pillClear(pill, placeholders)).toBe(true)

  // its button opens the template library
  await pill.locator('[data-command="canvas.Choose a template"]').click()
  const library = frame.locator('[data-template-library]')
  await expect(library).toBeVisible({ timeout: 30_000 })
  await frame.locator('[data-command="library.Close"]').click()
  await expect(library).toBeHidden()

  // a phone: once the canvas has fitted the slide to the new size, the pill still covers no
  // placeholder, or is not shown at all
  const wide = (await placeholders.first().boundingBox())!.width
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(async () => (await placeholders.first().boundingBox())?.width ?? wide)
    .toBeLessThan(wide)
  await expect.poll(() => pillClear(pill, placeholders)).toBe(true)
})
