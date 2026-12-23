// SPDX-License-Identifier: Apache-2.0
// Save, Undo and Redo right after File in every editor (docs/spec/shell.md, Quick access).
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  editor,
  fallbackFileApis,
  imageToolReady,
  insertSlideShape,
  type EditorRoot,
} from './helpers'

type Card =
  'code' | 'docs' | 'sheets' | 'slides' | 'design' | 'web' | 'pdf' | 'music' | 'svg' | 'image'
const frameKind = (card: Card) => (card === 'web' ? 'design' : card)

/** One undoable edit per editor, and how to see it is gone again. */
const cases: Record<
  Card,
  { name: string; edit(root: EditorRoot, page: Page): Promise<void>; savedAtStart?: boolean }
> = {
  code: {
    name: 'Code & Text',
    async edit(root, page) {
      await root.locator('.cm-content').first().click()
      await page.keyboard.type('quick')
    },
  },
  docs: {
    name: 'Docs',
    async edit(root, page) {
      await root.locator('.editor-scroll .tiptap').first().click()
      await page.keyboard.type('quick')
    },
  },
  sheets: {
    name: 'Sheets',
    async edit(root, page) {
      const cell = root.locator('#univer-container [contenteditable="true"]').first()
      await expect(cell).toBeAttached({ timeout: 60_000 })
      await cell.focus()
      await page.keyboard.type('42')
      await page.keyboard.press('Enter')
    },
  },
  slides: {
    name: 'Slides',
    async edit(root, page) {
      await page.keyboard.press('Escape')
      await root.getByRole('button', { name: 'Elements', exact: true }).first().click()
      await insertSlideShape(root as never, 'rect')
    },
  },
  design: {
    name: 'Design',
    async edit(root, page) {
      await page.keyboard.press('Escape')
      await root.getByRole('button', { name: 'Elements', exact: true }).first().click()
      await insertSlideShape(root as never, 'rect')
    },
  },
  web: {
    name: 'Website & App',
    async edit(root, page) {
      await page.keyboard.press('Escape')
      await root.getByRole('button', { name: 'Elements', exact: true }).first().click()
      await insertSlideShape(root as never, 'rect')
    },
  },
  pdf: {
    name: 'PDF',
    async edit(root) {
      await root.getByTestId('home-rotate').click()
      await root.getByTestId('rotate-right').click()
    },
  },
  music: {
    name: 'Music',
    // the starter score is content no file holds yet
    savedAtStart: false,
    async edit(root) {
      const tempo = root.getByLabel('Tempo', { exact: true })
      await tempo.fill('101')
      await tempo.press('Enter')
      await expect(tempo).toHaveValue('101')
    },
  },
  svg: {
    name: 'SVG Vector',
    async edit(root, page) {
      // a rectangle drawn on the blank artboard
      await root.getByRole('button', { name: 'Rectangle', exact: true }).click()
      const box = (await root.locator('.canvas-viewport').boundingBox())!
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      await page.mouse.move(x - 40, y - 30)
      await page.mouse.down()
      await page.mouse.move(x + 40, y + 30, { steps: 5 })
      await page.mouse.up()
    },
  },
  image: {
    name: 'Image',
    async edit(root, page) {
      // a brush stroke across the blank canvas
      await page.keyboard.press('b')
      await imageToolReady(root as Locator, 'brush')
      const box = (await root.locator('[data-pe-canvas]').boundingBox())!
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      await page.mouse.move(x - 40, y)
      await page.mouse.down()
      await page.mouse.move(x + 40, y, { steps: 5 })
      await page.mouse.up()
    },
  },
}

async function open(page: Page, card: Card): Promise<EditorRoot> {
  await page.goto('/')
  await page.locator(`.create-card[data-kind="${card}"]`).click()
  const root = await editor(page, frameKind(card))
  await expect(root.locator('.gladoffice-quick-access')).toBeVisible({ timeout: 60_000 })
  return root
}

/** File's box and the group's, on the page (an island's frame offset added). */
async function boxes(page: Page, card: Card, root: EditorRoot) {
  let offset = { x: 0, y: 0 }
  if (card !== 'code' && card !== 'music' && card !== 'svg' && card !== 'image')
    offset = await page
      .locator(`iframe[data-editor-kind="${frameKind(card)}"]`)
      .last()
      .evaluate((el) => {
        const box = el.getBoundingClientRect()
        return { x: box.left + el.clientLeft, y: box.top + el.clientTop }
      })
  const found = await root.locator('.gladoffice-file-menu-trigger').evaluate((el) => {
    const file = el.getBoundingClientRect()
    const group = el
      .closest('.gladoffice-file-row')!
      .querySelector('.gladoffice-quick-access')!
      .getBoundingClientRect()
    return { file: [file.left, file.right, file.top], group: [group.left, group.right, group.top] }
  })
  return {
    file: [found.file[0]! + offset.x, found.file[1]! + offset.x, found.file[2]! + offset.y],
    group: [found.group[0]! + offset.x, found.group[1]! + offset.x, found.group[2]! + offset.y],
  }
}

for (const language of ['en', 'ar'])
  test(`quick access sits right after File at the same place in every editor in ${language}`, async ({
    page,
  }) => {
    test.slow()
    await page.setViewportSize({ width: 1440, height: 900 })
    await fallbackFileApis(page)
    await page.addInitScript(
      (value) => localStorage.setItem('gladoffice.ui.language', value),
      language,
    )
    const gaps: Record<string, number[]> = {}
    for (const card of Object.keys(cases) as Card[]) {
      const root = await open(page, card)
      const { file, group } = await boxes(page, card, root)
      // the gap after File's box toward the inline end, and the group's top
      const gap = language === 'ar' ? file[0]! - group[1]! : group[0]! - file[1]!
      gaps[card] = [gap, group[2]! - file[2]!, file[0]!]
    }
    for (const [card, [gap, top]] of Object.entries(gaps)) {
      expect(Math.abs(gap - gaps.code![0]!), `${card} gap`).toBeLessThanOrEqual(0.5)
      expect(Math.abs(top - gaps.code![1]!), `${card} top`).toBeLessThanOrEqual(0.5)
    }
  })

for (const [card, item] of Object.entries(cases) as [Card, (typeof cases)[Card]][])
  test(`${item.name}: quick access sits right after File, undoes an edit and enables Save`, async ({
    page,
  }) => {
    test.slow()
    await page.setViewportSize({ width: 1280, height: 800 })
    await fallbackFileApis(page)
    const root = await open(page, card)
    const group = root.locator('.gladoffice-quick-access')
    const save = group.getByRole('button', { name: 'Save', exact: true })
    const undo = group.getByRole('button', { name: 'Undo', exact: true })
    const redo = group.getByRole('button', { name: 'Redo', exact: true })
    // the row's next element after File is the group
    expect(
      await root.locator('.gladoffice-file-menu-trigger').evaluate((el) => {
        const row = el.closest('.gladoffice-file-row')!
        const next = [...row.querySelectorAll('.gladoffice-file-menu, .gladoffice-quick-access')]
        return next.map((n) => n.className.split(' ')[0])
      }),
    ).toEqual(['gladoffice-file-menu', 'gladoffice-quick-access'])
    // the tip names the shortcut: the native tooltip, or the ScreenTip in Docs, Sheets and PDF
    expect(
      await undo.evaluate((el) => el.getAttribute('title') ?? el.getAttribute('data-tip')),
    ).toMatch(/^Undo \((Ctrl\+Z|⌘Z)\)$/)
    // a new document: nothing to undo; Save waits for content
    await expect(undo).toBeDisabled()
    await expect(redo).toBeDisabled()
    if (item.savedAtStart === false) await expect(save).toBeEnabled()
    else await expect(save).toBeDisabled()
    await item.edit(root, page)
    await expect(undo).toBeEnabled()
    await expect(save).toBeEnabled()
    // the enabled button shows the pointer
    expect(await undo.evaluate((el) => getComputedStyle(el).cursor)).toBe('pointer')
    await undo.click()
    await expect(redo).toBeEnabled()
    // light and dark screenshots of the File row, when asked for (a review folder)
    const dir = process.env.GLADOFFICE_QUICK_ACCESS_SHOTS
    if (!dir) return
    await mkdir(dir, { recursive: true })
    for (const theme of ['light', 'dark'] as const) {
      // no stored choice: the shell follows the system's scheme
      await page.emulateMedia({ colorScheme: theme })
      await page.waitForTimeout(600)
      await root
        .locator('.gladoffice-file-row')
        .first()
        .screenshot({ path: resolve(dir, `${card}-${theme}.png`) })
    }
  })

// docs/spec/shell.md, Editor families › Library button
test('image: the library button sits right after quick access', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await fallbackFileApis(page)
  const root = await open(page, 'image')
  const library = root.locator('[data-pe-library-button]')
  await expect(library).toBeVisible()
  await expect(library).toHaveAttribute('title', 'Insert from image library')
  await expect(library).toContainText('Image library')
  // the element after the quick access group in the File row
  expect(
    await root
      .locator('.gladoffice-file-row .gladoffice-quick-access')
      .evaluate((el) => el.nextElementSibling?.hasAttribute('data-pe-library-button')),
  ).toBe(true)
  // it opens the shell's image library to insert into this tab (libraries.md, 3)
  await library.click()
  await expect(page.locator('#library-dialog')).toHaveAttribute('data-library', 'pictures')
  await expect(page).toHaveURL(/#\/image-lib\?insert=/)
})

test('svg: the library button sits right after quick access', async ({ page }) => {
  test.slow()
  await page.setViewportSize({ width: 1280, height: 800 })
  await fallbackFileApis(page)
  const root = await open(page, 'svg')
  // File, Quick access, then the library button (shell.md, Editor families › Library button)
  const order = await root
    .locator('.gladoffice-file-row')
    .first()
    .evaluate((row) =>
      [
        ...row.querySelectorAll(
          '.gladoffice-file-menu, .gladoffice-quick-access, [data-library-button]',
        ),
      ].map((n) => (n.hasAttribute('data-library-button') ? 'library' : n.className.split(' ')[0])),
    )
  expect(order).toEqual(['gladoffice-file-menu', 'gladoffice-quick-access', 'library'])
  const button = root.locator('[data-library-button]')
  await expect(button).toHaveText('Assets')
  await expect(button).toHaveAttribute('title', 'Insert from SVG asset library')
  const group = await root.locator('.gladoffice-quick-access').boundingBox()
  const box = (await button.boundingBox())!
  expect(box.x).toBeGreaterThan(group!.x + group!.width - 1)
  expect(box.x - (group!.x + group!.width)).toBeLessThan(16)
  // it opens the SVG assets in insert mode: a chosen asset joins this drawing as one group
  await button.click()
  const dialog = page.locator('#library-dialog')
  await expect(dialog).toBeVisible()
  await dialog.locator('[data-svg-asset]').first().click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(root.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled()
})

// docs/spec/shell.md, Editor families › Library button
test('music: the library button sits right after quick access', async ({ page }) => {
  test.slow()
  await page.setViewportSize({ width: 1440, height: 900 })
  await fallbackFileApis(page)
  const root = await open(page, 'music')
  const library = root.locator('.music-toolbar [data-music-library]')
  await expect(library).toBeVisible()
  // the next element after quick access, a link with its icon, short label and tooltip
  expect(
    await library.evaluate((el) => {
      // the button's group label for command search draws no box (display: contents)
      const item = el.parentElement!.classList.contains('music-toolbar-item')
        ? el.parentElement!
        : el
      const before = item.previousElementSibling
      return {
        after: before?.classList.contains('gladoffice-quick-access'),
        shared: el.classList.contains('gladoffice-library-button'),
        gap: el.getBoundingClientRect().left - before!.getBoundingClientRect().right,
        icon: el.querySelector('svg')?.getBoundingClientRect().width,
      }
    }),
  ).toEqual({ after: true, shared: true, gap: 8, icon: 16 })
  await expect(library).toHaveAttribute('href', '#/music-lib')
  await expect(library).toHaveAttribute('title', 'Open a piece from the music library')
  await expect(library.locator('.gladoffice-library-button-label')).toHaveText('Library')
  // a phone hides the label; the name stays
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(library.locator('.gladoffice-library-button-label')).toBeHidden()
  await expect(
    root.getByRole('link', { name: 'Library: Open a piece from the music library', exact: true }),
  ).toBeVisible()
  await page.setViewportSize({ width: 1440, height: 900 })
  await library.click()
  await expect(page.locator('dialog.music-library')).toBeVisible({ timeout: 30_000 })
})

// docs/spec/shell.md, Editor families › Library button
test('audio: the library button sits right after quick access', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.audio').click()
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  const row = root.locator('.gladoffice-file-row')
  await expect(row.locator('.gladoffice-quick-access')).toBeVisible()
  const library = row.locator('[data-au-sounds]')
  await expect(library).toHaveClass(/gladoffice-library-button/)
  await expect(library).toHaveAttribute('title', 'Sound effects')
  // the next thing after Quick access in the row
  expect(
    await row.evaluate((el) => {
      const quick = el.querySelector('.gladoffice-quick-access')!
      return !!quick.nextElementSibling?.querySelector('[data-au-sounds]')
    }),
  ).toBe(true)
  const quick = (await row.locator('.gladoffice-quick-access').boundingBox())!
  const box = (await library.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(quick.x + quick.width - 1)
  expect(box.x - (quick.x + quick.width)).toBeLessThan(16)
})
