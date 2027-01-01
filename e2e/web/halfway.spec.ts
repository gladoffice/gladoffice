// SPDX-License-Identifier: Apache-2.0
// Work that stops halfway in the real browser: a recording whose microphone disappears
// (docs/spec/audio.md, Record), a page closed while it records (docs/spec/shell.md, Long
// actions) and a browser that refuses its storage (shell.md, Recent files).
import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { fallbackFileApis, openFile } from './helpers'

test('a recording asks before the page closes, and a lost microphone keeps the take', async ({
  page,
  browserName,
}) => {
  await fallbackFileApis(page)
  // a microphone the test can take away: a tone that goes only into the stream
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const context = new AudioContext()
          const tone = context.createOscillator()
          const out = context.createMediaStreamDestination()
          tone.connect(out)
          tone.start()
          await context.resume()
          Object.assign(window, {
            async loseMicrophone() {
              // WebKit suspends the tone while the beforeunload dialog is open.
              await context.resume()
              out.stream.getTracks()[0]!.stop()
            },
          })
          return out.stream
        },
      },
    })
  })
  await page.goto('/new/audio')
  test.skip(
    await page.evaluate(() => typeof MediaRecorder === 'undefined'),
    'this browser records nothing',
  )
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  const record = root.getByRole('button', { name: 'Record', exact: true })
  await record.click({ timeout: 60_000 })
  await expect(root.locator('meter')).toBeVisible({ timeout: 30_000 })
  // at least a second is recorded
  await expect(root.locator('.au-time')).toHaveText(/^0:0[1-9]/, { timeout: 30_000 })

  const asked = page.waitForEvent('dialog')
  await page.close({ runBeforeUnload: true })
  const question = await asked
  expect(question.type()).toBe('beforeunload')
  await question.dismiss()

  // WebKit on GitHub's Mac records none of the made tone: the take ends, with no sound in it (run
  // 53011972482). A person checks it with a real microphone (TODO.md, Audio on a real Mac)
  if (browserName === 'webkit' && process.platform === 'darwin') return

  await page.evaluate(() =>
    (window as unknown as { loseMicrophone(): Promise<void> }).loseMicrophone(),
  )
  await expect(root.locator('.au-track')).toContainText('Recording 1', { timeout: 30_000 })
  await expect(root.locator('meter')).toHaveCount(0)
  await expect(record).toBeEnabled()
})

test('a file opens in a browser that refuses its storage, and the notice says why', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('denied', 'SecurityError')
    }
  })
  await page.goto('/')
  const path = testInfo.outputPath('letter.txt')
  await writeFile(path, 'Dear reader')
  await openFile(page, path)
  await expect(page.locator('.editor-panel:not([hidden])')).toContainText('Dear reader', {
    timeout: 60_000,
  })
  await expect(page.getByText('Permission to write the file was denied').first()).toBeVisible()
})
