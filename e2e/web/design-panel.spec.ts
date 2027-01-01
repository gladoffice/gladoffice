// SPDX-License-Identifier: Apache-2.0
// The Design panel on stylepick's real item engine and data (docs/spec/editors.md, Changing
// design items; Design panel): colour, then fonts, then lines, one undo step each; Back to
// the template's design; Change layout; Reset design on a hand-edited element; a deck with
// changed items exports.
import {
  expect,
  test,
  type FrameLocator,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type {
  ArtboardDocument,
  CanvasElement,
  DesignItem,
  TextElement,
} from '../../packages/artboard/src/types'
import { gladDocument } from './glad-file'
import { editor, fallbackFileApis, useTemplate } from './helpers'

const DECK = 'Abuja Three Day Bird Sketch Itinerary'
const DESIGN = 'Aikawa Indigo Wrap'
const canvas = '.artboard-viewport [data-artboard-page]'

/** the editor of the active tab (a template opens in Design or Slides) */
async function artboard(page: Page): Promise<FrameLocator> {
  const iframe = page.locator('.editor-panel:not([hidden]) iframe[data-editor-kind]')
  // a wait for the first open, as long as editor()'s
  await expect(iframe).toBeVisible({ timeout: 120_000 })
  const frame = await editor(
    page,
    (await iframe.getAttribute('data-editor-kind')) as 'design' | 'slides',
  )
  await expect(frame.locator(canvas).first()).toBeVisible()
  return frame
}

/** a template by name, from the gallery's search, as a new document */
async function openTemplate(page: Page, name: string): Promise<FrameLocator> {
  await page
    .locator('.templates-section')
    .getByRole('link', { name: /^See all / })
    .click()
  const gallery = page.locator('#template-gallery')
  await expect(gallery.getByTestId('template-card').first()).toBeVisible({ timeout: 30_000 })
  await gallery.getByPlaceholder('Search by name, tag or style').fill(name)
  // the named template comes first; those near a longer name's topic follow it (design.md,
  // A topic in a sentence)
  const card = gallery.getByTestId('template-card').first()
  await expect(card).toContainText(name, { timeout: 60_000 })
  await useTemplate(card)
  return artboard(page)
}

/** the Design panel, open */
async function designPanel(frame: FrameLocator): Promise<Locator> {
  const panel = frame.locator('[data-design-panel]')
  await expect(async () => {
    if (!(await panel.isVisible()))
      await frame.getByRole('button', { name: 'Design', exact: true }).first().click()
    await expect(panel).toBeVisible({ timeout: 2000 })
  }).toPass()
  return panel
}

let saves = 0
/** the document as Ctrl+S writes it */
async function saved(page: Page, frame: FrameLocator, testInfo: TestInfo) {
  const next = page.waitForEvent('download')
  await frame.locator('.artboard-root').press('Control+s')
  const download = await next
  const path = testInfo.outputPath(`${++saves}-${download.suggestedFilename()}`)
  await download.saveAs(path)
  expect(download.suggestedFilename()).toMatch(/\.glad$/)
  return await gladDocument(await readFile(path))
}

/** everything but the save's timestamps */
const content = (doc: ArtboardDocument) => {
  const { updatedAt: _u, createdAt: _c, ...rest } = doc
  return rest
}

const flat = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((el) => [el, ...(el.type === 'group' ? flat(el.children) : [])])
const texts = (doc: ArtboardDocument) =>
  doc.pages.flatMap((p) => flat(p.elements)).filter((el): el is TextElement => el.type === 'text')
const byId = (doc: ArtboardDocument, id: string) =>
  doc.pages.flatMap((p) => flat(p.elements)).find((el) => el.id === id)

/**
 * Choose an item's second option in the panel (the first is the current one, when there is
 * one) once its preview shows; answers the option id.
 */
async function choose(panel: Locator, item: DesignItem): Promise<string> {
  const section = panel.locator(`[data-design-item="${item}"]`)
  if ((await section.locator('[data-design-options]').count()) === 0)
    await section.getByRole('button').first().click()
  await expect(section.locator('[data-style-preview="ready"]').first()).toBeVisible({
    timeout: 30_000,
  })
  const option = section.locator('[data-design-option][aria-pressed="false"]').first()
  const id = (await option.getAttribute('data-design-option'))!
  await option.click()
  await expect(section.locator(`[data-design-option="${id}"]`)).toHaveAttribute(
    'aria-pressed',
    'true',
    { timeout: 30_000 },
  )
  return id
}

test.beforeEach(async ({ page }) => {
  saves = 0
  await fallbackFileApis(page)
  await page.goto('/')
})

test('colour, then fonts, then lines change a template one undo step each', async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000)
  const frame = await openTemplate(page, DESIGN)
  const original = await saved(page, frame, testInfo)
  expect(original.design).toBeUndefined()
  const panel = await designPanel(frame)
  await expect(panel.locator('[data-design-item="colour"] [data-option]')).toHaveText('As designed')

  const colour = await choose(panel, 'colour')
  const coloured = await saved(page, frame, testInfo)
  expect(coloured.design?.items).toEqual({ colour })
  // the colour changed the page, not the fonts
  expect(coloured.pages.map((p) => p.background)).not.toEqual(
    original.pages.map((p) => p.background),
  )
  expect(texts(coloured).map((t) => t.fontFamily)).toEqual(texts(original).map((t) => t.fontFamily))

  const fonts = await choose(panel, 'fonts')
  const fonted = await saved(page, frame, testInfo)
  expect(fonted.design?.items).toEqual({ colour, fonts })
  expect(texts(fonted).map((t) => t.fontFamily)).not.toEqual(
    texts(coloured).map((t) => t.fontFamily),
  )
  // the fonts left the colours alone
  expect(fonted.pages.map((p) => p.background)).toEqual(coloured.pages.map((p) => p.background))
  expect(texts(fonted).map((t) => t.color)).toEqual(texts(coloured).map((t) => t.color))

  const lines = await choose(panel, 'lines')
  const lined = await saved(page, frame, testInfo)
  expect(lined.design?.items).toEqual({ colour, fonts, lines })
  expect(texts(lined).map((t) => t.fontFamily)).toEqual(texts(fonted).map((t) => t.fontFamily))
  await expect(panel.locator('[data-design-item="fonts"] [data-option]')).not.toHaveText(
    'As designed',
  )

  // one undo each, back to the template as it opened
  const undo = frame.getByRole('button', { name: 'Undo', exact: true })
  await undo.click()
  expect(content(await saved(page, frame, testInfo))).toEqual(content(fonted))
  await undo.click()
  expect(content(await saved(page, frame, testInfo))).toEqual(content(coloured))
  await undo.click()
  expect(content(await saved(page, frame, testInfo))).toEqual(content(original))
})

test("back to the template's design restores it in one undo step", async ({ page }, testInfo) => {
  test.setTimeout(180_000)
  const frame = await openTemplate(page, DESIGN)
  const original = await saved(page, frame, testInfo)
  const panel = await designPanel(frame)
  await choose(panel, 'fonts')
  const changed = await saved(page, frame, testInfo)
  expect(changed.design).toBeDefined()
  const back = panel.locator('[data-back-to-template]')
  await expect(back).not.toHaveAttribute('aria-disabled', 'true')
  await back.click()
  await expect(panel.locator('[data-design-item="fonts"] [data-option]')).toHaveText(
    'As designed',
    { timeout: 30_000 },
  )
  const restored = await saved(page, frame, testInfo)
  expect(restored.design).toBeUndefined()
  expect(restored.template).toBe(original.template)
  expect(texts(restored).map((t) => [t.text, t.fontFamily])).toEqual(
    texts(original).map((t) => [t.text, t.fontFamily]),
  )
  await frame.locator('.artboard-root').press('Control+z')
  expect(content(await saved(page, frame, testInfo))).toEqual(content(changed))

  // a blank design does not know a template: the action says why it cannot be used
  await page.goto('/')
  await page.locator('.create-card.design').click()
  const blank = await artboard(page)
  const blankBack = (await designPanel(blank)).locator('[data-back-to-template]')
  await expect(blankBack).toHaveAttribute('aria-disabled', 'true')
  await expect(blankBack).toHaveAttribute('title', /not made from a template/)
})

test('change layout from the Design panel opens the template library', async ({ page }) => {
  const frame = await openTemplate(page, DESIGN)
  const panel = await designPanel(frame)
  await panel.locator('[data-change-layout]').click()
  const library = frame.locator('[data-template-library]')
  await expect(library).toBeVisible({ timeout: 30_000 })
  await expect(library.getByTestId('template-card').first()).toBeVisible({ timeout: 30_000 })
})

test('reset design returns a hand-edited element to the design items', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000)
  const frame = await openTemplate(page, DESIGN)
  const original = await saved(page, frame, testInfo)
  const titleId = texts(original).find((t) => t.role === 'title')!.id
  const title = frame.locator(`.artboard-viewport [data-el-id="${titleId}"]`)
  // no items yet: Reset design is there (the panel could record some) but greyed
  await title.click({ button: 'right' })
  const reset = frame.getByRole('menuitem', { name: 'Reset design' })
  await expect(reset).toBeDisabled()
  await frame.locator('.artboard-root').press('Escape')

  await choose(await designPanel(frame), 'fonts')
  const changed = await saved(page, frame, testInfo)
  // by hand: a bold title (the fonts item sets its weight)
  await title.click()
  await frame.getByRole('button', { name: 'Bold', exact: true }).first().click()
  const edited = await saved(page, frame, testInfo)
  expect((byId(edited, titleId) as TextElement).custom).toBeTruthy()
  for (const close of await page.locator('#notices').getByRole('button').all())
    await close.click({ timeout: 2000 }).catch(() => {})
  await title.click({ button: 'right' })
  await reset.click()
  const restored = await saved(page, frame, testInfo)
  const before = byId(changed, titleId) as TextElement
  const after = byId(restored, titleId) as TextElement
  expect(after.custom).toBeUndefined()
  expect([after.fontFamily, after.fontWeight]).toEqual([before.fontFamily, before.fontWeight])
})

test('a deck with changed design items exports to PPTX and PDF', async ({ page }, testInfo) => {
  test.setTimeout(240_000)
  const frame = await openTemplate(page, DECK)
  const panel = await designPanel(frame)
  await choose(panel, 'fonts')
  await choose(panel, 'colour')
  const doc = await saved(page, frame, testInfo)
  // the deck's theme follows the fonts
  const heading = doc.theme?.fonts.major
  expect(heading).toBeTruthy()
  for (const format of ['PowerPoint', 'PDF']) {
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: /^Export design/ }).click()
    const dialog = frame.getByRole('dialog', { name: 'Export' })
    await dialog.getByTitle(`Export as ${format}`).click()
    const next = page.waitForEvent('download')
    await dialog.getByRole('button', { name: 'Export', exact: true }).click()
    const download = await next
    expect(await download.failure()).toBeNull()
    const path = testInfo.outputPath(download.suggestedFilename())
    await download.saveAs(path)
    const bytes = await readFile(path)
    if (format === 'PDF') {
      expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
      continue
    }
    const { unzipSync, strFromU8 } = await import('fflate')
    const files = unzipSync(new Uint8Array(bytes))
    expect(Object.keys(files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(6)
    expect(strFromU8(files['ppt/theme/theme1.xml']!)).toContain(heading!)
    await expect(frame.getByText(/could not be exported/)).toHaveCount(0)
  }
})
