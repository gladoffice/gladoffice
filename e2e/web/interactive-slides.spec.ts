// SPDX-License-Identifier: Apache-2.0
// Interactive slides (docs/spec/editors/presentation.md, Interactive slides): number
// inputs and calculated results, inserted from Elements, live in Present and in the HTML
// export, still pictures of the defaults in PDF and PowerPoint.
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { strFromU8, unzipSync } from 'fflate'
import {
  createDocument,
  createFormControl,
  createText,
} from '../../packages/artboard/src/utils/factory'
import { dropFile, editor, fallbackFileApis } from './helpers'

/** the page on the canvas, not the rail's thumbnails */
const CANVAS = '.artboard-viewport [data-artboard-page]:not([data-page-thumb] *)'
import { independentlyReadPdfText } from './pdf-helpers'

/** a deck with price 10 and qty 2 and a result `price * qty` shown as "$20.00" */
async function openCalculator(page: Page) {
  const deck = createDocument({ width: 1280, height: 720, name: 'Calculator' })
  deck.kind = 'deck'
  deck.pages[0]!.elements = [
    createFormControl('number', {
      fieldName: 'price',
      label: 'Price',
      value: '10',
      x: 100,
      y: 100,
      width: 300,
      height: 90,
      fontSize: 24,
    }),
    createFormControl('number', {
      fieldName: 'qty',
      label: 'Quantity',
      value: '2',
      min: 0,
      max: 100,
      x: 100,
      y: 260,
      width: 300,
      height: 90,
      fontSize: 24,
    }),
    createText({
      text: '$20.00',
      calc: { formula: 'price * qty', decimals: 2, prefix: '$', suffix: '' },
      x: 600,
      y: 180,
      width: 500,
      height: 100,
      fontSize: 64,
      fontWeight: 700,
    }),
  ]
  await dropFile(
    page,
    'Calculator.glad',
    Buffer.from(JSON.stringify(deck)),
    'application/vnd.gladoffice+json',
  )
  return editor(page, 'slides')
}

async function exportAs(
  page: Page,
  frame: Awaited<ReturnType<typeof openCalculator>>,
  title: string,
  option?: string,
) {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle(title).click()
  if (option) await dialog.getByRole('button', { name: option }).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  return next
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('inserts a number input and a calculated result in a deck', async ({ page }) => {
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-insert-interactive="number"]').click()
  const input = frame.locator(`${CANVAS} .artboard-form input[type="number"]`)
  await expect(input).toHaveCount(1)
  await expect(input).toHaveValue('0')
  await expect(input).toHaveAttribute('name', 'input1')
  await frame.locator('[data-insert-interactive="result"]').click()
  // the result's formula is the first input's name: 0 with two decimals
  await expect(frame.locator(CANVAS).getByText('0.00', { exact: true })).toBeVisible()
})

test('typing in Present updates the result', async ({ page }) => {
  const frame = await openCalculator(page)
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const qty = frame.locator('[data-show-input] input[name="qty"]')
  await expect(qty).toBeEditable()
  await expect(frame.getByText('$20.00', { exact: true }).last()).toBeVisible()
  await qty.fill('5')
  await expect(frame.getByText('$50.00', { exact: true }).last()).toBeVisible()
  // the show's keys do not fire in the input; Escape leaves it, the next ends the show
  await qty.press('ArrowUp')
  await expect(qty).toHaveValue('6')
  await expect(frame.getByText('$60.00', { exact: true }).last()).toBeVisible()
  await qty.press('Escape')
  await expect(frame.locator('[data-show-ink]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(frame.locator('[data-show-ink]')).toHaveCount(0)
  // a new show starts at the defaults
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  await expect(frame.locator('[data-show-input] input[name="qty"]')).toHaveValue('2')
})

test('Present asks for the Escape lock in full screen and releases it when the show ends', async ({
  page,
  browserName,
}) => {
  // Keyboard Lock is Chromium's (docs/spec/editors/presentation.md, Escape in full screen).
  // A headless browser may grant the lock without holding the key back, so holding Escape
  // to leave full screen is covered by the unit tests only.
  test.skip(browserName !== 'chromium', 'Keyboard Lock is Chromium only')
  await page.addInitScript(() => {
    // only the top page may lock keys; the editor's frame asks through it
    const kb = (
      navigator as {
        keyboard?: { lock: (keys?: string[]) => Promise<void>; unlock: () => void }
      }
    ).keyboard
    if (window !== window.top || !kb) return
    const calls: string[] = []
    ;(window as { __escLock?: string[] }).__escLock = calls
    const lock = kb.lock.bind(kb)
    const unlock = kb.unlock.bind(kb)
    kb.lock = (keys?: string[]) => {
      calls.push(`lock:${(keys ?? []).join(',')}`)
      return lock(keys)
    }
    kb.unlock = () => {
      calls.push('unlock')
      return unlock()
    }
  })
  await page.goto('/')
  const calls = () => page.evaluate(() => (window as { __escLock?: string[] }).__escLock ?? [])
  const frame = await openCalculator(page)
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  await expect.poll(calls).toEqual(['lock:Escape'])
  // a short Escape in an input only leaves the input: the show stays full screen
  const qty = frame.locator('[data-show-input] input[name="qty"]')
  await qty.focus()
  await qty.press('Escape')
  await expect(qty).not.toBeFocused()
  await expect(frame.locator('[data-show-ink]')).toBeVisible()
  expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(true)
  // a short Escape with no input focused ends the show and releases the lock
  await page.keyboard.press('Escape')
  await expect(frame.locator('[data-show-ink]')).toHaveCount(0)
  await expect.poll(calls).toEqual(['lock:Escape', 'unlock'])
})

test('PDF and PPTX exports show the defaults', async ({ page }, testInfo) => {
  const frame = await openCalculator(page)
  const pdf = await exportAs(page, frame, 'Export as PDF')
  const pdfPath = testInfo.outputPath('calculator.pdf')
  await pdf.saveAs(pdfPath)
  const text = await independentlyReadPdfText(new Uint8Array(readFileSync(pdfPath)))
  expect(text).toContain('$20.00')
  expect(text).toContain('Quantity')

  const pptx = await exportAs(page, frame, 'Export as PowerPoint')
  const pptxPath = testInfo.outputPath('calculator.pptx')
  await pptx.saveAs(pptxPath)
  const slide = strFromU8(
    unzipSync(new Uint8Array(readFileSync(pptxPath)))['ppt/slides/slide1.xml']!,
  )
  expect(slide).toContain('$20.00')
  expect(slide).toContain('Price')
  expect(slide).toContain('>10<')
})

test('the HTML export updates the result as you type', async ({ page, context }, testInfo) => {
  const frame = await openCalculator(page)
  const download = await exportAs(page, frame, 'Export as HTML', 'Website folder (.zip)')
  const zipPath = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(zipPath)
  const files = unzipSync(new Uint8Array(readFileSync(zipPath)))
  const dir = testInfo.outputPath('site')
  for (const [name, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), bytes)
  }
  const exported = await context.newPage()
  const errors: string[] = []
  exported.on('pageerror', (e) => errors.push(e.message))
  await exported.goto(pathToFileURL(join(dir, 'index.html')).href)
  await expect(exported.getByText('$20.00', { exact: true })).toBeVisible()
  await exported.locator('input[name="price"]').fill('7.5')
  await expect(exported.getByText('$15.00', { exact: true })).toBeVisible()
  await exported.locator('input[name="qty"]').fill('500')
  // clamped to max 100
  await expect(exported.getByText('$750.00', { exact: true })).toBeVisible()
  expect(errors).toEqual([])
})

test('undo and redo insert and edit interactive elements', async ({ page }) => {
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-insert-interactive="number"]').click()
  await frame.locator('[data-insert-interactive="result"]').click()
  const canvas = frame.locator(CANVAS)
  await expect(canvas.getByText('0.00', { exact: true })).toBeVisible()
  // edit the formula: one undo step
  await frame.locator('[data-result-formula]').click()
  const formula = frame.getByRole('textbox', { name: 'Formula' })
  await formula.fill('input1 + 5')
  await formula.press('Enter')
  await expect(canvas.getByText('5.00', { exact: true })).toBeVisible()
  await formula.fill('input1 +')
  await formula.press('Enter')
  await expect(frame.locator('[data-formula-problem]')).toContainText('mistake')
  await expect(canvas.getByText('\u2014', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await canvas.click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('ControlOrMeta+z')
  await expect(canvas.getByText('5.00', { exact: true })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(canvas.getByText('0.00', { exact: true })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(canvas.getByText('0.00', { exact: true })).toHaveCount(0)
  await expect(canvas.locator('.artboard-form input[type="number"]')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(canvas.getByText('0.00', { exact: true })).toBeVisible()
})
