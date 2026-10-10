// SPDX-License-Identifier: Apache-2.0
/* global window, document */
// Isolated Firefox client host only. This is not production shell acceptance.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { firefox } from '@playwright/test'

const server = await createServer({
  configFile: fileURLToPath(new URL('./vite.config.ts', import.meta.url)),
})
let browser
try {
  await server.listen()
  browser = await firefox.launch({ headless: true })
  const page = await browser.newPage({ viewport: { width: 280, height: 800 } })
  const errors = []
  const external = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (!request.url().startsWith('http://127.0.0.1:4174')) external.push(request.url())
  })
  await page.goto('http://127.0.0.1:4174')
  await page.waitForFunction(() => window.agentPanelHost?.ready)
  const input = page.getByRole('textbox')
  await input.focus()
  await input.fill('A preserved draft for the narrow panel')
  for (const lang of ['ar', 'he', 'en']) {
    await page.evaluate(async (lang) => window.agentPanelHost.setView(lang, 'dark'), lang)
    assert.equal(await input.inputValue(), 'A preserved draft for the narrow panel')
    assert.equal(await input.evaluate((element) => document.activeElement === element), true)
    assert.equal(
      await page.getByRole('complementary').getAttribute('dir'),
      lang === 'en' ? 'ltr' : 'rtl',
    )
    const geometry = await page
      .getByRole('complementary')
      .evaluate((element) => ({ width: element.clientWidth, scroll: element.scrollWidth }))
    assert.ok(
      geometry.scroll <= geometry.width + 1,
      `${lang}: panel overflow ${JSON.stringify(geometry)}`,
    )
    assert.equal(await page.evaluate(() => window.agentPanelHost.providerRequests()), 0)
  }
  await input.press('Shift+Enter')
  assert.equal(await page.evaluate(() => window.agentPanelHost.providerRequests()), 0)
  await input.press('Enter')
  await page.getByText('Completed through the real runtime with a mocked provider.').waitFor()
  await page.waitForFunction(() => window.agentPanelHost.status() === 'idle')
  assert.equal(await page.evaluate(() => window.agentPanelHost.providerRequests()), 2)
  await page.getByRole('button', { name: 'Send queued edits' }).click()
  await page.waitForFunction(
    () =>
      window.agentPanelHost.providerRequests() === 3 && window.agentPanelHost.status() === 'idle',
  )
  assert.equal(await page.getByText('Ordered queue: top passage, bottom passage').count(), 1)
  assert.equal(await page.getByText('BOTTOM FIRST, TOP SECOND').count(), 0)
  assert.equal(await page.getByRole('region', { name: 'Queued edits' }).count(), 0)
  await page.evaluate(async () => window.agentPanelHost.setView('ar', 'dark'))
  const geometry = await page
    .getByRole('complementary')
    .evaluate((element) => ({ width: element.clientWidth, scroll: element.scrollWidth }))
  assert.ok(geometry.scroll <= geometry.width + 1, `receipt overflow ${JSON.stringify(geometry)}`)
  await page.waitForFunction(() => {
    const log = document.querySelector('[role=log]')
    return !!log && Math.abs(log.scrollHeight - log.clientHeight - log.scrollTop) < 2
  })
  const output = resolve(process.env.AGENT_PANEL_ARTIFACTS || '/tmp/gladoffice-agent-panel-browser')
  await mkdir(output, { recursive: true })
  await page.screenshot({ path: resolve(output, 'panel-280px-ar-dark.png'), fullPage: true })
  assert.deepEqual(errors, [])
  assert.deepEqual(external, [])
  console.log(
    JSON.stringify({
      passed: 4,
      checks: [
        '280px Arabic/Hebrew/English live layout and focus',
        'explicit keyboard Send through real mocked runtime',
        'explicit batch Send with queue-order echo and acceptance-only consume',
        'narrow Arabic receipt layout without external requests',
      ],
      screenshot: resolve(output, 'panel-280px-ar-dark.png'),
    }),
  )
} finally {
  await browser?.close()
  await server.close()
}
