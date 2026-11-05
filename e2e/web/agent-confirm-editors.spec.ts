// SPDX-License-Identifier: Apache-2.0
// Confirming destructive actions (docs/spec/ai.md) in the editors that run in their own
// frame: the dock's question reaches Docs, Sheets, Slides and Design through each mount's
// forwarding. The provider is mocked: no request leaves the machine.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor } from './helpers'
import { configureProvider, mockMessages, textReply, toolReply } from './agent-helpers'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })

const dock = (page: Page) => page.locator('#agent-dock')

/** Send one request whose scripted destructive call must wait; Deny it. */
async function denied(page: Page, requests: string[]) {
  await page.locator('#agent-dock-button').click()
  const composer = dock(page).getByRole('textbox', { name: 'Your message' })
  await composer.fill('Delete it all.')
  await composer.press('Enter')
  await expect(dock(page).getByText('Allow this action?')).toBeVisible()
  await dock(page).getByRole('button', { name: 'Deny' }).click()
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText('Kept.')
  expect(requests[1]).toContain('The user declined this action')
}

test('Docs asks before deleting many blocks', async ({ page }) => {
  await page.goto('/')
  const blockIndexes = Array.from({ length: 12 }, (_, index) => index)
  const requests = await mockMessages(page, [
    toolReply('apply_ops', { ops: [{ op: 'deleteBlocks', target: { blockIndexes } }] }),
    textReply('Kept.'),
  ])
  await configureProvider(page)
  await page.getByRole('link', { name: 'New Doc', exact: true }).click()
  const frame = await editor(page, 'docs')
  await frame.locator('.tiptap').first().click()
  await page.keyboard.type(Array.from({ length: 14 }, (_, i) => `Paragraph ${i + 1}.`).join('\n'))
  await denied(page, requests)
  await expect(frame.locator('.tiptap').first()).toContainText('Paragraph 12.')
})

const sheetId = (frame: FrameLocator) =>
  frame.locator('body').evaluate(() => {
    type Api = { getActiveWorkbook(): { getSheets(): { getSheetId(): string }[] } }
    const debug = (window as { __gladofficeDebug?: { univerAPI?: Api } }).__gladofficeDebug
    return debug?.univerAPI?.getActiveWorkbook().getSheets()[0]?.getSheetId() ?? ''
  })

test('Sheets asks before deleting many rows', async ({ page }) => {
  await page.goto('/')
  await configureProvider(page)
  await page.getByRole('link', { name: 'New Sheet', exact: true }).click()
  const frame = await editor(page, 'sheets')
  await expect.poll(() => sheetId(frame), { timeout: 60_000 }).not.toBe('')
  const id = await sheetId(frame)
  const requests = await mockMessages(page, [
    toolReply('propose_operations', {
      summary: 'Delete rows',
      operations: [{ op: 'delete_rows', sheetId: id, row: 1, count: 15 }],
    }),
    textReply('Kept.'),
  ])
  await denied(page, requests)
  await expect(dock(page).getByText('Delete rows: 15')).toHaveCount(0)
})

for (const kind of ['slides', 'design'] as const) {
  test(`${kind === 'slides' ? 'Slides' : 'Design'} asks before removing a page`, async ({
    page,
  }) => {
    await page.goto('/')
    const requests = await mockMessages(page, [
      toolReply('design_apply', { ops: [{ op: 'removePage', page: 0 }] }),
      textReply('Kept.'),
    ])
    await configureProvider(page)
    await page
      .getByRole('link', { name: kind === 'slides' ? 'New Slides' : 'New Design', exact: true })
      .click()
    const frame = await editor(page, kind)
    await expect(frame.locator('.artboard-viewport [data-artboard-page]').first()).toBeVisible({
      timeout: 60_000,
    })
    await denied(page, requests)
    await expect(frame.locator('.artboard-viewport [data-artboard-page]').first()).toBeVisible()
  })
}
