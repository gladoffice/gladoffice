// SPDX-License-Identifier: Apache-2.0
/* global window */
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { firefox, chromium, webkit } from 'playwright-core'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName } from 'pdf-lib'

const browserName = process.env.PDF_TEST_BROWSER || 'firefox'
const browserType = { firefox, chromium, webkit }[browserName]
if (!browserType) throw new Error(`Unsupported browser ${browserName}`)
const server = await createServer({
  configFile: new URL('../../vite.web-test.config.ts', import.meta.url).pathname,
})
await server.listen()
let browser
try {
  browser = await browserType.launch({
    headless: true,
    ...(browserName === 'chromium' && process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {}),
  })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []
  const requests = []
  page.on('pageerror', (error) => {
    errors.push(error.message)
    console.error('PDF page error:', error.message)
  })
  page.on('console', (message) => {
    if (message.type() === 'error') console.error('PDF console:', message.text())
  })
  page.on('request', (request) => requests.push(request.url()))
  await page.goto('http://127.0.0.1:4196/')
  console.log('PDF browser loaded page', await page.title())
  await page.evaluate(() => window.testReady)
  console.log('PDF mounted', (await page.locator('body').innerText()).slice(0, 1500))
  await page.locator('.pdf-page canvas').first().waitFor({ state: 'visible' })
  console.log('PDF rendered', browserName, browser.version())
  const clean = await page.evaluate(() => window.testSave())
  assert.ok(clean.length > 100)
  await page.getByRole('button', { name: 'Annotate', exact: true }).click()
  await page.getByRole('button', { name: 'Note', exact: true }).click()
  await page
    .locator('.pdf-draw-layer')
    .first()
    .click({ position: { x: 100, y: 150 } })
  await page.getByPlaceholder('Enter comment…').fill('Browser saved annotation')
  await page.locator('.pdf-note-draft-actions button.primary').click()
  assert.equal(await page.evaluate(() => window.testDirty), true)
  const generationBeforeSave = await page.evaluate(() => window.testDirtyGeneration)
  const saved = await page.evaluate(() => window.testSave())
  assert.equal(
    await page.evaluate(() => window.testDirtyGeneration),
    generationBeforeSave,
    'Serialization must not count as a new edit',
  )
  const doc = await PDFDocument.load(Uint8Array.from(saved))
  const annotations = doc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray)
  const comments = annotations
    .asArray()
    .map((ref) => doc.context.lookup(ref, PDFDict).get(PDFName.of('Contents')))
    .filter((value) => value instanceof PDFHexString)
    .map((value) => value.decodeText())
  assert.ok(
    comments.includes('Browser saved annotation'),
    'Saved bytes must contain a real PDF comment',
  )
  await page.evaluate(() => window.testReopen())
  await page.locator('.pdf-page canvas').first().waitFor({ state: 'visible' })
  await page.getByText('Browser saved annotation', { exact: true }).waitFor({ state: 'visible' })
  const reopened = await page.evaluate(() => window.testSave())
  assert.deepEqual(reopened, saved, 'Clean re-export must preserve exact bytes')
  assert.equal(
    requests.some((url) => /^https?:/.test(url) && !url.startsWith('http://127.0.0.1:4196/')),
    false,
    'No external network on document open/edit/save',
  )
  assert.deepEqual(errors, [])
  await page.screenshot({ path: `/tmp/gladoffice-pdf-${browserName}.png` })
  console.log(
    JSON.stringify({
      browser: browserName,
      version: browser.version(),
      annotationRoundTrip: true,
      cleanByteIdentity: true,
      noExternalNetwork: true,
      pageErrors: errors,
      bytes: saved.length,
    }),
  )
} finally {
  await browser?.close()
  await server.close()
}
