// SPDX-License-Identifier: Apache-2.0
// The dock's workspace tools (docs/spec/agent-rpc.md, Workspace control): the AI creates
// a document in a background tab and writes in it through that tab's own tools. The
// provider is mocked: no request leaves the machine.
import { expect, test } from '@playwright/test'
import { editor } from './helpers'
import { configureProvider, mockMessages, textReply, toolReply } from './agent-helpers'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })

/** The JSON a workspace tool answered, from the last tool result in a request body. */
function lastToolResult(body: string): Record<string, unknown> {
  const { messages } = JSON.parse(body) as {
    messages: { role: string; content: string | { type: string; content?: unknown }[] }[]
  }
  for (const message of [...messages].reverse()) {
    if (typeof message.content === 'string') continue
    const result = message.content.find((block) => block.type === 'tool_result')
    if (!result) continue
    const content = result.content
    const text =
      typeof content === 'string'
        ? content
        : (content as { text: string }[]).map((part) => part.text).join('')
    return JSON.parse(text) as Record<string, unknown>
  }
  throw new Error('no tool result')
}

test('the dock creates a document in the background and writes in it', async ({ page }) => {
  await page.goto('/')
  const requests = await mockMessages(page, [
    toolReply('document_new', { kind: 'code' }),
    (body) =>
      toolReply('tab_execute', {
        tabId: lastToolResult(body).tabId,
        tool: 'text_apply',
        input: { ops: [{ op: 'insert', line: 1, text: 'Written by the assistant' }] },
      }),
    textReply('Done.'),
  ])
  await configureProvider(page)
  await page.getByRole('button', { name: 'New Text', exact: true }).click()
  await editor(page, 'code')
  const first = page.locator('.tab[aria-selected="true"]')
  const firstTitle = await first.getAttribute('title')
  await page.locator('#agent-dock-button').click()
  const dock = page.locator('#agent-dock')
  const composer = dock.getByRole('textbox', { name: 'Your message' })
  await composer.fill('Start a new text file and write a line in it.')
  await composer.press('Enter')
  await expect(dock.getByRole('log', { name: 'Conversation' })).toContainText('Done.')
  // the workspace tools sat beside the editor's own in the first request
  const tools = (JSON.parse(requests[0]!).tools as { name: string }[]).map((tool) => tool.name)
  expect(tools).toEqual(expect.arrayContaining(['text_apply', 'document_new', 'tab_execute']))
  expect(tools).not.toContain('tab_activate')
  // a background tab: the conversation's tab stays in front
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveAttribute('title', firstTitle!)
  await page.locator('.tab[aria-selected="false"]').click()
  const created = await editor(page, 'code')
  await expect(created.locator('.cm-content')).toContainText('Written by the assistant')
})
