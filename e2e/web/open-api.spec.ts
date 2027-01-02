// SPDX-License-Identifier: Apache-2.0
// A file from another website and back (docs/spec/open-api.md): the guide's own example page on
// an origin of its own, the real headers of /open and the app, and the real browser.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { editor, repoRoot } from './helpers'

let server: Server
let site: string

test.beforeEach(async ({ baseURL }) => {
  const gladoffice = new URL(baseURL!).origin
  const example = readFileSync(resolve(repoRoot, 'docs/developers/open-in-gladoffice.html'), 'utf8')
  const page = example.replace("'https://gladoffice.com'", `'${gladoffice}'`)
  expect(page).not.toBe(example)
  server = createServer((_, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end(page)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterEach(async () => {
  server.closeAllConnections()
  await new Promise((done) => server.close(done))
})

/** the example page, and /open once it asks */
async function send(context: BrowserContext): Promise<{ page: Page; open: Page }> {
  const page = await context.newPage()
  await page.goto(site)
  const opening = context.waitForEvent('page')
  await page.getByRole('button', { name: 'Edit in GladOffice' }).click()
  const open = await opening
  await expect(open.getByRole('heading')).toHaveText(
    `${site} wants to open notes.txt in GladOffice`,
  )
  return { page, open }
}

test('a site sends a file, and its edit comes back', async ({ context }) => {
  const { page, open } = await send(context)
  const starting = context.waitForEvent('page')
  await open.getByRole('button', { name: 'Open', exact: true }).click()
  const app = await starting
  const code = await editor(app, 'code')
  const text = code.locator('.cm-content')
  await expect(text).toContainText('Bring the samples on Monday.')
  // the app is isolated, and has no link to the page that opened it
  expect(await app.evaluate(() => [crossOriginIsolated, window.opener])).toEqual([true, null])
  expect(new URL(app.url()).hash).not.toContain('sent')

  await text.click()
  await app.keyboard.press('ControlOrMeta+A')
  await app.keyboard.type('Bring them on Tuesday.')
  await expect(text).toHaveText('Bring them on Tuesday.')
  await app.keyboard.press('ControlOrMeta+S')
  await expect(page.locator('#content')).toHaveText('Bring them on Tuesday.')
  await expect(page.locator('#status')).toHaveText('Saved')

  // without the page that has the link a save fails, and says so
  await open.close()
  await text.click()
  await app.keyboard.type(' And the keys.')
  await app.keyboard.press('ControlOrMeta+S')
  await expect(app.getByText('so it cannot be sent back')).toBeVisible()
  await expect(page.locator('#content')).toHaveText('Bring them on Tuesday.')
})

test('Cancel opens nothing', async ({ context }) => {
  const { page, open } = await send(context)
  const closed = open.waitForEvent('close')
  // the press closes its own page, which Firefox may do before the click is reported
  await Promise.all([
    closed,
    open
      .getByRole('button', { name: 'Cancel' })
      .click()
      .catch(() => {}),
  ])
  await expect(page.locator('#status')).toHaveText('Cancelled')
  expect(context.pages()).not.toContain(open)
})
