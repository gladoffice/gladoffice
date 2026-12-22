// SPDX-License-Identifier: Apache-2.0
// No third-party requests at runtime (AGENTS.md; docs/spec/desktop-electron.md, Security
// model): the app left on Home asks nothing of any site but our own, and Chromium's own
// requests (the spellchecker's dictionaries) are refused by the main process's guard.
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchApp } from './electron'
import { homeReady, invoke } from './desktop-helpers'

const OWN = /^(https?|wss?):\/\/([a-z0-9-]+\.)*gladoffice\.com(:\d+)?\//

test('the app idle on Home for 15 s makes no request to a third party', async () => {
  test.setTimeout(120_000)
  const folder = await mkdtemp(join(tmpdir(), 'gladoffice-netlog-'))
  const log = join(folder, 'net.json')
  // the net log has every request Chromium starts, the browser's own and refused ones too
  const launched = await launchApp([`--log-net-log=${log}`])
  try {
    await expect(launched.page.locator('.create-card.image')).toBeVisible()
    await launched.page.waitForTimeout(15_000)
  } finally {
    await launched.close()
  }
  const net = await readFile(log, 'utf8')
  await rm(folder, { recursive: true, force: true })
  // error reports pass the guard, and whether a site asks for them is not the app's to say
  expect([...new Set(net.match(/"reportingEnabled":(true|false)/g))]).toEqual([
    '"reportingEnabled":false',
  ])
  const urls = [...net.matchAll(/"url":"((?:https?|wss?):\/\/[^"]+)"/g)]
    .map(([, url]) => url!)
    .filter((url) => !OWN.test(url))
  expect([...new Set(urls)]).toEqual([])
})

test('a request to a third party from the main process is refused', async () => {
  const launched = await launchApp()
  try {
    const outcome = await launched.app.evaluate(async ({ net }) =>
      net.fetch('https://redirector.gvt1.com/edgedl/chrome/dict/en-us-10-2.bdic').then(
        (response) => `answered ${response.status}`,
        (error: Error) => `refused: ${error.message}`,
      ),
    )
    expect(outcome).toMatch(/^refused: .*ERR_BLOCKED_BY_CLIENT/)
  } finally {
    await launched.close()
  }
})

test('a frame of another site loads only after a Preview the user pressed, and only that site', async () => {
  const launched = await launchApp()
  const { app, page } = launched
  try {
    await homeReady(page)
    // `.invalid` never resolves: a request the guard lets out fails on its name instead
    await app.evaluate(({ session }) => {
      const failed: Record<string, string> = {}
      ;(globalThis as { e2eFailed?: typeof failed }).e2eFailed = failed
      session.defaultSession.webRequest.onErrorOccurred((details) => {
        if (details.resourceType === 'subFrame') failed[details.url] = details.error
      })
    })
    const frame = async (url: string) => {
      await page.evaluate((src) => {
        const f = document.createElement('iframe')
        f.src = src
        document.body.append(f)
      }, url)
      await expect
        .poll(() =>
          app.evaluate(
            (_, at) => (globalThis as { e2eFailed?: Record<string, string> }).e2eFailed![at],
            url,
          ),
        )
        .toBeTruthy()
      return app.evaluate(
        (_, at) => (globalThis as { e2eFailed?: Record<string, string> }).e2eFailed![at],
        url,
      )
    }
    expect(await frame('https://player.invalid/a')).toBe('net::ERR_BLOCKED_BY_CLIENT')
    // no press (homeReady's own click has aged): a script cannot start a Preview by itself
    await page.waitForTimeout(1_100)
    expect(await invoke(page, 'embed_previewed', { frame: 'https://player.invalid/b' })).toEqual({
      error: 'Refused: a Preview follows a press.',
    })
    expect(await frame('https://player.invalid/c')).toBe('net::ERR_BLOCKED_BY_CLIENT')
    // a press on nothing that acts, as the Preview button's is
    await page.evaluate(() => {
      const pad = document.createElement('div')
      pad.id = 'e2e-pad'
      pad.style.cssText = 'position:fixed;inset:0;z-index:2147483647'
      document.body.append(pad)
    })
    await page.locator('#e2e-pad').click()
    const started = await invoke(page, 'embed_previewed', { frame: 'https://player.invalid/d' })
    expect(started).toEqual({ ok: expect.any(Number) })
    expect(await frame('https://player.invalid/e')).toBe('net::ERR_NAME_NOT_RESOLVED')
    expect(await frame('https://other.invalid/f')).toBe('net::ERR_BLOCKED_BY_CLIENT')
    const id = (started as { ok: number }).ok
    expect(await invoke(page, 'embed_preview_ended', { id })).toEqual({ ok: null })
    expect(await frame('https://player.invalid/g')).toBe('net::ERR_BLOCKED_BY_CLIENT')
  } finally {
    await launched.close()
  }
})
