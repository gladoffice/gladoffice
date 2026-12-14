// SPDX-License-Identifier: Apache-2.0
// The desktop app loads GladOffice fonts from the font site, as the web does (docs/spec/
// desktop.md, What the app carries; architecture.md, Fonts site): the page's CSP, its
// cross-origin isolation and the main process's request guard all let a hosted font in. The
// font site's files are on the build's pinned list, so the guard hands them to the offline
// store (desktop.md, Offline mode, Kept on use), which downloads them from a local stand-in
// serving this build's `dist-font/` and checks each against the list: no network, no
// deployed site.
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { repoRoot as repo } from '../web/helpers'
import { launchApp, type Launched } from './electron'

const fonts = process.env.GLADOFFICE_FONT_SITE_DIST ?? join(repo, 'dist-font')
const list = join(process.env.GLADOFFICE_DIST ?? join(repo, 'dist'), 'desktop-offline.json')
const SITE = '/font0.gladoffice.com/'

let launched: Launched
let server: Server

test.beforeAll(async () => {
  test.skip(!existsSync(join(fonts, 'manifest.json')), `no font site build in ${fonts}`)
  test.skip(!existsSync(list), `no pinned list in ${list}: build with app-web.mjs --desktop`)
  // http://127.0.0.1:<port>/<host>/<path>, as GLADOFFICE_OFFLINE_SOURCE asks
  server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname)
    if (!path.startsWith(SITE)) return void response.writeHead(404).end()
    readFile(join(fonts, path.slice(SITE.length))).then(
      (body) => response.writeHead(200).end(body),
      () => response.writeHead(404).end(),
    )
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  launched = await launchApp([], [], undefined, {
    GLADOFFICE_OFFLINE_SOURCE: `http://127.0.0.1:${port}/`,
  })
})

test.afterAll(async () => {
  await launched?.close()
  server?.close()
})

test('a hosted font loads in the app page from the font site', async () => {
  const { page } = launched
  await expect(page.locator('.create-card').first()).toBeVisible()
  const found = await page.evaluate(async () => {
    const site = 'https://font0.gladoffice.com/'
    const manifest = await (await fetch(`${site}manifest.json`)).json()
    const slug = manifest.families.Bangers.slug as string
    const { faces } = await (await fetch(`${site}${slug}/faces.json`)).json()
    const face = new FontFace('Bangers', `url(${site}${slug}/${faces[0].file})`)
    document.fonts.add(face)
    await face.load()
    return { status: face.status, check: document.fonts.check('16px Bangers') }
  })
  expect(found).toEqual({ status: 'loaded', check: true })
})
