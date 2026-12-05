// SPDX-License-Identifier: Apache-2.0
// The AI dock's two tabs (docs/spec/shell.md, Agent dock › One AI button, two tabs): the key
// tab until a configuration is usable, then the assistant tab, on Home and in every editor and
// viewer. Every provider request is answered by a mock.
import { expect, test, type Page } from '@playwright/test'
import { passConnectionTest } from './agent-helpers'
import { closeAiDock } from './bar-menu-helpers'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { openPdf } from './pdf-helpers'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const aiButton = (page: Page) => page.locator('#ai-button')
const dock = (page: Page) => page.locator('#agent-dock')
const keyTab = (page: Page) => page.locator('#agent-dock-key-tab')
const assistantTab = (page: Page) => page.locator('#agent-dock-assistant-tab')
const composer = (page: Page) => dock(page).getByRole('textbox', { name: 'Your message' })

/** Fills the key tab's form for Anthropic and presses Use these settings. */
async function useKey(page: Page) {
  const panel = page.locator('#ai-panel')
  await panel.locator('#provider').selectOption('anthropic')
  await panel.locator('#model').fill('test-model')
  await panel.locator('#key').fill('fake-gladoffice-test-key')
  await panel.getByRole('button', { name: 'Use these settings' }).click()
}

test('no key: the AI button opens the key tab and there is no assistant tab', async ({ page }) => {
  // the key is refused: the reason shows, and nothing turns on
  await page.route('https://api.anthropic.com/v1/models/**', (route) =>
    route.fulfill({
      status: 401,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'error', error: { type: 'authentication_error' } }),
    }),
  )
  await page.goto('/')
  // the AI button is there without any configuration, with no check
  await expect(aiButton(page)).toBeVisible()
  await expect(aiButton(page).locator('.ai-ready-check')).toHaveCount(0)
  await aiButton(page).click()
  await expect(dock(page)).toBeVisible()
  await expect(dock(page).getByRole('heading', { name: 'AI', exact: true })).toBeVisible()
  await expect(keyTab(page)).toHaveAttribute('aria-selected', 'true')
  await expect(keyTab(page)).toHaveAttribute('title', 'AI provider and key settings')
  await expect(assistantTab(page)).toHaveCount(0)
  // the form shows at once: no summary to open
  await expect(page.locator('#ai-panel #provider')).toBeVisible()
  await useKey(page)
  await expect(page.locator('#ai-panel #settings-status')).toContainText(
    'stays off until the connection test passes',
  )
  await expect(assistantTab(page)).toHaveCount(0)
  await expect(keyTab(page).locator('.ai-ready-check')).toHaveCount(0)
  await expect(aiButton(page).locator('.ai-ready-check')).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'The AI assistant is ready' })).toHaveCount(0)
  // in an editor the same
  await closeAiDock(page)
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  await aiButton(page).click()
  await expect(keyTab(page)).toHaveAttribute('aria-selected', 'true')
  await expect(assistantTab(page)).toHaveCount(0)
  await expect(composer(page)).toHaveCount(0)
})

test('a passing key: check marks, the ready modal and the assistant tab by default', async ({
  page,
}) => {
  await passConnectionTest(page)
  await page.goto('/')
  await aiButton(page).click()
  await useKey(page)
  const ready = page.getByRole('dialog', { name: 'The AI assistant is ready' })
  await expect(ready).toBeVisible()
  await expect(ready).toContainText('Congratulations!')
  // the checks are there while the modal asks
  await expect(aiButton(page).locator('.ai-ready-check')).toBeVisible()
  await expect(keyTab(page).locator('.ai-ready-check')).toBeVisible()
  // Cancel stays on the key tab, with the assistant tab beside it
  await ready.getByRole('button', { name: 'Cancel' }).click()
  await expect(ready).toBeHidden()
  await expect(keyTab(page)).toHaveAttribute('aria-selected', 'true')
  await expect(assistantTab(page)).toHaveAttribute('aria-selected', 'false')
  // the AI button now opens the assistant tab
  await closeAiDock(page)
  await aiButton(page).click()
  await expect(assistantTab(page)).toHaveAttribute('aria-selected', 'true')
  await expect(composer(page)).toBeVisible()
  // forget the key and test again: Go to AI assistant switches tabs and focuses the composer
  await keyTab(page).click()
  await page.locator('#ai-panel').getByRole('button', { name: 'Forget key' }).click()
  await expect(assistantTab(page)).toHaveCount(0)
  await expect(aiButton(page).locator('.ai-ready-check')).toHaveCount(0)
  await useKey(page)
  await ready.getByRole('button', { name: 'Go to AI assistant' }).click()
  await expect(assistantTab(page)).toHaveAttribute('aria-selected', 'true')
  await expect(composer(page)).toBeFocused()
})

test('the assistant is there on Home, Docs, Sheets, Design, PDF, Music and a viewer', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await passConnectionTest(page)
  await page.goto('/')
  await aiButton(page).click()
  await useKey(page)
  await page
    .getByRole('dialog', { name: 'The AI assistant is ready' })
    .getByRole('button', { name: 'Go to AI assistant' })
    .click()
  // Home: the shell conversation
  await expect(composer(page)).toBeVisible()
  await closeAiDock(page)
  const opens: [string, () => Promise<unknown>][] = [
    [
      'docs',
      () =>
        page
          .locator('.create-card.docs')
          .click()
          .then(() => editor(page, 'docs')),
    ],
    [
      'sheets',
      () =>
        page
          .locator('.create-card.sheets')
          .click()
          .then(() => editor(page, 'sheets')),
    ],
    [
      'design',
      () =>
        page
          .locator('.create-card.design')
          .click()
          .then(() => editor(page, 'design')),
    ],
    ['pdf', () => openPdf(page)],
    [
      'music',
      () =>
        page
          .locator('.create-card.music')
          .click()
          .then(() => editor(page, 'music')),
    ],
    [
      'email',
      () =>
        dropFile(
          page,
          'note.eml',
          Buffer.from('From: a@example.com\r\nSubject: Hello\r\n\r\nHi.\r\n'),
          'message/rfc822',
        ).then(() => editor(page, 'email')),
    ],
  ]
  for (const [kind, open] of opens) {
    await page.locator('.brand').click()
    await open()
    await aiButton(page).click()
    await expect(assistantTab(page), kind).toHaveAttribute('aria-selected', 'true')
    await expect(composer(page), kind).toBeVisible({ timeout: 30_000 })
    await closeAiDock(page)
  }
})
