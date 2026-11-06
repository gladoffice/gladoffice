// SPDX-License-Identifier: Apache-2.0
// The dock's transcript (docs/spec/ai.md, Transcript): a failed request keeps the user's
// words with its cause and Retry, which takes its place; an answer renders its markdown. The provider is
// mocked: no request leaves the machine.
import { expect, test } from '@playwright/test'
import { editor } from './helpers'
import { configureProvider } from './agent-helpers'

test.use({ serviceWorkers: 'block' })

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST',
}

test('a failed request keeps the message, says why and retries', async ({ page }) => {
  await page.goto('/')
  let calls = 0
  await page.route('https://api.anthropic.com/v1/messages', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    calls++
    if (calls === 1)
      return route.fulfill({
        status: 401,
        headers: { ...cors, 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'error', error: { type: 'authentication_error' } }),
      })
    return route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({
        id: 'msg',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text: '## Summary\n\n- **First** point\n- Second point' }],
        stop_reason: 'end_turn',
      }),
    })
  })
  await configureProvider(page)
  await page.getByRole('link', { name: 'New Text', exact: true }).click()
  await editor(page, 'code')
  await page.locator('#agent-dock-button').click()
  const dock = page.locator('#agent-dock')
  const log = dock.getByRole('log', { name: 'Conversation' })
  const composer = dock.getByRole('textbox', { name: 'Your message' })
  await composer.fill('Summarize this file.')
  await composer.press('Enter')
  await expect(log).toContainText('Summarize this file.')
  await expect(log).toContainText('This request did not finish.')
  await expect(log).toContainText('The provider rejected the API key.')
  // nothing was said: the composer has the words back
  await expect(composer).toHaveValue('Summarize this file.')
  await dock.getByRole('button', { name: 'Retry' }).click()
  await expect(log.locator('strong', { hasText: 'First' })).toBeVisible()
  await expect(log.locator('li')).toHaveCount(2)
  await expect(log).not.toContainText('**')
  // Retry takes the failed attempt's place: the words once, no failure note (ai.md, Transcript)
  await expect(log).not.toContainText('This request did not finish.')
  await expect(log.getByText('Summarize this file.')).toHaveCount(1)
})
