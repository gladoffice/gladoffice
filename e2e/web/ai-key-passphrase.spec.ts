// SPDX-License-Identifier: Apache-2.0
// A remembered key encrypted with a passphrase (docs/spec/ai.md, Encrypt the API key with a
// passphrase): stored sealed, asked for once per page in our own dialog. Every provider
// request is answered by a mock.
import { expect, test, type Page } from '@playwright/test'
import { mockMessages, passConnectionTest, textReply } from './agent-helpers'
import { chooseProvider } from './bar-menu-helpers'
import { fallbackFileApis } from './helpers'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const KEY = 'fake-sealed-e2e-key'
const PASSPHRASE = 'open sesame'
const dock = (page: Page) => page.locator('#agent-dock')
const composer = (page: Page) => dock(page).getByRole('textbox', { name: 'Your message' })
const unlock = (page: Page) => page.getByRole('dialog', { name: 'Unlock the API key' })

/** The remembered configuration as the browser stores it (platform.settings). */
const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<unknown>((resolve, reject) => {
        const open = indexedDB.open('gladoffice-browser-v1')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const read = open.result
            .transaction('settings')
            .objectStore('settings')
            .get('gladoffice.ai.configuration')
          read.onsuccess = () => {
            resolve((read.result as { value?: unknown } | undefined)?.value ?? null)
            open.result.close()
          }
          read.onerror = () => reject(read.error)
        }
      }),
  )

async function send(page: Page, text: string) {
  await composer(page).fill(text)
  await composer(page).press('Enter')
}

test('an encrypted key: set, reload, a wrong passphrase, unlock, forget', async ({ page }) => {
  await passConnectionTest(page)
  const keys: string[] = []
  await mockMessages(page, [textReply('Unlocked reply.')], keys)
  await page.goto('/')
  await page.locator('#ai-button').click()
  const panel = page.locator('#ai-panel')
  await chooseProvider(panel, 'anthropic')
  await panel.locator('#model').fill('test-model')
  await panel.locator('#key').fill('')
  await panel.locator('#key').pressSequentially(KEY)
  await expect(panel.locator('#encrypt')).toBeHidden()
  await panel.locator('#remember').check()
  await panel.locator('#encrypt').check()
  await panel.locator('#passphrase').fill(PASSPHRASE)
  await panel.locator('#passphrase-confirm').fill(PASSPHRASE)
  await panel.getByRole('button', { name: 'Use these settings' }).click()
  await page
    .getByRole('dialog', { name: 'The AI assistant is ready' })
    .getByRole('button', { name: 'Go to AI assistant' })
    .click()
  // stored sealed: neither the key nor the passphrase is in the browser's storage
  const record = await stored(page)
  expect(JSON.stringify(record)).not.toContain(KEY)
  expect(JSON.stringify(record)).not.toContain(PASSPHRASE)
  expect(record).toMatchObject({ apiKey: '', sealed: { v: 1, iterations: 600000 } })

  await page.reload()
  await page.locator('#ai-button').click()
  await expect(composer(page)).toBeVisible()
  // Cancel sends nothing
  await send(page, 'First try')
  await expect(unlock(page)).toBeVisible()
  await unlock(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(unlock(page)).toBeHidden()
  expect(keys).toEqual([])
  // a wrong passphrase keeps the dialog and says so; the right one sends
  await send(page, 'Second try')
  await unlock(page).getByLabel('Passphrase').fill('not it')
  await unlock(page).getByRole('button', { name: 'Unlock' }).click()
  await expect(unlock(page).getByRole('status')).toHaveText('The passphrase is wrong.')
  expect(keys).toEqual([])
  await unlock(page).getByLabel('Passphrase').fill(PASSPHRASE)
  await unlock(page).getByRole('button', { name: 'Unlock' }).click()
  await expect(unlock(page)).toBeHidden()
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText(
    'Unlocked reply.',
  )
  expect(keys).toEqual([KEY])

  // Forget clears the stored entry
  await page.locator('#agent-dock-key-tab').click()
  await expect(panel.locator('#encrypt')).toBeChecked()
  await panel.getByRole('button', { name: 'Forget key' }).click()
  await expect(panel.locator('#settings-status')).toHaveText('The key was cleared.')
  expect(await stored(page)).toBeNull()
})
