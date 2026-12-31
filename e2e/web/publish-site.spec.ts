// SPDX-License-Identifier: Apache-2.0
// Publishing a website (docs/spec/publish-site.md, 1): the dialog on the real export, in a page
// whose Electron preload the test plays, with a main process that answers as electron/publish.ts.
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { GLAD_MIME, gladBytes } from './glad-file'
import { dropFile, editor, fallbackFileApis } from './helpers'

interface Published {
  args: { name: string; token?: string; published?: object }
  zip: number[]
}
interface Played {
  /** the publishes asked for, and the way to answer the last one */
  __published: Published[]
  __answer: (answer: object) => void
  __progress: (sent: object) => void
}

async function fakeDesktop(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (window !== window.top) return
    let token = false
    let heard: (payload: unknown) => void = () => {}
    const played = window as unknown as Played
    played.__published = []
    played.__progress = (sent) => heard(sent)
    Object.assign(window, {
      gladofficeDesktop: {
        on(event: string, listener: (payload: unknown) => void) {
          if (event === 'publish-progress') heard = listener
          return () => undefined
        },
        computePort: () => new Promise(() => {}),
        pathOf: () => '',
        async invoke(command: string, args: Published['args'], body?: Uint8Array) {
          if (command === 'get_launch_files') return []
          if (command === 'bridge_receive') return new Promise(() => {})
          if (command === 'publish_status') return { token, session: false }
          if (command === 'publish_forget_token') token = false
          if (command !== 'publish_site') return null
          played.__published.push({ args, zip: [...body!] })
          return new Promise((resolve) => {
            played.__answer = (answer) => {
              token = !('failed' in answer)
              resolve(answer)
            }
          })
        },
      },
    })
  })
}

test('a website is published from the Export dialog', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the desktop app is Chromium (Electron)')
  await fallbackFileApis(page)
  await fakeDesktop(page)
  await page.goto('/')
  const doc = { ...createDocument({ width: 1440, height: 900, name: 'Bakery' }), kind: 'site' }
  doc.pages[0]!.elements = [createText({ id: 'hello', text: 'Fresh bread', x: 80, y: 120 })]
  await dropFile(page, 'Bakery.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  await expect(frame.locator('[data-el-id="hello"]').first()).toBeVisible()
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  await frame.locator('[data-command="export.publish"]').click()

  const dialog = frame.locator('[data-publish-site]')
  const published = () => page.evaluate(() => (window as unknown as Played).__published)
  const answer = (said: object) =>
    page.evaluate((said) => (window as unknown as Played).__answer(said), said)
  await expect(dialog.locator('[data-publish-name]')).toHaveValue('bakery')
  await expect(dialog.locator('[data-publish-name]')).toBeFocused()
  await expect(dialog.locator('[data-publish-go]')).toBeDisabled()
  await dialog.locator('[data-publish-token]').fill('cf-token')
  await dialog.locator('[data-publish-token]').press('Enter')
  await expect.poll(async () => (await published()).length).toBe(1)

  // Escape does not leave a publish behind that runs on unseen
  await page.keyboard.press('Escape')
  await page.evaluate(() => (window as unknown as Played).__progress({ done: 1, total: 4 }))
  await expect(dialog.locator('[data-publish-progress]')).toContainText('1 of 4')
  await answer({ failed: 'taken' })
  await expect(dialog.locator('[data-publish-failure]')).toBeVisible()

  await dialog.locator('[data-publish-name]').fill('corner-bakery')
  await dialog.locator('[data-publish-go]').click()
  await expect.poll(async () => (await published()).length).toBe(2)
  const address = 'https://corner-bakery.home.workers.dev'
  const own = { account: 'a'.repeat(32), name: 'corner-bakery' }
  await answer({ ...own, address, files: 4, uploaded: 4 })
  await expect(dialog.locator('[data-publish-address]')).toHaveText(address)
  await expect(dialog.locator('[data-publish-open]')).toHaveAttribute('href', address)

  const [, last] = await published()
  expect(last!.args).toEqual({ name: 'corner-bakery', token: 'cf-token' })
  const files = unzipSync(Uint8Array.from(last!.zip))
  expect(strFromU8(files['index.html']!)).toContain('Fresh bread')

  // opened again it knows its name and asks for no token
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  await frame.locator('[data-command="export.publish"]').click()
  await expect(dialog.locator('[data-publish-name]')).toHaveValue('corner-bakery')
  await expect(dialog.locator('[data-publish-forget]')).toBeVisible()
  await expect(dialog.locator('[data-publish-token]')).toHaveCount(0)
})
