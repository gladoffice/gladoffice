// SPDX-License-Identifier: Apache-2.0
// The desktop app loads GladOffice fonts from the font site, as the web does (docs/spec/
// desktop.md, What the app carries; architecture.md, Fonts site): the page's CSP, its
// cross-origin isolation and the main process's request guard all let a hosted font in. The
// font site answers from this build's `dist-font/` inside the main process, with the
// deployed site's headers, so the test needs no network and no deployed site.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { repoRoot as repo } from '../web/helpers'
import { launchApp, type Launched } from './electron'

const fonts = process.env.GLADOFFICE_FONT_SITE_DIST ?? join(repo, 'dist-font')

let launched: Launched

test.beforeAll(async () => {
  test.skip(!existsSync(join(fonts, 'manifest.json')), `no font site build in ${fonts}`)
  launched = await launchApp()
  await launched.app.evaluate(({ session }, folder) => {
    const { readFile } = process.getBuiltinModule('node:fs/promises')
    const { join: joinPath } = process.getBuiltinModule('node:path')
    session.defaultSession.protocol.handle('https', async (request) => {
      const { host, pathname } = new URL(request.url)
      if (host !== 'font0.gladoffice.com') return new Response(null, { status: 404 })
      const type = pathname.endsWith('.woff2') ? 'font/woff2' : 'application/json'
      try {
        const body = await readFile(joinPath(folder, decodeURIComponent(pathname)))
        return new Response(body, {
          headers: {
            'Content-Type': type,
            'Access-Control-Allow-Origin': '*',
            'Cross-Origin-Resource-Policy': 'cross-origin',
          },
        })
      } catch {
        return new Response(null, { status: 404 })
      }
    })
  }, fonts)
})

test.afterAll(async () => {
  await launched?.close()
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
