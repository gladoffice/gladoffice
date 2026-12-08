// SPDX-License-Identifier: Apache-2.0
// The AI dock's two tabs (docs/spec/shell.md, Agent dock › One AI button, two tabs): the key
// tab until a configuration is usable, then the assistant tab, on Home and in every editor and
// viewer. Every provider request is answered by a mock.
import { expect, test, type Page, type Route } from '@playwright/test'
import {
  lastToolResult,
  mockMessages,
  passConnectionTest,
  textReply,
  toolReply,
} from './agent-helpers'
import { chooseProvider, closeAiDock } from './bar-menu-helpers'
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
async function useKey(page: Page, key = 'fake-gladoffice-test-key', remember = false) {
  const panel = page.locator('#ai-panel')
  await chooseProvider(panel, 'anthropic')
  await panel.locator('#model').fill('test-model')
  // typed, as a user replaces a held key (a fill without beforeinput leaves the field empty)
  await panel.locator('#key').fill('')
  await panel.locator('#key').pressSequentially(key)
  if (remember) await panel.locator('#remember').check()
  await panel.getByRole('button', { name: 'Use these settings' }).click()
}

const REFUSED = 'fake-refused-key'
/**
 * The provider refuses REFUSED, in the model lookup and in the completion a denied lookup
 * ends with, and passes every other key; install after `mockMessages`, whose replies the
 * other keys' messages reach. Returns the bodies of the messages refused.
 */
async function testKeys(page: Page): Promise<string[]> {
  const refusedBodies: string[] = []
  const refuse = (route: Route) =>
    route.fulfill({
      status: 401,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ type: 'error', error: { type: 'authentication_error' } }),
    })
  const refused = (route: Route) => route.request().headers()['x-api-key'] === REFUSED
  await page.route('https://api.anthropic.com/v1/models/**', (route) =>
    refused(route)
      ? refuse(route)
      : route.fulfill({
          status: 200,
          headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
          body: JSON.stringify({ id: 'test-model', type: 'model' }),
        }),
  )
  await page.route('https://api.anthropic.com/v1/messages', (route) => {
    if (!refused(route)) return route.fallback()
    refusedBodies.push(route.request().postData() ?? '')
    return refuse(route)
  })
  return refusedBodies
}

/** Go to AI assistant on the ready offer. */
async function goToAssistant(page: Page) {
  await page
    .getByRole('dialog', { name: 'The AI assistant is ready' })
    .getByRole('button', { name: 'Go to AI assistant' })
    .click()
  await expect(composer(page)).toBeVisible()
}

async function send(page: Page, text: string, reply: string) {
  await composer(page).fill(text)
  await composer(page).press('Enter')
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText(reply)
}

test('a kept conversation sends nothing after a failed replacement key, then sends with the next passing key', async ({
  page,
}) => {
  const keys: string[] = []
  const requests = await mockMessages(
    page,
    [textReply('Reply one.'), textReply('Reply two.')],
    keys,
  )
  const refusedBodies = await testKeys(page)
  await page.goto('/')
  await aiButton(page).click()
  await useKey(page)
  await goToAssistant(page)
  await send(page, 'First question', 'Reply one.')
  // a replacement key the provider refuses: the assistant goes off, nothing can be sent
  await keyTab(page).click()
  await useKey(page, REFUSED)
  await expect(page.locator('#ai-panel #settings-status')).toContainText(
    'stays off until the connection test passes',
  )
  // the conversation keeps its tab and transcript, its composer gone (shell.md, Agent dock)
  await assistantTab(page).click()
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText('Reply one.')
  await expect(composer(page)).toHaveCount(0)
  expect(requests).toHaveLength(1)
  // the refused key carried only the connection test, never the conversation
  for (const body of refusedBodies) expect(body).not.toContain('First question')
  await keyTab(page).click()
  // a passing key: the kept conversation goes on, with the new key and its history
  await useKey(page, 'fake-second-key')
  await goToAssistant(page)
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText('Reply one.')
  await send(page, 'Second question', 'Reply two.')
  expect(keys).toEqual(['fake-gladoffice-test-key', 'fake-second-key'])
  expect(requests[1]).toContain('First question')
  expect(keys).not.toContain(REFUSED)
})

test('the first request after a reload carries the remembered key', async ({ page }) => {
  await testKeys(page)
  const keys: string[] = []
  await mockMessages(page, [textReply('After the reload.')], keys)
  await page.goto('/')
  await aiButton(page).click()
  await useKey(page, 'fake-remembered-key', true)
  await goToAssistant(page)
  await page.reload()
  await aiButton(page).click()
  await expect(assistantTab(page)).toHaveAttribute('aria-selected', 'true')
  await send(page, 'Hello again', 'After the reload.')
  expect(keys).toEqual(['fake-remembered-key'])
})

test("a Home run's tab_activate brings Docs forward and the run answers in Home's conversation", async ({
  page,
}) => {
  await testKeys(page)
  const requests = await mockMessages(page, [
    toolReply('tabs_list', {}),
    (body) => {
      const tabs = lastToolResult(body).tabs as { id: string; kind: string }[]
      return toolReply('tab_activate', { tabId: tabs.find((tab) => tab.kind === 'docs')!.id })
    },
    textReply('Docs is in front.'),
  ])
  await page.goto('/')
  await aiButton(page).click()
  await useKey(page)
  await goToAssistant(page)
  await closeAiDock(page)
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  const docsTab = page.locator('.tab[aria-selected="true"]')
  const docsTitle = (await docsTab.getAttribute('title'))!
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await aiButton(page).click()
  await composer(page).fill('Show me my document.')
  await composer(page).press('Enter')
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveAttribute('title', docsTitle)
  await expect.poll(() => requests.length).toBe(3)
  // the answer stays in the shell conversation: back on Home it is there
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  if (!(await dock(page).isVisible())) await aiButton(page).click()
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText(
    'Docs is in front.',
  )
})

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
