// SPDX-License-Identifier: Apache-2.0
// Libraries everywhere (docs/spec/libraries.md): every library has its own address and opens
// from Home; the design editors open the libraries from their panels, plainly or to insert,
// and the template library over the editor from the rail; a chosen item does what the mode
// dropdown says (New file or Insert into a tab), never asking; a template sent to an editor
// opens on that editor's preview with its choices.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import {
  chooseEditorTemplate,
  editor,
  fallbackFileApis,
  featureSvg,
  homeCardName,
  openEditorTemplateLibrary,
  previewEditorTemplate,
  sparseBuild,
  sparseNoPictures,
} from './helpers'

test.setTimeout(180_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.setViewportSize({ width: 1440, height: 900 })
})

const library = (page: Page) => page.locator('#library-dialog')
const gallery = (page: Page) => page.locator('#template-gallery')
/** the canvas's elements, without the page thumbnails' copies */
const elements = (frame: FrameLocator, type: string) =>
  frame.locator(`.artboard-viewport [data-el-type="${type}"]:not([data-page-thumb] *)`)

/** a new blank document of a Home card, in the artboard editor */
async function newDesign(page: Page, card: 'New Design' | 'New Slides'): Promise<FrameLocator> {
  await page.goto('/')
  await page.getByRole('link', { name: homeCardName(card) }).click()
  return editor(page, card === 'New Slides' ? 'slides' : 'design')
}

/** the Elements panel, open */
async function elementsPanel(frame: FrameLocator) {
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
}

/** the tab the insert-mode library was opened for (its address's `insert`) */
function insertTarget(page: Page): string {
  const query = new URL(page.url()).hash.split('?')[1] ?? ''
  const id = new URLSearchParams(query).get('insert')
  expect(id).toBeTruthy()
  return id!
}

/** the shell's gallery's first template, through its preview's Use this template */
async function useFirstTemplate(page: Page): Promise<string> {
  const card = gallery(page).getByTestId('template-card').first()
  await expect(card).toBeVisible({ timeout: 30_000 })
  await card.click()
  const preview = page.locator('.template-preview')
  const name = (await preview.getByRole('heading').first().textContent())!.trim()
  const use = preview.getByRole('button', { name: 'Use this template' })
  await expect(use).toBeEnabled({ timeout: 30_000 })
  await use.click()
  return name
}

test('each library opens at its address from Home', async ({ page }) => {
  await page.goto('/')
  const cards = [
    ['image', 'pictures', 'image-lib'],
    ...(featureSvg ? [['svg', 'svg-assets', 'svg-lib']] : []),
    ['audio', 'sounds', 'sound-lib'],
  ] as const
  for (const [card, id, address] of cards) {
    const count = page.locator(`.create-slot:has(.create-card.${card}) a.card-templates`)
    await expect(count).toHaveAttribute('href', `#/${address}`)
    await count.click()
    await expect(library(page)).toBeVisible()
    await expect(library(page)).toHaveAttribute('data-library', id)
    await expect(page).toHaveURL(new RegExp(`#/${address}$`))
    // the rail's entries are links; a category replaces the address, so Back closes it at once
    const entry = library(page).locator('[data-gallery-frame] aside nav a.category-link').nth(1)
    await entry.click()
    await expect(entry).toHaveAttribute('aria-current', 'page')
    await expect(page).toHaveURL(new RegExp(`#/${address}\\?category=`))
    await page.goBack()
    await expect(library(page)).toHaveCount(0)
    // back to Home's address (the bare page when Home was opened at '/')
    await expect(page).toHaveURL(/\/(#\/home)?$/)
  }
  // the templates and the music library, as before
  await expect(
    page.locator('.create-slot:has(.create-card.design) a.card-templates'),
  ).toHaveAttribute('href', '#/templates?category=designs')
  // an address opens its view; the old new-link is rewritten to it
  await page.goto('/#/sound-lib?q=pop')
  await expect(library(page)).toHaveAttribute('data-library', 'sounds')
  await page.goto('/#/new/image?library')
  await expect(page).toHaveURL(/#\/image-lib$/)
  await expect(library(page)).toHaveAttribute('data-library', 'pictures')
})

test("the template library opens over a design editor from its rail's Templates", async ({
  page,
}) => {
  const frame = await newDesign(page, 'New Design')
  const tab = page.locator('.tab[aria-selected="true"]')
  const address = page.url()
  const library = await openEditorTemplateLibrary(frame)
  await expect(library.getByTestId('template-card').first()).toBeVisible({ timeout: 30_000 })
  // the editor's own library: no shell gallery, no address of its own
  await expect(gallery(page)).toBeHidden()
  expect(page.url()).toBe(address)
  // Escape closes the preview first, then the library
  await library.getByTestId('template-card').first().click()
  await expect(library.locator('.template-preview')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(library.locator('.template-preview')).toBeHidden()
  await expect(library).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(library).toBeHidden()
  // back to the editor
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(
    page.locator('.editor-panel:not([hidden]) iframe[data-editor-kind="design"]'),
  ).toBeVisible()
})

test('an image library picture inserts into a design as one undo step', async ({ page }) => {
  test.skip(sparseBuild, sparseNoPictures)
  const frame = await newDesign(page, 'New Design')
  await elementsPanel(frame)
  await frame.locator('[data-command="panel.elements.Image library"]').click()
  await expect(library(page)).toHaveAttribute('data-library', 'pictures')
  await expect(page).toHaveURL(/#\/image-lib\?insert=/)
  await library(page).locator('[data-pe-library-item]').first().click()
  await expect(library(page)).toHaveCount(0)
  // back in the design, the picture on its page, one tab
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(elements(frame, 'image')).toHaveCount(1)
  await frame.locator('.artboard-root').press('Control+z')
  await expect(elements(frame, 'image')).toHaveCount(0)
})

test("the image library's mode inserts into another open tab", async ({ page }) => {
  test.skip(sparseBuild, sparseNoPictures)
  // a design open, then the image library from Home: New file, or Insert into the design
  const frame = await newDesign(page, 'New Design')
  const tab = page.locator('.tab[aria-selected="true"]')
  const title = (await tab.locator('.tab-title').textContent())!
  const designAddress = page.url()
  // Home's image count, a control: the library adds a history entry over Home
  await page.goto('/#/home')
  await page.locator('.create-slot:has(.create-card.image) a.card-templates').click()
  // the shared Select: its trigger carries the value, its rows open under it
  const mode = library(page).locator('[data-library-mode] [role="combobox"]')
  await expect(mode).toHaveAttribute('value', '')
  await mode.click()
  const rows = library(page).locator('[data-library-mode] [role="option"]')
  await expect(rows).toHaveText(['New file', `Insert into ${title}`])
  await rows.filter({ hasText: `Insert into ${title}` }).click()
  await expect(page).toHaveURL(/#\/image-lib\?insert=/)
  // never a question: the picture goes into the design, no new tab
  await library(page).locator('[data-pe-library-item]').first().click()
  await expect(library(page)).toHaveCount(0)
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(elements(frame, 'image')).toHaveCount(1)
  // it closes on the design, never Back to Home (libraries.md, 3)
  await expect(page).toHaveURL(designAddress)
  await expect(page.locator('.tab').first()).toHaveAttribute('aria-selected', 'true')
})

test('a template used from a blank tab takes its place and its history entry', async ({ page }) => {
  // review r2 P2-5: File › New from template… in a blank design, a card's preview, Use
  const frame = await newDesign(page, 'New Design')
  const blank = page.url()
  await frame.locator('.gladoffice-file-menu-trigger').first().click()
  await frame.getByRole('menuitem', { name: /^New from template/ }).click()
  await expect(gallery(page)).toBeVisible()
  await useFirstTemplate(page)
  await expect(gallery(page)).toBeHidden()
  // one tab, the template's, in the blank tab's place
  await expect(page.locator('.tab')).toHaveCount(1)
  // the gallery hides as its Back lands on the blank tab's entry; the template's tab takes it next
  await expect(page).not.toHaveURL(blank)
  await expect(page).toHaveURL(/#\/(?!home$|templates)[\w-]+$/)
  // Back never reopens the gallery or shows the closed tab's address
  await page.goBack()
  await expect(gallery(page)).toBeHidden()
  expect(page.url()).not.toBe(blank)
  // Home, where the blank design was made
  await expect(page).toHaveURL(/\/(#\/home)?$/)
})

test('a sound effects library sound inserts into a slide', async ({ page }) => {
  const frame = await newDesign(page, 'New Slides')
  await elementsPanel(frame)
  await frame.locator('[data-command="panel.elements.Sound effects library"]').click()
  await expect(library(page)).toHaveAttribute('data-library', 'sounds')
  await expect(page).toHaveURL(/#\/sound-lib\?insert=/)
  await library(page).locator('[data-sound-library-search]').fill('pop')
  await library(page).locator('[data-sound="pop"] [data-sound-choose]').click()
  await expect(library(page)).toHaveCount(0)
  await expect(page.locator('.tab')).toHaveCount(1)
  // an audio element (a media element)
  await expect(elements(frame, 'media')).toHaveCount(1)
  await frame.locator('.artboard-root').press('Control+z')
  await expect(elements(frame, 'media')).toHaveCount(0)
})

test('a template chosen for an empty design applies in place and keeps the untitled name', async ({
  page,
}) => {
  const frame = await newDesign(page, 'New Design')
  const title = (await page.locator('.tab[aria-selected="true"] .tab-title').textContent())!
  const library = await openEditorTemplateLibrary(frame)
  const preview = await previewEditorTemplate(library)
  const name = (await preview.getByRole('heading').first().textContent())!.trim()
  // no question: the empty design offers one Use this template and takes the template whole
  await expect(library.locator('[data-template-choice]')).toHaveCount(1)
  await chooseEditorTemplate(library, 'use')
  await expect(frame.locator('.artboard-viewport [data-el-id]').first()).toBeVisible()
  await expect(page.locator('.tab')).toHaveCount(1)
  // never the template's name (docs/spec/shell.md, Names never come from a template)
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(title)
  expect(title).not.toBe(name)
  await editor(page, 'design')
})

test("a template the shell's library sends to a design with content opens on the editor's preview with its choices", async ({
  page,
}) => {
  test.skip(sparseBuild, sparseNoPictures)
  const frame = await newDesign(page, 'New Design')
  // content: a picture from the image library, which names this tab as its insert target
  await elementsPanel(frame)
  await frame.locator('[data-command="panel.elements.Image library"]').click()
  await expect(page).toHaveURL(/#\/image-lib\?insert=/)
  const target = insertTarget(page)
  await library(page).locator('[data-pe-library-item]').first().click()
  await expect(elements(frame, 'image')).toHaveCount(1)
  const title = (await page.locator('.tab[aria-selected="true"] .tab-title').textContent())!

  // the shell's template library in insert mode for this tab (its address)
  await page.evaluate((id) => {
    location.hash = `#/templates?category=designs&insert=${encodeURIComponent(id)}`
  }, target)
  await expect(gallery(page)).toBeVisible()
  const name = await useFirstTemplate(page)
  // back in the editor, its library open on that template's preview; never the shell's
  // question, never applied without a choice
  await expect(gallery(page)).toBeHidden()
  await expect(page.locator('.tab')).toHaveCount(1)
  const editorLibrary = frame.locator('[data-template-library]')
  const preview = editorLibrary.locator('.template-preview')
  await expect(preview).toBeVisible({ timeout: 30_000 })
  await expect(preview.getByRole('heading', { name, exact: true })).toBeVisible()
  await expect(frame.getByRole('alertdialog')).toHaveCount(0)
  await expect(elements(frame, 'image')).toHaveCount(1)
  await expect(editorLibrary.locator('[data-template-choice="design"]')).toBeVisible()
  await expect(editorLibrary.locator('[data-template-choice="add"]')).toBeVisible()
  // New file: a new tab beside it, the design as it was
  await chooseEditorTemplate(editorLibrary, 'new')
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page.locator('.tab').first()).toContainText(title)
})
