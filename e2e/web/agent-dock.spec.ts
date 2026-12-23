// SPDX-License-Identifier: Apache-2.0
// The shared agent panel in the shell dock (docs/spec/shell.md, Agent dock),
// against a mocked Anthropic endpoint: no request leaves the machine.
import { expect, test, type Page, type Route } from '@playwright/test'
import { allowClipboard, clipboardTestOptions, editor, fallbackFileApis } from './helpers'
import { openPdf } from './pdf-helpers'
import { configureProvider } from './agent-helpers'
import { openBarMenu } from './bar-menu-helpers'

// Provider requests must reach the route mock instead of the service worker.
test.use({ ...clipboardTestOptions, serviceWorkers: 'block' })

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST',
}
type Reply = { content: unknown[]; stop_reason: string } | { sse: string }
const text = (value: string): Reply => ({
  content: [{ type: 'text', text: value }],
  stop_reason: 'end_turn',
})
const insert = (html: string): Reply => ({
  content: [
    {
      type: 'tool_use',
      id: 'toolu_dock_1',
      name: 'insert_content',
      input: { html, afterBlockIndex: -1 },
    },
  ],
  stop_reason: 'tool_use',
})

const event = (data: { type: string } & Record<string, unknown>) =>
  `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`
/** The same tool call as Anthropic's server-sent events, the transport's normal path. */
const streamedInsert = (html: string): Reply => {
  const json = JSON.stringify({ html, afterBlockIndex: -1 })
  const half = Math.floor(json.length / 2)
  return {
    sse:
      event({ type: 'message_start', message: { id: 'msg', role: 'assistant', content: [] } }) +
      event({ type: 'ping' }) +
      event({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'tool_use', id: 'toolu_dock_1', name: 'insert_content', input: {} },
      }) +
      event({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'input_json_delta', partial_json: json.slice(0, half) },
      }) +
      event({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'input_json_delta', partial_json: json.slice(half) },
      }) +
      event({ type: 'content_block_stop', index: 0 }) +
      event({ type: 'message_delta', delta: { stop_reason: 'tool_use' } }) +
      event({ type: 'message_stop' }),
  }
}

/** Answer each provider request with the next scripted reply; a pending promise holds one. */
async function mockProvider(page: Page, replies: (Reply | Promise<Reply>)[]) {
  const requests: string[] = []
  await page.route('https://api.anthropic.com/v1/messages', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    requests.push(route.request().postData() ?? '')
    const reply = await (replies.shift() ?? text('Done.'))
    await route
      .fulfill(
        'sse' in reply
          ? {
              status: 200,
              headers: { ...cors, 'content-type': 'text/event-stream' },
              body: reply.sse,
            }
          : {
              status: 200,
              headers: { ...cors, 'content-type': 'application/json' },
              body: JSON.stringify({ id: 'msg', type: 'message', role: 'assistant', ...reply }),
            },
      )
      .catch(() => {
        /* The page aborted the request (Stop). */
      })
  })
  return requests
}

const dock = (page: Page) => page.locator('#agent-dock')
const composer = (page: Page) => dock(page).getByRole('textbox', { name: 'Your message' })
const transcript = (page: Page) => dock(page).getByRole('log', { name: 'Conversation' })

async function newDoc(page: Page) {
  await page.locator('.create-card.docs').click()
  return editor(page, 'docs')
}
async function openDock(page: Page) {
  await page.locator('#ai-button').click()
  await expect(dock(page)).toBeVisible()
  await expect(composer(page)).toBeFocused()
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('no agent dock loads until a provider is configured or the AI button opens it', async ({
  page,
}) => {
  const requests = await mockProvider(page, [])
  await newDoc(page)
  await page.waitForTimeout(500)
  await expect(dock(page)).toHaveCount(0)
  await configureProvider(page)
  await expect(page.locator('#ai-button')).toHaveAttribute('aria-pressed', 'false')
  await openDock(page)
  await expect(page.locator('#ai-button')).toHaveAttribute('aria-pressed', 'true')
  // Escape while idle closes the dock.
  await composer(page).press('Escape')
  await expect(dock(page)).toBeHidden()
  // On Home the AI button opens the assistant too: the shell conversation (shell.md, Agent
  // dock › Everywhere); nothing is sent until Send
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await page.locator('#ai-button').click()
  await expect(page.locator('#agent-dock-assistant-tab')).toHaveAttribute('aria-selected', 'true')
  await expect(composer(page)).toBeVisible()
  await expect(page.locator('#ai-panel #provider')).toBeHidden()
  expect(requests).toHaveLength(0)
})

test('the agent dock runs a mocked Docs edit and undoes the whole run', async ({ page }) => {
  // The tool call streams; the final answer is a buffered JSON reply.
  const requests = await mockProvider(page, [
    streamedInsert('<p>Inserted by the dock agent</p>'),
    text('I added the sentence.'),
  ])
  await configureProvider(page)
  const frame = await newDoc(page)
  await openDock(page)
  await composer(page).fill('Add a sentence at the start.')
  await composer(page).press('Enter')
  await expect(frame.locator('.tiptap').first()).toContainText('Inserted by the dock agent')
  await expect(transcript(page)).toContainText('I added the sentence.')
  await expect(transcript(page)).toContainText('Add a sentence at the start.')
  expect(requests).toHaveLength(2)
  expect(requests[0]).toContain('insert_content')
  expect(JSON.parse(requests[0]).stream).toBe(true)
  const changes = dock(page).getByLabel('Changes', { exact: true })
  await expect(changes.locator('.receipt')).toHaveCount(1)
  await expect(changes.getByRole('button', { name: 'Undo change' })).toHaveCount(0)
  await dock(page).getByRole('button', { name: 'Undo run' }).click()
  await expect(frame.locator('.tiptap').first()).not.toContainText('Inserted by the dock agent')
  await expect(
    dock(page).getByLabel('Changes', { exact: true }).getByText('Undone', { exact: true }),
  ).toBeVisible()
})

test('Undo run says to undo later edits first when the run is not the latest change', async ({
  page,
}) => {
  await mockProvider(page, [streamedInsert('<p>One undoable change</p>'), text('Added.')])
  await configureProvider(page)
  const frame = await newDoc(page)
  await openDock(page)
  await composer(page).fill('Add one sentence.')
  await composer(page).press('Enter')
  const editor = frame.locator('.tiptap').first()
  await expect(editor).toContainText('One undoable change')
  await expect(transcript(page)).toContainText('Added.')
  // A later manual edit comes first.
  await editor.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' Typed by hand')
  await expect(editor).toContainText('Typed by hand')
  await dock(page).getByRole('button', { name: 'Undo run' }).click()
  await expect(dock(page)).toContainText('Later edits came after this run.')
  await expect(editor).toContainText('One undoable change')
  await expect(editor).toContainText('Typed by hand')
})

test('Stop cancels a slow agent stream', async ({ page }) => {
  let release!: (reply: Reply) => void
  const slow = new Promise<Reply>((resolve) => (release = resolve))
  const requests = await mockProvider(page, [slow])
  const aborted: string[] = []
  page.on('requestfailed', (request) => {
    // the message stream only, not the connection test of Use these settings
    if (request.url().startsWith('https://api.anthropic.com/v1/messages'))
      aborted.push(request.url())
  })
  await configureProvider(page)
  const frame = await newDoc(page)
  await openDock(page)
  await composer(page).fill('Write a long report.')
  await composer(page).press('Enter')
  const stop = dock(page).getByRole('button', { name: 'Stop', exact: true })
  await expect(stop).toBeVisible()
  await expect.poll(() => requests.length).toBe(1)
  await stop.click()
  await expect(dock(page).getByRole('button', { name: 'Send', exact: true })).toBeVisible()
  await expect.poll(() => aborted.length).toBe(1)
  // A late answer from the provider changes nothing.
  release(insert('<p>Too late</p>'))
  await page.waitForTimeout(1000)
  await expect(frame.locator('.tiptap').first()).not.toContainText('Too late')
  expect(requests).toHaveLength(1)
})

test('each tab keeps its own agent conversation and closing a tab disposes it', async ({
  page,
}) => {
  test.slow()
  const pending = new Promise<Reply>(() => {})
  const requests = await mockProvider(page, [text('Reply for the first document.'), pending])
  const aborted: string[] = []
  page.on('requestfailed', (request) => {
    // the message stream only, not the connection test of Use these settings
    if (request.url().startsWith('https://api.anthropic.com/v1/messages'))
      aborted.push(request.url())
  })
  await configureProvider(page)
  await newDoc(page)
  await openDock(page)
  await composer(page).fill('Question about the first document')
  await composer(page).press('Enter')
  await expect(transcript(page)).toContainText('Reply for the first document.')
  const first = page.locator('.tab[aria-selected="true"]')
  const firstId = await first.getAttribute('id')

  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await newDoc(page)
  await expect(dock(page)).toBeVisible()
  // Switching tabs never moves focus into the dock.
  await expect(composer(page)).not.toBeFocused()
  await expect(transcript(page)).not.toContainText('Reply for the first document.')
  await composer(page).fill('Draft for the second document')

  await page.locator(`#${firstId}`).click()
  await expect(transcript(page)).toContainText('Reply for the first document.')
  await expect(composer(page)).toHaveValue('')

  // Closing a tab ends its session: its open provider request is aborted.
  await composer(page).fill('A second, slow question')
  await composer(page).press('Enter')
  await expect.poll(() => requests.length).toBe(2)
  await page.locator(`#${firstId} .tab-close`).click()
  await expect(page.locator(`#${firstId}`)).toHaveCount(0)
  await expect.poll(() => aborted.length).toBe(1)
  await expect(transcript(page)).not.toContainText('Reply for the first document.')
  await expect(composer(page)).toHaveValue('Draft for the second document')
})

test('the command palette opens the agent dock', async ({ page }) => {
  await mockProvider(page, [])
  await configureProvider(page)
  await newDoc(page)
  // Ctrl+K belongs to Docs inside the editor; the shell palette opens from the shell.
  await page.locator('#theme-button').focus()
  await page.keyboard.press('Control+k')
  const palette = page.locator('#command-palette')
  await expect(palette).toBeVisible()
  await palette.getByRole('searchbox').fill('Open AI assistant')
  await page.keyboard.press('Enter')
  await expect(dock(page)).toBeVisible()
  await expect(composer(page)).toBeFocused()
})

test('the agent dock fits a phone screen as a bottom sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockProvider(page, [])
  await configureProvider(page)
  await newDoc(page)
  // on a phone the AI button is a row of the bar's Menu (shell.md, Header › Narrow bar)
  await expect(page.locator('#ai-button')).toBeHidden()
  const toggle = (await openBarMenu(page)).getByRole('menuitemcheckbox')
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(dock(page)).toBeVisible()
  await expect(page.locator('#bar-menu-list')).toBeHidden()
  const box = (await dock(page).boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
  expect(box.y + box.height).toBeLessThanOrEqual(844)
  expect(box.height).toBeLessThanOrEqual(844 * 0.85 + 1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await expect(dock(page).getByRole('button', { name: 'Send', exact: true })).toBeInViewport()
})

test('a PDF chip in the empty dock fills the trusted prompt and Send sends it', async ({
  page,
}) => {
  const requests = await mockProvider(page, [text('A short summary of the PDF.')])
  await configureProvider(page)
  const frame = await openPdf(page)
  // the ribbon has no AI controls of its own (shell.md, Agent dock)
  await expect(frame.locator('[data-testid^="pdf-ai-"]')).toHaveCount(0)
  await openDock(page)
  const chip = transcript(page)
    .getByRole('group', { name: 'Suggested prompts' })
    .getByRole('button', { name: 'Summarize', exact: true })
  await chip.click()
  await expect
    .poll(() => composer(page).inputValue())
    .toContain('Summarize the captured selection, or the PDF')
  expect(requests).toHaveLength(0)
  await composer(page).press('Enter')
  await expect(transcript(page)).toContainText('A short summary of the PDF.')
  expect(requests).toHaveLength(1)
  expect(requests[0]).toContain('Summarize the captured selection, or the PDF')
})

test('the agent dock follows the shell language and theme live', async ({ page }) => {
  const requests = await mockProvider(page, [])
  await configureProvider(page)
  await newDoc(page)
  await openDock(page)
  await composer(page).fill('Draft kept across languages')
  await page.locator('#language-button').click()
  await page.getByRole('menuitemradio', { name: 'العربية', exact: true }).click()
  const panel = dock(page).locator('aside')
  await expect(panel).toHaveAttribute('dir', 'rtl')
  await expect(panel).toHaveAttribute('lang', 'ar')
  await expect(panel.locator('textarea')).toHaveValue('Draft kept across languages')
  // Right-to-left: the dock sits at the inline end, on the left.
  const box = (await dock(page).boundingBox())!
  expect(box.x).toBeLessThan(10)
  await page.locator('#theme-button').click()
  await expect(panel).toHaveAttribute('data-theme', 'dark')
  expect(requests).toHaveLength(0)
})

test('New chat clears the conversation and keeps Undo run', async ({ page }) => {
  const requests = await mockProvider(page, [
    streamedInsert('<p>Kept across New chat</p>'),
    text('I added the sentence.'),
    text('A fresh answer.'),
  ])
  await configureProvider(page)
  const frame = await newDoc(page)
  await openDock(page)
  const newChat = dock(page).getByRole('button', { name: 'New chat', exact: true })
  await expect(newChat).toBeDisabled()
  await composer(page).fill('Add a sentence at the start.')
  await composer(page).press('Enter')
  await expect(transcript(page)).toContainText('I added the sentence.')
  await expect(frame.locator('.tiptap').first()).toContainText('Kept across New chat')
  await composer(page).fill('An unsent idea')
  await newChat.click()
  await expect(transcript(page)).not.toContainText('I added the sentence.')
  await expect(transcript(page)).not.toContainText('Add a sentence at the start.')
  await expect(composer(page)).toHaveValue('An unsent idea')
  await expect(dock(page).getByRole('button', { name: 'Use last prompt' })).toHaveCount(0)
  expect(requests).toHaveLength(2)
  // The earlier change stays listed and undoable.
  await dock(page).getByRole('button', { name: 'Undo run' }).click()
  await expect(frame.locator('.tiptap').first()).not.toContainText('Kept across New chat')
  // The next request starts without the earlier conversation.
  await composer(page).fill('A new question')
  await composer(page).press('Enter')
  await expect(transcript(page)).toContainText('A fresh answer.')
  expect(requests).toHaveLength(3)
  expect(requests[2]).toContain('A new question')
  expect(requests[2]).not.toContain('Add a sentence at the start.')
  expect(requests[2]).not.toContain('I added the sentence.')
})

test('the Docs batch edit queue is shown and sent from the dock', async ({ page }) => {
  const requests = await mockProvider(page, [text('I will apply the queued edits.')])
  await configureProvider(page)
  const frame = await newDoc(page)
  const body = frame.locator('.tiptap').first()
  await body.click()
  await page.keyboard.type('Tide pools hold small worlds.')
  await openDock(page)
  const queue = dock(page).getByLabel('Queued edits', { exact: true })
  await expect(queue).toHaveCount(0)
  // Queue a passage in Docs: the dock shows it live.
  await body.locator('p').first().click({ clickCount: 3 })
  await frame.locator('.ai-ask-trigger').click()
  await frame.getByPlaceholder('Describe the change…').fill('Make it formal')
  await frame.getByRole('button', { name: 'Add to queue', exact: true }).click()
  await expect(queue).toContainText('Make it formal')
  await expect(queue).toContainText('Tide pools hold small worlds.')
  // Editing in the dock round-trips through the Docs queue.
  await queue.getByRole('button', { name: 'Edit instruction' }).click()
  const instruction = queue.getByRole('textbox', { name: 'Instruction' })
  await instruction.fill('Make it formal and short')
  await instruction.press('Enter')
  await expect(queue).toContainText('Make it formal and short')
  expect(requests).toHaveLength(0)
  // One explicit batch Send makes one request and consumes the row.
  await queue.getByRole('button', { name: 'Send queued edits' }).click()
  await expect(transcript(page)).toContainText('I will apply the queued edits.')
  expect(requests).toHaveLength(1)
  expect(requests[0]).toContain('Make it formal and short')
  await expect(queue).toHaveCount(0)
})

test('the Docs dock chip AI Summarize sends its trusted prompt', async ({ page }) => {
  const requests = await mockProvider(page, [text('Here is the summary.')])
  await configureProvider(page)
  const frame = await newDoc(page)
  await frame.locator('.tiptap').first().click()
  await page.keyboard.type('Tide pools hold small worlds.')
  await openDock(page)
  await dock(page)
    .getByRole('group', { name: 'Suggested prompts' })
    .getByRole('button', { name: 'AI Summarize' })
    .click()
  await expect(composer(page)).toHaveValue(
    'Summarize the main content and key points of this document',
  )
  await composer(page).press('Enter')
  await expect(transcript(page)).toContainText('Here is the summary.')
  expect(requests).toHaveLength(1)
  expect(requests[0]).toContain('Summarize the main content and key points of this document')
  expect(requests[0]).toContain('Tide pools hold small worlds.')
})

test('Docs Ask AI Send now sends the typed instruction with the selection through the dock', async ({
  page,
}) => {
  const requests = await mockProvider(page, [text('Rewritten formally.')])
  await configureProvider(page)
  const frame = await newDoc(page)
  const body = frame.locator('.tiptap').first()
  await body.click()
  await page.keyboard.type('Tide pools hold small worlds.')
  await body.locator('p').first().click({ clickCount: 3 })
  await frame.locator('.ai-ask-trigger').click()
  await frame.getByPlaceholder('Describe the change…').fill('Make it formal')
  await frame.getByRole('button', { name: 'Send now', exact: true }).click()
  await expect(dock(page)).toBeVisible()
  await expect(transcript(page)).toContainText('Rewritten formally.')
  await expect(transcript(page)).toContainText('Make it formal')
  expect(requests).toHaveLength(1)
  expect(requests[0]).toContain('Make it formal')
  expect(requests[0]).toContain('Selected text')
})

test('a citation in a Docs answer selects the cited paragraph; Copy reply copies it', async ({
  page,
  context,
}) => {
  await allowClipboard(context)
  await mockProvider(page, [text('The answer is in [the second paragraph](docnav://block/1).')])
  await configureProvider(page)
  const frame = await newDoc(page)
  await frame.locator('.tiptap').first().click()
  await page.keyboard.type('First paragraph.')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Second paragraph here.')
  await openDock(page)
  await composer(page).fill('Where is it?')
  await composer(page).press('Enter')
  const citation = transcript(page).getByRole('button', { name: 'the second paragraph' })
  // Ask AI appears only for a focused, nonempty editor selection.
  await expect(frame.locator('.ai-ask-trigger')).toHaveCount(0)
  await citation.click()
  await expect(frame.locator('.ai-ask-trigger')).toBeVisible()
  await frame.locator('.ai-ask-trigger').click()
  await expect(frame.locator('.ai-ask-pop-sub')).toHaveText('Second paragraph here.')
  await frame.locator('.ai-ask-pop-input').press('Escape')
  // "Copied" shows for 1.2 s, which a slow machine can miss: it stays here
  await page.evaluate(() => {
    const set = window.setTimeout.bind(window)
    window.setTimeout = ((run: () => void, ms?: number) =>
      set(run, ms === 1200 ? 3_600_000 : ms)) as typeof window.setTimeout
  })
  await transcript(page).getByRole('button', { name: 'Copy reply' }).click()
  await expect(transcript(page).getByRole('button', { name: 'Copied' })).toBeVisible()
  await composer(page).focus()
  await composer(page).press('ControlOrMeta+v')
  await expect(composer(page)).toHaveValue(
    'The answer is in [the second paragraph](docnav://block/1).',
  )
})

test('the Sheets dock chip AI Check sends its trusted prompt', async ({ page }) => {
  const requests = await mockProvider(page, [text('No problems found.')])
  await configureProvider(page)
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await frame.locator('body').evaluate(() =>
    (
      window as Window & {
        __gladofficeDebug?: {
          univerAPI?: {
            getActiveWorkbook(): {
              getActiveSheet(): { getRange(a1: string): { setValue(v: string): void } }
            }
          }
        }
      }
    ).__gladofficeDebug?.univerAPI
      ?.getActiveWorkbook()
      .getActiveSheet()
      .getRange('B2')
      .setValue('42'),
  )
  // the dock's AI Check chip puts the trusted prompt in the composer; Send sends it
  await openDock(page)
  await dock(page)
    .getByRole('group', { name: 'Suggested prompts' })
    .getByRole('button', { name: 'AI Check' })
    .click()
  await composer(page).press('Enter')
  await expect(transcript(page)).toContainText('No problems found.')
  expect(requests).toHaveLength(1)
  expect(requests[0]).toContain('Check this sheet for problems')
})

test('the dock merges attached spreadsheets into the open workbook', async ({ page }) => {
  const requests = await mockProvider(page, [
    {
      content: [
        { type: 'tool_use', id: 'toolu_merge', name: 'merge_attached_workbooks', input: {} },
      ],
      stop_reason: 'tool_use',
    },
    text('Merged both files.'),
  ])
  await configureProvider(page)
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await page.locator('#ai-button').click()
  await expect(dock(page)).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await dock(page).getByRole('button', { name: 'Attach files' }).click()
  await (
    await chooser
  ).setFiles([
    { name: 'Regions.csv', mimeType: 'text/csv', buffer: Buffer.from('Region,Total\nNorth,5\n') },
    { name: 'Costs.csv', mimeType: 'text/csv', buffer: Buffer.from('Item,Cost\nPaper,3\n') },
  ])
  await composer(page).fill('Merge the attached files into this workbook.')
  await composer(page).press('Enter')
  await expect(transcript(page)).toContainText('Merged both files.')
  expect(requests[0]).toContain('merge_attached_workbooks')
  expect(requests[1]).toContain('Merged 2 sheets from 2 files')
  const names = () =>
    frame.locator('body').evaluate(() =>
      (
        window as Window & {
          __gladofficeDebug?: {
            univerAPI?: { getActiveWorkbook(): { getSheets(): { getSheetName(): string }[] } }
          }
        }
      ).__gladofficeDebug?.univerAPI
        ?.getActiveWorkbook()
        .getSheets()
        .map((sheet) => sheet.getSheetName()),
    )
  await expect.poll(names).toEqual(expect.arrayContaining(['Regions', 'Costs']))
  // The merge is one undoable run in the dock.
  await dock(page).getByRole('button', { name: 'Undo run' }).click()
  await expect.poll(names).not.toEqual(expect.arrayContaining(['Regions']))
})
