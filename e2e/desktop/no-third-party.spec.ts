// SPDX-License-Identifier: Apache-2.0
// No third-party requests at runtime (AGENTS.md; docs/spec/desktop-electron.md, Security
// model): the app left on Home asks nothing of any site but our own, and Chromium's own
// requests (the spellchecker's dictionaries) are refused by the main process's guard.
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchApp } from './electron'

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
  const urls = [...(await readFile(log, 'utf8')).matchAll(/"url":"((?:https?|wss?):\/\/[^"]+)"/g)]
    .map(([, url]) => url!)
    .filter((url) => !OWN.test(url))
  await rm(folder, { recursive: true, force: true })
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
