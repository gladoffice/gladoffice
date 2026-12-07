// SPDX-License-Identifier: Apache-2.0
// The assistant asks where (docs/spec/command-search.md): in Docs, the dock's model calls
// find_control and then show_control, and the control is revealed and spotlit as the command
// search shows it. The provider is mocked: no request leaves the machine.
import { expect, test } from '@playwright/test'
import { editor } from './helpers'
import { configureProvider, mockMessages, textReply, toolReply } from './agent-helpers'
import { pressAiButton } from './bar-menu-helpers'
import { expectSpotlight, recordSpotlight } from './helpers/command-search'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })

/** The JSON of the last tool result in a provider request body. */
function lastToolResult(body: string): Record<string, unknown> {
  const { messages } = JSON.parse(body) as {
    messages: { content: string | { type: string; content?: unknown }[] }[]
  }
  for (const message of [...messages].reverse()) {
    if (typeof message.content === 'string') continue
    const result = message.content.find((block) => block.type === 'tool_result')
    if (!result) continue
    const content = result.content
    return JSON.parse(
      typeof content === 'string'
        ? content
        : (content as { text: string }[]).map((part) => part.text).join(''),
    ) as Record<string, unknown>
  }
  throw new Error('no tool result')
}

test('the assistant shows where a control is and spotlights it', async ({ page }) => {
  // "Use these settings" checks the connection with the model's own address
  await page.route('https://api.anthropic.com/v1/models/**', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'test-model' }),
    }),
  )
  await page.goto('/')
  let found: { id: string; name: string; path: string[] }[] = []
  const requests = await mockMessages(page, [
    toolReply('find_control', { query: 'bold' }),
    (body) => {
      found = lastToolResult(body).controls as typeof found
      return toolReply('show_control', { id: found[0]!.id })
    },
    textReply('Bold is on the Home tab, in Font.'),
  ])
  await configureProvider(page)
  await page.locator('.create-card[data-kind="docs"]').click()
  const root = await editor(page, 'docs')
  await expect(root.locator('.gladoffice-quick-access')).toBeVisible({ timeout: 60_000 })
  const before = await root.locator('.editor-scroll .tiptap').first().innerHTML()
  await page.locator('#ai-button').click()
  const dock = page.locator('#agent-dock')
  const composer = dock.getByRole('textbox', { name: 'Your message' })
  await composer.fill('Where is Bold?')
  await recordSpotlight(page)
  await composer.press('Enter')
  await expect(dock.getByRole('log', { name: 'Conversation' })).toContainText(
    'Bold is on the Home tab',
  )
  // the tools sat beside the editor's own, and the search's ranking put Bold first
  const tools = (JSON.parse(requests[0]!).tools as { name: string }[]).map((tool) => tool.name)
  expect(tools).toEqual(expect.arrayContaining(['find_control', 'show_control']))
  expect(found[0]).toMatchObject({ id: 'home.bold', name: 'Bold' })
  expect(lastToolResult(requests[2]!)).toMatchObject({ id: 'home.bold', shown: true })
  // the control carried the spotlight, and nothing ran
  await expectSpotlight(root.locator('[data-command="home.bold"]'))
  expect(await root.locator('.editor-scroll .tiptap').first().innerHTML()).toBe(before)
})

test('on a phone the assistant finds Settings in the bar Menu and shows its row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  let found: { id: string; path: string[] }[] = []
  const requests = await mockMessages(page, [
    toolReply('find_control', { query: 'Settings' }),
    (body) => {
      found = lastToolResult(body).controls as typeof found
      return toolReply('show_control', { id: found[0]!.id })
    },
    textReply('Settings are in the Menu.'),
  ])
  await configureProvider(page)
  await pressAiButton(page)
  const dock = page.locator('#agent-dock')
  const composer = dock.getByRole('textbox', { name: 'Your message' })
  await composer.fill('Where are Settings?')
  await composer.press('Enter')
  await expect(dock.getByRole('log', { name: 'Conversation' })).toContainText('in the Menu')
  // the desktop button is hidden: the Menu's row is found, under the Menu
  expect(found[0]).toMatchObject({ id: 'shell:settings-button' })
  expect(found[0]!.path).toContain('Menu')
  expect(lastToolResult(requests[2]!)).toMatchObject({
    id: 'shell:settings-button',
    shown: true,
  })
  await expect(page.locator('#bar-menu-list [data-command="settings-button"]')).toBeVisible()
})
