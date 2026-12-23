// SPDX-License-Identifier: Apache-2.0
// Confirming destructive actions in the dock (docs/spec/ai.md): the AI's call that would
// delete a long run of lines waits for Allow once or Deny. The provider is mocked:
// no request leaves the machine.
import { expect, test } from '@playwright/test'
import { editor } from './helpers'
import { configureProvider, mockMessages, textReply, toolReply } from './agent-helpers'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })

test('the dock asks before a destructive call and runs it only when allowed', async ({ page }) => {
  await page.goto('/')
  const lines = Array.from({ length: 70 }, (_, index) => `row ${index + 1}`).join('\n')
  const remove = { ops: [{ op: 'replaceLines', from: 1, to: 60, text: '' }] }
  const requests = await mockMessages(page, [
    toolReply('text_apply', { ops: [{ op: 'insert', line: 1, text: lines }] }),
    toolReply('text_apply', remove),
    textReply('I kept the lines.'),
    toolReply('text_apply', remove),
    textReply('Deleted.'),
  ])
  await configureProvider(page)
  await page.locator('.create-card.code').click()
  const code = await editor(page, 'code')
  await page.locator('#ai-button').click()
  const dock = page.locator('#agent-dock')
  const composer = dock.getByRole('textbox', { name: 'Your message' })
  const conversation = dock.getByRole('log', { name: 'Conversation' })

  await composer.fill('Write 70 rows, then delete the first 60.')
  await composer.press('Enter')
  // writing new lines ran at once; the deletion waits for the user
  await expect(dock.getByText('Allow this action?')).toBeVisible()
  // the reason names what it counts (docs/spec/ai.md, `a large deletion names what it counts`)
  await expect(dock.getByText('Delete or replace lines: 60')).toBeVisible()
  await expect(code.locator('.cm-content')).toContainText('row 1')
  await dock.getByRole('button', { name: 'Deny' }).click()
  await expect(conversation).toContainText('I kept the lines.')
  await expect(dock.getByText('Allow this action?')).toHaveCount(0)
  // the model heard that the user declined; nothing was deleted
  expect(requests[2]).toContain('The user declined this action')
  await expect(code.locator('.cm-content')).toContainText('row 30')
  // a document created here shows no hint about instructions inside files
  await expect(dock.getByText('This document was opened from a file.')).toHaveCount(0)

  // the answer shows before the run has ended, and Enter sends nothing until then
  await expect(dock.getByRole('button', { name: 'Send', exact: true })).toBeVisible()
  await composer.fill('Delete them now.')
  await composer.press('Enter')
  await expect(dock.getByText('Allow this action?')).toBeVisible()
  await dock.getByRole('button', { name: 'Allow once' }).click()
  await expect(conversation).toContainText('Deleted.')
  await expect(code.locator('.cm-content')).toContainText('row 70')
  await expect(code.locator('.cm-content')).not.toContainText('row 30')
})
