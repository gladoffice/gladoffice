// SPDX-License-Identifier: Apache-2.0
// Outside content never reaches the app (docs/spec/desktop-electron.md, Security model, Tests):
// a page of the content origin, in the sandboxed frame the app gives it, has no preload of
// its own and cannot reach the app window's.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { repoRoot } from '../web/helpers'
import { launchApp } from './electron'
import { homeReady } from './desktop-helpers'

const contentDist = process.env.GLADOFFICE_CONTENT_DIST ?? join(repoRoot, 'dist-usercontent')

test('a frame of the content origin cannot call the app', async () => {
  const pages = JSON.parse(
    readFileSync(join(contentDist, 'desktop-headers.json'), 'utf8'),
  ) as object
  const show = Object.keys(pages).find((name) => name.startsWith('show.'))!
  const launched = await launchApp()
  try {
    const { page } = launched
    await homeReady(page)
    await page.evaluate((name) => {
      const frame = document.createElement('iframe')
      frame.sandbox.add('allow-scripts')
      frame.src = `gladoffice-content://localhost/${name}`
      document.body.append(frame)
    }, show)
    await expect
      .poll(() => page.frames().find((frame) => frame.url().startsWith('gladoffice-content:')))
      .toBeTruthy()
    const content = page.frames().find((frame) => frame.url().startsWith('gladoffice-content:'))!
    const found = await content.evaluate(() => {
      const own = typeof (window as { gladofficeDesktop?: unknown }).gladofficeDesktop
      let parent: string
      try {
        parent = typeof (window.parent as { gladofficeDesktop?: unknown }).gladofficeDesktop
      } catch (error) {
        parent = (error as Error).name
      }
      return {
        own,
        parent,
        require: typeof (window as { require?: unknown }).require,
        process: typeof (window as { process?: unknown }).process,
      }
    })
    expect(found).toEqual({
      own: 'undefined',
      parent: 'SecurityError',
      require: 'undefined',
      process: 'undefined',
    })
    // the app window itself still answers
    expect(
      await page.evaluate(() =>
        (
          window as unknown as { gladofficeDesktop: { invoke(c: string): Promise<unknown> } }
        ).gladofficeDesktop.invoke('window_is_maximized'),
      ),
    ).toEqual(expect.any(Boolean))
  } finally {
    await launched.close()
  }
})
