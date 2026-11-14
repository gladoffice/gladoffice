// SPDX-License-Identifier: Apache-2.0
// The dock's workspace tools (docs/spec/agent-rpc.md, Workspace control): the AI creates
// a document in a background tab and writes in it through that tab's own tools. The
// provider is mocked: no request leaves the machine.
import { expect, test, type FrameLocator } from '@playwright/test'
import JSZip from 'jszip'
import { editor, fallbackFileApis, saveDownload } from './helpers'
import { cell } from './sheets-helpers'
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
  await page.getByRole('link', { name: 'New Text', exact: true }).click()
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

/** Every cell value text of a saved workbook: its sheet XML and shared strings. */
async function savedText(bytes: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(bytes)
  const parts = Object.keys(zip.files).filter((name) =>
    /^xl\/(worksheets\/sheet\d+|sharedStrings)\.xml$/.test(name),
  )
  return (await Promise.all(parts.map((name) => zip.file(name)!.async('string')))).join('\n')
}

test('the workspace control undoes a Sheets user edit, then the AI edit, and each save keeps the rest', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const sheetsTab = (body: string) =>
    (lastToolResult(body).tabs as { id: string; kind: string }[]).find(
      (tab) => tab.kind === 'sheets',
    )!.id
  let sheetId = ''
  await mockMessages(page, [
    toolReply('tabs_list', {}),
    (body) =>
      toolReply('tab_execute', {
        tabId: sheetsTab(body),
        tool: 'propose_operations',
        input: {
          summary: 'Write B1',
          operations: [{ op: 'set_cell', sheetId, address: 'B1', value: 4242 }],
        },
      }),
    textReply('Written.'),
    toolReply('tabs_list', {}),
    (body) => toolReply('undo', { tabId: sheetsTab(body) }),
    textReply('Undone once.'),
    toolReply('tabs_list', {}),
    (body) => toolReply('undo', { tabId: sheetsTab(body) }),
    textReply('Undone twice.'),
  ])
  await configureProvider(page)
  await page.getByRole('link', { name: 'New Sheet', exact: true }).click()
  const grid = await editor(page, 'sheets')
  await expect(grid.locator('#univer-container canvas').first()).toBeVisible()
  sheetId = await grid.locator('body').evaluate(() =>
    (
      window as Window & {
        __gladofficeDebug?: {
          univerAPI?: { getActiveWorkbook(): { getActiveSheet(): { getSheetId(): string } } }
        }
      }
    )
      .__gladofficeDebug!.univerAPI!.getActiveWorkbook()
      .getActiveSheet()
      .getSheetId(),
  )
  // the conversation runs in another tab: a tab's own conversation cannot undo under it
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await page.getByRole('link', { name: 'New Text', exact: true }).click()
  await editor(page, 'code')
  const workbookTab = page.locator('.tab').nth(0)
  const textTab = page.locator('.tab').nth(1)
  await page.locator('#agent-dock-button').click()
  const ask = async (text: string, answer: string) => {
    const dock = page.locator('#agent-dock')
    const composer = dock.getByRole('textbox', { name: 'Your message' })
    await composer.fill(text)
    await composer.press('Enter')
    await expect(dock.getByRole('log', { name: 'Conversation' })).toContainText(answer)
  }
  const inWorkbook = async (): Promise<FrameLocator> => {
    await workbookTab.click()
    return editor(page, 'sheets')
  }
  const save = async (name: string) => savedText((await saveDownload(page, testInfo, name)).bytes)

  // using another tab asks once per run
  const asking = ask('Write 4242 in B1 of the workbook.', 'Written.')
  await page.locator('#agent-dock').getByRole('button', { name: 'Allow once' }).click()
  await asking
  // the user's own edit after the AI's: A1, the active cell
  let frame = await inWorkbook()
  await expect.poll(() => cell(frame, 'B1')).toBe(4242)
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.type('typed by hand')
  await page.keyboard.press('Enter')
  await expect.poll(() => cell(frame, 'A1')).toBe('typed by hand')

  // the latest change goes first: the user's edit; the save keeps the AI's value
  await textTab.click()
  // undo in another tab asks first too, once per run (docs/spec/ai.md, Other tabs)
  const undoOnce = ask('Undo the last change in the workbook.', 'Undone once.')
  await page.locator('#agent-dock').getByRole('button', { name: 'Allow once' }).click()
  await undoOnce
  frame = await inWorkbook()
  await expect.poll(() => cell(frame, 'A1')).toBeFalsy()
  await expect.poll(() => cell(frame, 'B1')).toBe(4242)
  let saved = await save('undo-once.xlsx')
  expect(saved).toContain('4242')
  expect(saved).not.toContain('typed by hand')

  // then the AI's edit: the save has neither
  await textTab.click()
  const undoTwice = ask('Undo once more.', 'Undone twice.')
  await page.locator('#agent-dock').getByRole('button', { name: 'Allow once' }).click()
  await undoTwice
  frame = await inWorkbook()
  await expect.poll(() => cell(frame, 'B1')).toBeFalsy()
  saved = await save('undo-twice.xlsx')
  expect(saved).not.toContain('4242')
  expect(saved).not.toContain('typed by hand')
})
