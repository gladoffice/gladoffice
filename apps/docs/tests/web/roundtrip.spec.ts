// SPDX-License-Identifier: Apache-2.0
import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/harness.html')
  await page.waitForFunction(() => 'harness' in window)
})

test('Markdown retains source bytes and edits reopen without a picker', async ({ page }) => {
  const source =
    '\uFEFF---\r\ntitle: Browser roundtrip\r\n---\r\n\r\n# Keep this heading\r\n\r\nOriginal **bold** text.\r\n'
  await page.evaluate((text) => window.harness.open('markdown', text), source)
  const editor = page.locator('.tiptap').first()
  await expect(editor).toContainText('Keep this heading')
  expect((await page.evaluate(() => window.harness.save())).text).toBe(source)
  await editor.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' Browser edit')
  const saved = await page.evaluate(() => window.harness.save())
  expect(saved.text).toContain('Browser edit')
  expect(saved.text).toMatch(/^\uFEFF---\r\n/)
  await page.evaluate((bytes) => window.harness.open('markdown', undefined, bytes), saved.bytes)
  await expect(page.locator('.tiptap').first()).toContainText('Browser edit')
  expect(await page.evaluate(() => window.harness.calls)).toEqual({ save: 0, open: 0 })
})

test('HTML source and sandboxed preview survive edit and reopen', async ({ page }) => {
  const source =
    '<!DOCTYPE html>\r\n<html><head><title>Example</title></head><body><h1>Browser HTML</h1><script>parent.document.body.dataset.escape="bad"</script></body></html>\r\n'
  await page.evaluate((text) => window.harness.open('html', text), source)
  await expect(page.locator('.cm-content')).toContainText('Browser HTML')
  expect((await page.evaluate(() => window.harness.save())).text).toBe(source)
  await expect(page.frameLocator('.preview-frame').locator('h1')).toHaveText('Browser HTML')
  expect(await page.evaluate(() => document.body.dataset.escape)).toBeUndefined()
  await page.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('\n<!-- Browser edit -->')
  const saved = await page.evaluate(() => window.harness.save())
  expect(saved.text).toContain('Browser edit')
  await page.evaluate((bytes) => window.harness.open('html', undefined, bytes), saved.bytes)
  await expect(page.locator('.cm-content')).toContainText('Browser edit')
  expect(await page.evaluate(() => window.harness.calls)).toEqual({ save: 0, open: 0 })
})

test('DOCX clean bytes are exact and edited output reopens in the actual word processor', async ({
  page,
}) => {
  const source = await page.evaluate(() => window.harness.blankDocx())
  await page.evaluate((bytes) => window.harness.open('docs', undefined, bytes), source)
  const editor = page.locator('.tiptap').first()
  await expect(editor).toBeVisible()
  expect((await page.evaluate(() => window.harness.save())).bytes).toEqual(source)
  await editor.click()
  await page.keyboard.type('Browser DOCX roundtrip')
  const saved = await page.evaluate(() => window.harness.save())
  expect(await page.evaluate((bytes) => window.harness.readDocx(bytes), saved.bytes)).toContain(
    'Browser DOCX roundtrip',
  )
  await page.evaluate((bytes) => window.harness.open('docs', undefined, bytes), saved.bytes)
  await expect(page.locator('.tiptap').first()).toContainText('Browser DOCX roundtrip')
  expect(await page.evaluate(() => window.harness.calls)).toEqual({ save: 0, open: 0 })
})

declare global {
  interface Window {
    harness: {
      open(kind: 'docs' | 'markdown' | 'html', text?: string, bytes?: number[]): Promise<void>
      save(): Promise<{ bytes: number[]; text: string }>
      blankDocx(): Promise<number[]>
      readDocx(bytes: number[]): Promise<string>
      calls: { save: number; open: number }
      dirty: boolean[]
    }
  }
}
