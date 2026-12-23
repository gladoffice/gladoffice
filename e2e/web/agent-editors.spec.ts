// SPDX-License-Identifier: Apache-2.0
// The agent dock in Code & Text, Design and Slides (docs/spec/agent-editors.md),
// against a mocked Anthropic endpoint: no request leaves the machine.
import { expect, test, type Page, type Route } from '@playwright/test'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { chooseProvider, closeAiDock, openAiSettings } from './bar-menu-helpers'
import { dismissReadyOffer, passConnectionTest } from './agent-helpers'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST',
}
type Reply = { content: unknown[]; stop_reason: string }
/** A scripted reply, or one made from the request body (its document context). */
type Script = Reply | ((body: string) => Reply)
const text = (value: string): Reply => ({
  content: [{ type: 'text', text: value }],
  stop_reason: 'end_turn',
})
let calls = 0
const use = (name: string, input: unknown): Reply => ({
  content: [{ type: 'tool_use', id: `toolu_editors_${++calls}`, name, input }],
  stop_reason: 'tool_use',
})

async function mockProvider(page: Page, replies: Script[]) {
  const requests: string[] = []
  await page.route('https://api.anthropic.com/v1/messages', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const body = route.request().postData() ?? ''
    requests.push(body)
    const next = replies.shift() ?? text('Done.')
    const reply = typeof next === 'function' ? next(body) : next
    await route
      .fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'msg', type: 'message', role: 'assistant', ...reply }),
      })
      .catch(() => {})
  })
  return requests
}

async function configureProvider(page: Page): Promise<void> {
  await passConnectionTest(page)
  await openAiSettings(page)
  const panel = page.locator('#ai-panel')
  await chooseProvider(panel, 'anthropic')
  await panel.locator('#model').fill('test-model')
  // Memory only; every provider request below is answered by the mock.
  await panel.locator('#key').fill('fake-gladoffice-test-key')
  await panel.getByRole('button', { name: 'Use these settings' }).click()
  await dismissReadyOffer(page)
  await closeAiDock(page)
}

const dock = (page: Page) => page.locator('#agent-dock')
const composer = (page: Page) => dock(page).getByRole('textbox', { name: 'Your message' })
const transcript = (page: Page) => dock(page).getByRole('log', { name: 'Conversation' })
const changes = (page: Page) => dock(page).getByLabel('Changes', { exact: true })
/** The page on the editing canvas (not a thumbnail or a template preview). */
const canvas = '.artboard-viewport [data-artboard-page]'

async function openDock(page: Page) {
  await page.locator('#ai-button').click()
  await expect(dock(page)).toBeVisible()
  await expect(composer(page)).toBeFocused()
}
async function send(page: Page, message: string) {
  await composer(page).fill(message)
  await composer(page).press('Enter')
}
async function undoRun(page: Page) {
  await dock(page).getByRole('button', { name: 'Undo run' }).click()
  await expect(changes(page).getByText('Undone', { exact: true }).first()).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  calls = 0
  await fallbackFileApis(page)
  await page.goto('/')
})

test('the dock edits a Code & Text file and undoes the run', async ({ page }) => {
  const requests = await mockProvider(page, [
    use('text_apply', {
      ops: [{ op: 'replaceText', find: 'hello world', replace: 'Hello, agent' }],
    }),
    text('Edited the greeting.'),
  ])
  await configureProvider(page)
  await dropFile(page, 'notes.txt', Buffer.from('hello world\nsecond line\n'), 'text/plain')
  const code = await editor(page, 'code')
  await openDock(page)
  await expect(dock(page)).not.toContainText('not available in this editor')
  await send(page, 'Capitalize the greeting.')
  await expect(code.locator('.cm-content')).toContainText('Hello, agent')
  await expect(transcript(page)).toContainText('Edited the greeting.')
  expect(requests[0]).toContain('text_apply')
  expect(requests[0]).toContain('1: hello world')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await undoRun(page)
  await expect(code.locator('.cm-content')).toContainText('hello world')
  await expect(code.locator('.cm-content')).not.toContainText('Hello, agent')
})

test('the dock describes, restyles and fills a design, then undoes it', async ({ page }) => {
  await mockProvider(page, [
    use('write_design', {
      document: {
        name: 'Launch poster',
        pages: [
          {
            background: '#ffffff',
            elements: [
              { type: 'shape', x: 0, y: 0, width: 1080, height: 240, fill: '#d00000' },
              {
                type: 'text',
                x: 80,
                y: 400,
                width: 920,
                height: 120,
                text: 'Hello {{Name}}',
                fontSize: 64,
                color: '#111111',
              },
            ],
          },
        ],
      },
    }),
    use('restyle_design', { palette: ['#03045e', '#0077b6', '#90e0ef'], mode: 'accents' }),
    use('design_apply', { ops: [{ op: 'fillFields', values: { Name: 'Ada' } }] }),
    text('Your poster is ready.'),
  ])
  await configureProvider(page)
  await page.locator('.create-card.design').click()
  const frame = await editor(page, 'design')
  await openDock(page)
  await send(page, 'Describe a launch poster in blue, for Ada.')
  await expect(transcript(page)).toContainText('Your poster is ready.')
  await expect(frame.locator(canvas).first()).toContainText('Hello Ada')
  await expect(changes(page).locator('.receipt')).toHaveCount(3)
  await undoRun(page)
  await expect(frame.locator(canvas).first()).not.toContainText('Hello')
})

test('the dock edits a Slides placeholder and undoes it', async ({ page }) => {
  await mockProvider(page, [
    // the title placeholder's id comes from the document context the dock sent
    (body) => {
      // the context is JSON inside the request JSON: its quotes arrive escaped
      const id = /id\\*":\\*"([\w-]+)\\*",\\*"type\\*":\\*"text/.exec(body)?.[1] ?? 'missing'
      return use('design_apply', { ops: [{ op: 'setText', id, text: 'Quarterly review' }] })
    },
    text('Title set.'),
  ])
  await configureProvider(page)
  await page.locator('.create-card.slides').click()
  const frame = await editor(page, 'slides')
  await openDock(page)
  await send(page, 'Title this deck "Quarterly review".')
  await expect(transcript(page)).toContainText('Title set.')
  await expect(frame.locator(canvas).first()).toContainText('Quarterly review')
  await undoRun(page)
  await expect(frame.locator(canvas).first()).not.toContainText('Quarterly review')
})

test('two editor tabs keep separate agent sessions', async ({ page }) => {
  test.slow()
  await mockProvider(page, [text('Answer about the text file.')])
  await configureProvider(page)
  await dropFile(page, 'first.txt', Buffer.from('first file\n'), 'text/plain')
  await editor(page, 'code')
  const first = await page.locator('.tab[aria-selected="true"]').getAttribute('id')
  await openDock(page)
  await send(page, 'What is in this file?')
  await expect(transcript(page)).toContainText('Answer about the text file.')

  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await page.locator('.create-card.design').click()
  await editor(page, 'design')
  await expect(dock(page)).toBeVisible()
  await expect(dock(page)).not.toContainText('not available in this editor')
  await expect(transcript(page)).not.toContainText('Answer about the text file.')

  await page.locator(`#${first}`).click()
  await expect(transcript(page)).toContainText('Answer about the text file.')
})
