// SPDX-License-Identifier: Apache-2.0
// Whole-run undo of a Sheets AI run that edited the sheet and created a CSV output,
// after the user opened that output (docs/spec/workspace-agent-host.md, Reserved
// output removal; docs/spec/sheets-agent.md). The provider is mocked: no request
// leaves the machine.
import { expect, test, type FrameLocator, type Page, type Route } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import { configureProvider } from './agent-helpers'

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST',
}
type Reply = { content: unknown[]; stop_reason: string }
const tool = (id: string, name: string, input: Record<string, unknown>): Reply => ({
  content: [{ type: 'tool_use', id, name, input }],
  stop_reason: 'tool_use',
})
const text = (value: string): Reply => ({
  content: [{ type: 'text', text: value }],
  stop_reason: 'end_turn',
})

/** The run: write A1 on the new sheet, copy that sheet to a CSV output, then answer. */
async function mockRun(page: Page) {
  const replies = [
    tool('toolu_edit', 'propose_operations', {
      summary: 'Fill A1',
      operations: [{ op: 'set_cell', sheetId: 'sheet-1', address: 'A1', value: 'AI value' }],
    }),
    tool('toolu_output', 'create_document', { type: 'csv', sheetId: 'sheet-1', title: 'Export' }),
    text('Done.'),
  ]
  await page.route('https://api.anthropic.com/v1/messages', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    await route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({
        id: 'msg',
        type: 'message',
        role: 'assistant',
        ...(replies.shift() ?? text('Done.')),
      }),
    })
  })
}

type Debug = Window & {
  __gladofficeDebug?: {
    univerAPI?: {
      getActiveWorkbook(): {
        getActiveSheet(): {
          getRange(range: string): { getValue(): unknown; setValue(value: unknown): unknown }
        }
      }
    }
  }
}
/** A cell's value through the grid's debug API. */
const cell = (frame: FrameLocator, ref: string) =>
  frame
    .locator('body')
    .evaluate(
      (_, at) =>
        (window as Debug).__gladofficeDebug?.univerAPI
          ?.getActiveWorkbook()
          .getActiveSheet()
          .getRange(at)
          .getValue() ?? null,
      ref,
    )

const dock = (page: Page) => page.locator('#agent-dock')
const outputTab = (page: Page) => page.locator('.tab', { hasText: 'Export' })

/** Run the mocked AI edit and open the CSV output it created. */
async function runAndOpenOutput(page: Page) {
  await mockRun(page)
  await configureProvider(page)
  await page.getByRole('button', { name: 'New Sheet', exact: true }).click()
  const source = await editor(page, 'sheets')
  await page.locator('#agent-dock-button').click()
  const composer = dock(page).getByRole('textbox', { name: 'Your message' })
  await composer.fill('Fill A1 and export the sheet as CSV.')
  await composer.press('Enter')
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText('Done.')
  await expect.poll(() => cell(source, 'A1')).toBe('AI value')
  await expect(outputTab(page)).toHaveCount(1)
  // The user opens the background output: it mounts in its own Sheets editor.
  await outputTab(page).click()
  await editor(page, 'sheets')
  const output = page.frameLocator('iframe[data-editor-kind="sheets"]').last()
  await expect.poll(() => cell(output, 'A1')).toBe('AI value')
  // Back to the source tab, whose dock holds the run.
  await page.locator('.tab').filter({ hasNotText: 'Export' }).filter({ hasText: /sheet/i }).click()
  await expect(dock(page).getByRole('button', { name: 'Undo run' })).toBeVisible()
  return { source, output }
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('Undo run restores the sheet and closes an opened CSV output', async ({ page }) => {
  const { source } = await runAndOpenOutput(page)
  await dock(page).getByRole('button', { name: 'Undo run' }).click()
  await expect(outputTab(page)).toHaveCount(0)
  await expect.poll(() => cell(source, 'A1')).toBe(null)
  await expect(
    dock(page).getByLabel('Changes', { exact: true }).getByText('Undone', { exact: true }).first(),
  ).toBeVisible()
})

test('Undo run refuses after the user edited the opened output', async ({ page }) => {
  const { source, output } = await runAndOpenOutput(page)
  await outputTab(page).click()
  await output
    .locator('body')
    .evaluate(() =>
      (window as Debug).__gladofficeDebug?.univerAPI
        ?.getActiveWorkbook()
        .getActiveSheet()
        .getRange('B2')
        .setValue('User edit'),
    )
  await expect.poll(() => cell(output, 'B2')).toBe('User edit')
  await page.locator('.tab').filter({ hasNotText: 'Export' }).filter({ hasText: /sheet/i }).click()
  await dock(page).getByRole('button', { name: 'Undo run' }).click()
  await expect(dock(page)).toContainText('These changes overlap later work. Nothing was undone.')
  await expect(outputTab(page)).toHaveCount(1)
  await expect.poll(() => cell(source, 'A1')).toBe('AI value')
  await expect.poll(() => cell(output, 'B2')).toBe('User edit')
})
