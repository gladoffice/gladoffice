// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { dropFile, editor } from './helpers'
import {
  clickReachable,
  expectChromeRegion,
  inspectControls,
  startMobile,
} from './mobile-reachability-helpers'

// reachability is checked by state (expectReachable); a click on a slow CPU may take longer
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, actionTimeout: 30_000 })

async function openCode(page: Page) {
  await startMobile(page, 'en')
  await dropFile(
    page,
    'Phone.md',
    Buffer.from('# Phone heading\n\nalpha first\nalpha second\n'),
    'text/markdown',
  )
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('alpha second')
  return code
}

test('Code phone Find and Replace changes text and returns to editing', async ({ page }) => {
  const code = await openCode(page)
  await clickReachable(code.getByRole('button', { name: 'Find', exact: true }))
  const panel = code.locator('.cm-search')
  await expectChromeRegion(panel)
  // the editor has the room: the Replace row is not scrolled away
  await expect
    .poll(() => code.locator('.cm-panels').evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBe(0)
  await inspectControls(panel)
  await panel.locator('input[name="search"]').fill('alpha')
  await panel.locator('input[name="search"]').press('Tab')
  await expect(code.locator('.cm-searchMatch')).toHaveCount(2)
  await panel.locator('input[name="replace"]').fill('beta')
  await panel.locator('input[name="replace"]').press('Tab')
  await clickReachable(panel.locator('button[name="replaceAll"]'))
  await expect(code.locator('.cm-content')).toContainText('beta first')
  await expect(code.locator('.cm-content')).toContainText('beta second')
  await clickReachable(panel.locator('button[name="close"]'))
  await expect(panel).toBeHidden()
  await code.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(code.locator('.cm-content')).toContainText('alpha first')
  await expect(code.locator('.cm-content')).toContainText('alpha second')
})

test('Code phone Go to Line moves the caret and closes', async ({ page }) => {
  const code = await openCode(page)
  await code.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+Alt+g')
  const panel = code.locator('.cm-goto-line')
  await expectChromeRegion(panel)
  await inspectControls(panel)
  await panel.locator('input[name="line"]').fill('4')
  await clickReachable(panel.getByRole('button', { name: 'Go', exact: true }))
  await expect(panel).toBeHidden()
  await expect(code.locator('.code-status')).toContainText('Ln 4, Col 1')
  await expect(code.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('Jumped ')
  await expect(code.locator('.cm-content')).toContainText('Jumped alpha second')
})

test('Code phone Markdown export produces Word and print content', async ({ page }, info) => {
  const code = await openCode(page)
  await clickReachable(code.locator('.gladoffice-file-menu-trigger'))
  // the first export loads the Markdown-to-Word engine (4-5 s on an idle machine), so
  // the download waits longer than the phone controls' action timeout
  const next = page.waitForEvent('download', { timeout: 60_000 })
  await clickReachable(code.getByRole('menuitem', { name: /^Export as Word/ }))
  const download = await next
  const path = info.outputPath('phone.docx')
  await download.saveAs(path)
  const files = unzipSync(await readFile(path))
  expect(strFromU8(files['word/document.xml']!)).toContain('Phone heading')
  await clickReachable(code.locator('.gladoffice-file-menu-trigger'))
  await clickReachable(code.getByRole('menuitem', { name: /^Print/ }))
  const printed = page.frameLocator('iframe.code-print')
  await expect(printed.getByRole('heading', { name: 'Phone heading' })).toBeAttached()
  await expect(printed.locator('body')).toContainText('alpha second')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})
