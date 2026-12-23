// SPDX-License-Identifier: Apache-2.0
// Document attachments in the shell's agent dock (docs/spec/ai-local-attachments.md):
// the dock reads a docx and a PDF locally and only the mocked provider sees the text.
import { resolve } from 'node:path'
import { expect, test, type Page, type Route } from '@playwright/test'
import { editor, fallbackFileApis, repoRoot } from './helpers'
import { chooseProvider, closeAiDock, openAiSettings } from './bar-menu-helpers'
import { dismissReadyOffer, passConnectionTest } from './agent-helpers'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST',
}
const provider = 'https://api.anthropic.com/v1/messages'
type Reply = { content: unknown[]; stop_reason: string }
const read = (index: number): Reply => ({
  content: [
    { type: 'tool_use', id: `toolu_read_${index}`, name: 'read_attachment', input: { index } },
  ],
  stop_reason: 'tool_use',
})
const fixture = (path: string) => resolve(repoRoot, path)

async function mockProvider(page: Page, replies: Reply[]) {
  const requests: string[] = []
  await page.route(provider, async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    requests.push(route.request().postData() ?? '')
    const reply = replies.shift() ?? {
      content: [{ type: 'text', text: 'The attachments are read.' }],
      stop_reason: 'end_turn',
    }
    await route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'msg', type: 'message', role: 'assistant', ...reply }),
    })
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

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

/** Collects requests outside the page origin (other than the mocked provider) and,
 *  as a check that the listener sees extraction traffic, same-origin ones. */
function watchRequests(page: Page): { outside: string[]; local: string[] } {
  const origin = new URL(page.url()).origin
  const seen = { outside: [] as string[], local: [] as string[] }
  page.context().on('request', (request) => {
    const url = request.url()
    // the mocked provider, its mocked connection test (Use these settings), page-local data
    if (
      /^(data|blob):/.test(url) ||
      url.startsWith(provider) ||
      url.startsWith('https://api.anthropic.com/v1/models/')
    )
      return
    ;(new URL(url).origin === origin ? seen.local : seen.outside).push(url)
  })
  return seen
}

/** Attaches the files in a new Doc's dock, sends, and waits for the final answer. */
async function attachAndSend(page: Page, paths: string[]): Promise<void> {
  await configureProvider(page)
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  await page.locator('#ai-button').click()
  await expect(dock(page)).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await dock(page).getByRole('button', { name: 'Attach files' }).click()
  await (await chooser).setFiles(paths.map(fixture))
  const chips = dock(page).getByRole('list', { name: 'Attachments' })
  for (const path of paths) await expect(chips).toContainText(path.split('/').at(-1)!)
  const composer = dock(page).getByRole('textbox', { name: 'Your message' })
  await composer.fill('Summarize the attachments.')
  await composer.press('Enter')
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText(
    'The attachments are read.',
  )
}

test('docx and pdf attachments reach the mocked provider as extracted text only', async ({
  page,
}) => {
  const seen = watchRequests(page)
  const requests = await mockProvider(page, [read(0), read(1)])
  await attachAndSend(page, ['fixtures/generated/simple.docx', 'e2e/web/fixtures/pdf/sample.pdf'])

  expect(requests).toHaveLength(3)
  // Send carries the attachment list only; text enters with each requested read.
  expect(requests[0]).toContain('simple.docx')
  expect(requests[0]).not.toContain('第一段')
  expect(requests[0]).not.toContain('Sample page 1')
  expect(requests[1]).toContain('标题')
  expect(requests[1]).toContain('第一段。')
  expect(requests[1]).toContain('第二段。')
  expect(requests[2]).toContain('--- Page 1 ---\\nSample page 1')
  expect(requests[2]).toContain('--- Page 2 ---\\nSample page 2')
  // No raw document bytes are sent.
  for (const body of requests) expect(body).not.toMatch(/%PDF-|word\/document\.xml/)
  // The pdf.js worker loaded during extraction, from the page origin only.
  expect(seen.local.some((url) => url.includes('pdf.worker'))).toBe(true)
  expect(seen.outside).toEqual([])
})

test('pptx and ods attachments are read in workers without leaving the page', async ({ page }) => {
  const seen = watchRequests(page)
  const requests = await mockProvider(page, [read(0), read(1)])
  await attachAndSend(page, [
    'fixtures/generated/chart-deck.pptx',
    'fixtures/generated/legacy-workbook.ods',
  ])
  expect(requests).toHaveLength(3)
  expect(requests[1]).toContain('## Slide 1\\nQuarterly numbers')
  expect(requests[2]).toContain('# Sheet1\\nOld | 10')
  // The Sheets converter's WASM is fetched from inside its worker; the listener sees it.
  expect(seen.local.some((url) => url.includes('gladoffice_xlsx_wasm_bg'))).toBe(true)
  expect(seen.outside).toEqual([])
})

const OCR_IMAGE = 'packages/pdf2docx/ocr-helper/fixtures/smoke-en.png'
const ocrToggle = (page: Page) =>
  dock(page).getByRole('checkbox', {
    name: 'Recognize text in images and scanned pages (OCR, on this device)',
  })

test('a picture reaches the provider as an image, with its recognized text only when OCR is on', async ({
  page,
}) => {
  const seen = watchRequests(page)
  const answer: Reply = {
    content: [{ type: 'text', text: 'The attachments are read.' }],
    stop_reason: 'end_turn',
  }
  const requests = await mockProvider(page, [read(0), answer, read(0)])
  await configureProvider(page)
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  await page.locator('#ai-button').click()
  await expect(dock(page)).toBeVisible()
  const attach = async () => {
    const chooser = page.waitForEvent('filechooser')
    await dock(page).getByRole('button', { name: 'Attach files' }).click()
    await (await chooser).setFiles([fixture(OCR_IMAGE)])
    await expect(dock(page).getByRole('list', { name: 'Attachments' })).toContainText(
      'smoke-en.png',
    )
  }
  const send = async (text: string, answers: number) => {
    const composer = dock(page).getByRole('textbox', { name: 'Your message' })
    await composer.fill(text)
    await composer.press('Enter')
    await expect(
      dock(page).getByRole('log', { name: 'Conversation' }).getByText('The attachments are read.'),
    ).toHaveCount(answers, { timeout: 120_000 })
    // the answer shows before the run has ended, and Enter sends nothing until then
    await expect(dock(page).getByRole('button', { name: 'Send', exact: true })).toBeVisible()
  }
  /** The image blocks of the request's last tool result. */
  const toolImages = (body: string) => {
    const messages = (JSON.parse(body) as { messages: { content: unknown }[] }).messages
    const results = messages.at(-1)!.content as { type: string; content?: unknown }[]
    const content = results.find((block) => block.type === 'tool_result')?.content
    return Array.isArray(content)
      ? (content as { type: string; source?: { media_type: string } }[]).filter(
          (block) => block.type === 'image',
        )
      : []
  }
  // OCR is off by default: the picture attaches all the same and is seen as an image.
  await expect(ocrToggle(page)).not.toBeChecked()
  await attach()
  await send('What does the image show?', 1)
  expect(requests).toHaveLength(2)
  expect(requests[0]).not.toContain('quick brown fox')
  expect(toolImages(requests[1]!)).toHaveLength(1)
  expect(toolImages(requests[1]!)[0]!.source!.media_type).toMatch(/^image\/(png|jpeg)$/)
  expect(requests[1]).not.toMatch(/quick brown fox/i)
  // With OCR on for this tab, the next read also brings the recognized text.
  await ocrToggle(page).check()
  await attach()
  await send('And what does it say?', 2)
  expect(requests).toHaveLength(4)
  expect(toolImages(requests[3]!)).toHaveLength(1)
  expect(requests[3]).toMatch(/quick brown fox/i)
  expect(requests[3]).toContain('12345')
  // Recognition files came from the page origin only.
  expect(seen.local.some((url) => url.includes('tessdata'))).toBe(true)
  expect(seen.outside).toEqual([])
})
