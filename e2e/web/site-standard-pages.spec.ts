// SPDX-License-Identifier: Apache-2.0
// A website's standard pages (docs/spec/editors/website-app.md, Standard pages).
import { expect, test, type FrameLocator, type Page as PwPage } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { createDocument, createPage, createText } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument, GroupElement } from '../../packages/artboard/src/types'
import { dropFile, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.beforeEach(async ({ page }) => {
  // the pages bar (the Standard pages block, the generated pages) starts folded in a window
  // under 720 px tall, as the editor's frame is here (readPagesCollapsed, uiState.svelte.ts)
  await page.addInitScript(() => localStorage.setItem('gladoffice.artboard.pagesCollapsed', '0'))
  await fallbackFileApis(page)
  await page.goto('/')
})

const band = (id: string, section: 'nav' | 'hero' | 'footer', y: number, text: string) =>
  ({
    id,
    type: 'group',
    x: 0,
    y,
    width: 1440,
    height: 120,
    rotation: 0,
    opacity: 1,
    role: 'section',
    section,
    children: [
      createText({
        id: `${id}-t`,
        text,
        x: 80,
        y: y + 40,
        role: section === 'hero' ? 'title' : section === 'nav' ? 'brand' : 'footer',
      }),
    ],
  }) as GroupElement

/** a small website: Home (header, hero, footer) and About, plus what `extra` adds */
function site(extra: (d: ArtboardDocument) => void = () => {}): ArtboardDocument {
  const d = {
    ...createDocument({ width: 1440, height: 900, name: 'Pottery' }),
    kind: 'site' as const,
  }
  d.pages.push(createPage())
  d.pages[0]!.name = 'Home'
  d.pages[0]!.role = 'home'
  d.pages[0]!.elements = [
    band('nav', 'nav', 0, 'Clay Studio'),
    band('hero', 'hero', 120, 'Hand-thrown bowls'),
    band('foot', 'footer', 760, '© Clay Studio'),
  ]
  d.pages[1]!.name = 'About'
  d.pages[1]!.role = 'about'
  d.pages[1]!.elements = [createText({ id: 'about-t', text: 'About us', x: 80, y: 80 })]
  extra(d)
  return d
}

async function open(page: PwPage, doc: ArtboardDocument): Promise<FrameLocator> {
  await dropFile(page, 'Pottery.glad', gladBytes(doc), GLAD_MIME)
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  await expect(frame.locator('[data-el-id="hero-t"]').first()).toBeVisible({ timeout: 30_000 })
  return frame
}

const generated = (frame: FrameLocator) => frame.locator('[data-page-thumb][data-auto-generated]')

async function exportZip(page: PwPage, frame: FrameLocator): Promise<string[]> {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const exporter = frame.getByRole('dialog', { name: 'Export' })
  await exporter.getByTitle('Export as HTML').click()
  const next = page.waitForEvent('download')
  await exporter.getByRole('button', { name: 'Export', exact: true }).click()
  const zip = unzipSync(new Uint8Array(await readFile((await (await next).path())!)))
  return Object.keys(zip).filter((name) => name.endsWith('.html'))
}

test('standard pages are off by default and turning them on shows Auto-generated pages', async ({
  page,
}) => {
  const frame = await open(page, site())
  const block = frame.locator('[data-standard-pages]')
  await expect(block.locator('[data-standard-article]')).not.toBeChecked()
  await expect(block.locator('[data-standard-lists]')).not.toBeChecked()
  await expect(generated(frame)).toHaveCount(0)
  await block.locator('[data-standard-article]').check()
  await expect(generated(frame)).toHaveCount(2)
  await expect(generated(frame).first()).toHaveAttribute('data-page-id', 'standard-article')
  await block.locator('[data-standard-lists]').check()
  await expect(generated(frame)).toHaveCount(3)
  await expect(frame.getByText('Auto-generated').first()).toBeVisible()
  // the generated page copies the home page's header
  await generated(frame).first().click()
  await expect(frame.locator('[data-el-id="standard-article-h-nav-t"]').first()).toBeVisible()
})

test('convert to ordinary page makes a generated page editable', async ({ page }) => {
  const frame = await open(
    page,
    site((d) => (d.site = { standardPages: { article: true } })),
  )
  await expect(generated(frame)).toHaveCount(2)
  await generated(frame).first().click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Convert to ordinary page' }).click()
  // the Article is now an ordinary page (the template-defined one); Page not found stays
  await expect(generated(frame)).toHaveCount(1)
  await expect(generated(frame)).toHaveAttribute('data-page-id', 'standard-404')
  await expect(frame.locator('[data-page-thumb]')).toHaveCount(4)
})

test('the export holds only the standard pages that are on', async ({ page }) => {
  const frame = await open(
    page,
    site((d) => {
      d.site = { standardPages: { article: true } }
      const post = createPage()
      post.name = 'First firing'
      post.role = 'article'
      post.post = { date: '2026-11-20', category: 'Workshops', tags: ['clay'] }
      post.elements = [
        createText({ id: 'post-t', text: 'First firing', role: 'title', x: 80, y: 80 }),
      ]
      d.pages.push(post)
    }),
  )
  // the post is an article page of its own, so only Page not found is generated
  await expect(generated(frame)).toHaveCount(1)
  await expect(generated(frame)).toHaveAttribute('data-page-id', 'standard-404')
  await expect(frame.locator('[data-page-thumb][data-page-id="standard-article"]')).toHaveCount(0)
  const article = await exportZip(page, frame)
  expect(article).toContain('404.html')
  expect(article).not.toContain('blog/index.html')
  expect(article.some((f) => f.startsWith('article'))).toBe(false)
  await frame.locator('[data-standard-lists]').check()
  await expect(generated(frame)).toHaveCount(2)
  const both = await exportZip(page, frame)
  expect(both).toEqual(
    expect.arrayContaining([
      '404.html',
      'blog/index.html',
      'category/workshops/index.html',
      'tag/clay/index.html',
    ]),
  )
  await frame.locator('[data-standard-lists]').uncheck()
  await frame.locator('[data-standard-article]').uncheck()
  const off = await exportZip(page, frame)
  expect(off.sort()).toEqual(['about.html', 'blog/first-firing/index.html', 'index.html'])
})

test('a post date is the shared date field: typed in the language order, picked from the month grid by keys', async ({
  page,
}) => {
  const frame = await open(
    page,
    site((d) => {
      const post = createPage()
      post.name = 'First firing'
      post.role = 'article'
      post.post = { date: '2026-11-20' }
      d.pages.push(post)
    }),
  )
  const details = async () => {
    await frame.locator('[data-page-thumb]').nth(2).click({ button: 'right' })
    await frame.getByRole('menuitem', { name: 'Post details…' }).click()
    return frame.getByRole('dialog', { name: 'Post details' })
  }
  let dialog = await details()
  // no native date input (docs/spec/shell.md, Dates are a shared field)
  await expect(dialog.locator('input[type="date"]')).toHaveCount(0)
  const date = dialog.getByRole('textbox', { name: 'Date', exact: true })
  await expect(date).toHaveValue('11/20/2026')
  await date.fill('11/28/2026')
  await date.press('Tab')
  await expect(date).toHaveValue('11/28/2026')
  // the month grid: kept in the window, moved by keys, Escape closes it but not the dialog
  await dialog.getByRole('button', { name: 'Choose a date' }).click()
  const grid = frame.getByRole('grid')
  await expect(grid.locator('[aria-selected="true"]')).toHaveText('28')
  const box = (await frame.locator('.date-field-pop').boundingBox())!
  const width = page.viewportSize()!.width
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(width)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('PageDown')
  await page.keyboard.press('Escape')
  await expect(grid).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Choose a date' }).click()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('PageDown')
  await page.keyboard.press('Enter')
  await expect(grid).toHaveCount(0)
  await expect(date).toHaveValue('12/29/2026')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  dialog = await details()
  await expect(dialog.getByRole('textbox', { name: 'Date', exact: true })).toHaveValue('12/29/2026')
})
