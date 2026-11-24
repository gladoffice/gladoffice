// SPDX-License-Identifier: Apache-2.0
// Keeping content in Design and Website & App (docs/spec/template-semantics.md, Keeping
// content): a design's or website's text and pictures survive a template of their kind
// from the Templates panel, whose tiles draw the page's own content once switched to it
// (Preview); text with no slot goes to a new page when it is three texts or more (less
// stays in the notes), and one undo brings the document back.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { createDocument, createImage, createText } from '../../packages/artboard/src/utils/factory'
import { dropFile, fallbackFileApis, repoRoot, saveDownload } from './helpers'
import { GLAD_MIME, gladBytes, gladDocument } from './glad-file'

const FLYER = 'Aangan Diya Color Notebook'
const SITE = 'Cusco Andean Weavers Cooperative Website'
const PNG = `data:image/png;base64,${readFileSync(resolve(repoRoot, 'apps/web/public/icon-192.png')).toString('base64')}`

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function openDesign(page: Page, name: string, doc: object): Promise<FrameLocator> {
  await dropFile(page, name, gladBytes(doc), GLAD_MIME)
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  // the pages bar, for the page thumbnails
  const show = frame.getByTitle('Show pages')
  if (await show.isVisible()) await show.click()
  return frame
}

/** the Templates panel, searched for one template; its tile */
async function templateTile(frame: FrameLocator, name: string) {
  const search = frame.getByPlaceholder('Search templates')
  await expect(async () => {
    if (!(await search.isVisible()))
      await frame.getByRole('button', { name: 'Templates', exact: true }).click()
    await expect(search).toBeVisible({ timeout: 2000 })
  }).toPass()
  await search.fill(name)
  const tile = frame.locator('button').filter({ hasText: name }).first()
  await expect(tile).toBeVisible({ timeout: 60_000 })
  return tile
}

/** the panel's preview switch: tiles drawn with the page's own content */
async function showMyContent(frame: FrameLocator) {
  const preview = frame.locator('[data-template-preview]')
  await expect(preview).toBeVisible()
  await preview.getByRole('button', { name: 'My content' }).click()
  await expect(preview.getByRole('button', { name: 'My content' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
}

type SavedElement = { type: string; text?: string; src?: string; children?: SavedElement[] }
type Saved = {
  kind?: string
  pages: { elements: SavedElement[] }[]
}
// A template may nest the kept text inside its own groups, so walk the tree.
const textsOf = (els: SavedElement[]): string[] =>
  els.flatMap((e) => [
    ...(e.type === 'text' && e.text ? [e.text] : []),
    ...textsOf(e.children ?? []),
  ])
const savedTexts = (doc: Saved, page: number) => textsOf(doc.pages[page]!.elements)

test("applying a design template keeps a design's content", async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Jazz flyer', width: 794, height: 1123 })
  doc.kind = 'design'
  const extra = [
    'Extra one: the bar stays open late and the kitchen serves small plates.',
    'Extra two: tickets at the door, members free, students half price.',
    'Extra three: the last set starts at eleven and ends with a jam session.',
  ]
  doc.pages[0]!.elements = [
    createText({ text: 'Jazz night', x: 40, y: 40, width: 700, height: 120, fontSize: 96 }),
    createText({ text: 'Harbour Hall', x: 40, y: 170, width: 700, height: 50, fontSize: 40 }),
    createText({
      text: 'An evening of standards with the Harbour Trio, from eight until late.',
      x: 40,
      y: 600,
      width: 700,
      height: 90,
      fontSize: 28,
    }),
    ...extra.map((text, i) =>
      createText({ text, x: 40, y: 800 + i * 100, width: 700, height: 90, fontSize: 28 }),
    ),
    createImage({ src: PNG, x: 400, y: 240, width: 300, height: 300, naturalAspect: 1 }),
  ]
  const frame = await openDesign(page, 'Jazz.glad', doc)
  const pages = frame.locator('[data-page-thumb]')
  await expect(pages).toHaveCount(1)

  // the tile shows the template as it is, then, switched, with the page's own content
  const tile = await templateTile(frame, FLYER)
  await expect(tile.locator('[data-el-type="text"]').first()).toBeVisible({ timeout: 15_000 })
  await expect(tile).not.toContainText('Jazz night')
  await showMyContent(frame)
  await expect(tile).toContainText('Jazz night', { timeout: 15_000 })
  await expect(tile).toContainText('Harbour Hall')

  await tile.click()
  await frame.getByRole('button', { name: /Apply to this page/ }).click()
  await expect(frame.getByText(/^Template applied\. Text with no place/)).toBeVisible({
    timeout: 15_000,
  })

  // the page in the template's design, the text with no slot on a new page after it
  await expect(pages).toHaveCount(2)
  await expect(pages.nth(0)).toContainText('Jazz night')
  await expect(pages.nth(0)).toContainText('Harbour Hall')
  await expect(pages.nth(0).locator(`img[src="${PNG}"]`)).toHaveCount(1)
  const saved = (await gladDocument(
    (await saveDownload(page, testInfo, 'kept.glad')).bytes,
  )) as unknown as Saved
  expect(saved.pages).toHaveLength(2)
  const all = [...savedTexts(saved, 0), ...savedTexts(saved, 1)].join('\n')
  for (const text of [
    'Jazz night',
    'Harbour Hall',
    'An evening of standards with the Harbour Trio, from eight until late.',
    ...extra,
  ])
    expect(all).toContain(text)
  // no sample text of the template survives (it is in Hindi)
  expect(all).not.toMatch(/[ऀ-ॿ]/)

  // one undo brings the design back
  await frame.getByRole('button', { name: /^Undo/ }).first().click()
  await expect(pages).toHaveCount(1)
  await expect(pages.nth(0).locator('[data-el-type="text"]')).toHaveCount(6)
})

test("applying a website template keeps a site's content", async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Bakery', width: 1440, height: 900 })
  doc.kind = 'site'
  doc.pages[0]!.elements = [
    createText({ text: 'Bright Bakery', x: 80, y: 120, width: 1200, height: 120, fontSize: 96 }),
    createText({
      text: 'Bread baked at dawn',
      x: 80,
      y: 250,
      width: 1200,
      height: 60,
      fontSize: 40,
    }),
    createText({
      text: 'Rye, spelt and sourdough loaves from a wood-fired oven, every morning but Monday.',
      x: 80,
      y: 400,
      width: 1200,
      height: 80,
      fontSize: 28,
    }),
  ]
  doc.pages.push({
    id: 'visit',
    background: '#ffffff',
    elements: [
      createText({ text: 'Visit us', x: 80, y: 120, width: 1200, height: 120, fontSize: 96 }),
      createText({
        text: 'Open every day from seven until the bread runs out, on the corner of Mill Lane.',
        x: 80,
        y: 300,
        width: 1200,
        height: 80,
        fontSize: 28,
      }),
    ],
  })
  const frame = await openDesign(page, 'Bakery.glad', doc)
  const pages = frame.locator('[data-page-thumb]')
  await expect(pages).toHaveCount(2)

  const tile = await templateTile(frame, SITE)
  await showMyContent(frame)
  await expect(tile).toContainText('Bright Bakery', { timeout: 15_000 })
  await tile.click()
  await frame.getByRole('button', { name: /Apply to every page/ }).click()
  await expect(frame.getByText(/^Template applied/)).toBeVisible({ timeout: 15_000 })

  await expect(pages).toHaveCount(2)
  await expect(pages.nth(0)).toContainText('Bright Bakery')
  await expect(pages.nth(1)).toContainText('Visit us')
  const saved = (await gladDocument(
    (await saveDownload(page, testInfo, 'site.glad')).bytes,
  )) as unknown as Saved & { pages: { height?: number }[] }
  expect(saved.kind).toBe('site')
  expect(savedTexts(saved, 0)).toEqual(
    expect.arrayContaining([
      'Bright Bakery',
      'Bread baked at dawn',
      'Rye, spelt and sourdough loaves from a wood-fired oven, every morning but Monday.',
    ]),
  )
  expect(savedTexts(saved, 1)).toEqual(
    expect.arrayContaining([
      'Visit us',
      'Open every day from seven until the bread runs out, on the corner of Mill Lane.',
    ]),
  )
  // the template's long pages and design, none of its Spanish sample text
  expect(saved.pages[0]!.height).toBeGreaterThan(900)
  expect(savedTexts(saved, 0).join('\n')).not.toContain('Tejemos')

  await frame.getByRole('button', { name: /^Undo/ }).first().click()
  await expect(pages).toHaveCount(2)
  await expect(pages.nth(0).locator('[data-el-type="text"]')).toHaveCount(3)
})
