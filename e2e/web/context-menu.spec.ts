// SPDX-License-Identifier: Apache-2.0
// Editors that draw their own context menu must suppress the browser's, or
// both appear at once. Editors without one keep the native menu.
import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import {
  editor,
  fallbackFileApis,
  openFile,
  openInCompatibilityMode,
  repoRoot,
  type EditorRoot,
  type Kind,
} from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function rightClick(
  page: Page,
  frame: EditorRoot,
  target: string,
  modifiers: ('Shift' | 'Control')[] = [],
  at?: (box: { width: number; height: number }) => { x: number; y: number },
): Promise<boolean> {
  const box = at ? await frame.locator(target).first().boundingBox() : null
  await frame
    .locator(target)
    .first()
    .evaluate(() => {
      const record = window as Window & { __contextMenuPrevented?: boolean }
      delete record.__contextMenuPrevented
      window.addEventListener(
        'contextmenu',
        (event) => {
          record.__contextMenuPrevented = event.defaultPrevented
        },
        { once: true },
      )
    })
  await frame
    .locator(target)
    .first()
    .click({ button: 'right', position: at ? at(box!) : { x: 60, y: 20 }, modifiers })
  return frame
    .locator(target)
    .first()
    .evaluate(
      () =>
        (window as Window & { __contextMenuPrevented?: boolean }).__contextMenuPrevented === true,
    )
}

const custom: {
  kind: Kind
  open: () => (page: Page) => Promise<void>
  target: string
  item: string
  at?: (box: { width: number; height: number }) => { x: number; y: number }
}[] = [
  {
    kind: 'docs',
    open: () => (page) =>
      openFile(page, resolve(repoRoot, 'apps/docs/tests/pagination-corpus/docx/kitchen-sink.docx')),
    target: '.tiptap p',
    item: 'New Comment',
  },
  {
    kind: 'slides',
    // GenOffice Slides' context menu: compatibility mode
    open: () => (page) =>
      openInCompatibilityMode(
        page,
        resolve(repoRoot, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx'),
      ),
    // An empty spot inside the centred slide; the Konva canvas itself extends
    // under the ribbon, so aim within the visible stage.
    target: '.stage-wrap',
    at: (box) => ({ x: box.width * 0.72, y: box.height * 0.62 }),
    item: 'New Slide',
  },
  {
    kind: 'sheets',
    open: () => (page) => page.getByRole('button', { name: 'New Sheet', exact: true }).click(),
    target: '#univer-container canvas',
    item: 'Copy',
  },
]

for (const item of custom) {
  test(`${item.kind}: its own context menu replaces the browser menu`, async ({ page }) => {
    await item.open()(page)
    const frame = await editor(page, item.kind)
    await page.waitForTimeout(1000)
    expect(await rightClick(page, frame, item.target, [], item.at)).toBe(true)
    await expect(frame.getByText(item.item, { exact: true }).first()).toBeVisible()
  })
}

test('docs: Shift+right-click keeps the browser menu for native spelling suggestions', async ({
  page,
}) => {
  await openFile(
    page,
    resolve(repoRoot, 'apps/docs/tests/pagination-corpus/docx/kitchen-sink.docx'),
  )
  const frame = await editor(page, 'docs')
  await page.waitForTimeout(1000)
  expect(await rightClick(page, frame, '.tiptap p', ['Shift'])).toBe(false)
  await expect(frame.getByText('New Comment', { exact: true })).toHaveCount(0)
})

test('code: without its own menu the browser menu stays available', async ({ page }) => {
  await page.getByRole('button', { name: 'New Text', exact: true }).click()
  const frame = await editor(page, 'code')
  expect(await rightClick(page, frame, '.cm-content')).toBe(false)
})
