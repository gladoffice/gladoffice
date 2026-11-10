// SPDX-License-Identifier: Apache-2.0
// Design items and the AI (docs/spec/agent-editors.md): with stylepick's real engine and
// picker data, a wrong option is answered with the item's options, the AI picks one and
// restyle_design changes the colour item (one undo step); no style brief reaches the system
// prompt. The provider is mocked; nothing leaves the machine.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import {
  configureProvider,
  mockMessages,
  textReply,
  toolReply,
  type MessageReply,
} from './agent-helpers'
import { fallbackFileApis, useTemplate } from './helpers'
import { readFile } from 'node:fs/promises'
import { parseGladOfficeFile } from '../../packages/artboard/src/export/gladoffice-file'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })

const DESIGN = 'Aikawa Indigo Wrap'
const canvas = '.artboard-viewport [data-artboard-page]'
const dock = (page: Page) => page.locator('#agent-dock')

async function openTemplate(page: Page, name: string): Promise<FrameLocator> {
  await page
    .locator('.templates-section')
    .getByRole('link', { name: /^See all / })
    .click()
  const gallery = page.locator('#template-gallery')
  await expect(gallery.getByTestId('template-card').first()).toBeVisible({ timeout: 30_000 })
  await gallery.getByPlaceholder('Search by name, tag or style').fill(name)
  await expect(gallery.getByTestId('template-card')).toHaveCount(1, { timeout: 60_000 })
  await useTemplate(gallery.getByTestId('template-card'))
  const frame = page.frameLocator('.editor-panel:not([hidden]) iframe[data-editor-kind]')
  await expect(frame.locator(canvas).first()).toBeVisible({ timeout: 30_000 })
  return frame
}

interface Request {
  system?: string | { text: string }[]
  messages: { role: string; content: string | Record<string, unknown>[] }[]
}

const systemOf = (body: string) => {
  const { system } = JSON.parse(body) as Request
  return typeof system === 'string' ? system : (system ?? []).map((s) => s.text).join('\n')
}

/** The last tool result, including plain Markdown references. */
function lastToolText(body: string): string {
  const { messages } = JSON.parse(body) as Request
  for (const message of [...messages].reverse()) {
    if (typeof message.content === 'string') continue
    const block = [...message.content].reverse().find((b) => b.type === 'tool_result')
    if (!block) continue
    const content = block.content as string | { type: string; text?: string }[]
    const text = typeof content === 'string' ? content : content.map((c) => c.text ?? '').join('')
    return text
  }
  throw new Error('no tool result')
}

function lastToolResult(body: string): Record<string, any> {
  return JSON.parse(lastToolText(body)) as Record<string, any>
}

/** the document's recorded design items, read via save */
async function designOf(page: Page, frame: FrameLocator) {
  const next = page.waitForEvent('download')
  await frame.locator('.artboard-root').press('Control+s')
  const download = await next
  const doc = parseGladOfficeFile(await readFile((await download.path())!, 'utf8'))
  return doc.design?.items
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('the AI changes the colour item in one undo step', async ({ page }) => {
  test.setTimeout(180_000)
  let chosen = ''
  const replies: (MessageReply | ((body: string) => MessageReply))[] = []
  const requests = await mockMessages(page, replies)
  await configureProvider(page)
  const frame = await openTemplate(page, DESIGN)
  expect(await designOf(page, frame)).toBeUndefined()

  await page.locator('#agent-dock-button').click()
  await expect(dock(page)).toBeVisible()
  replies.push(
    toolReply('restyle_design', { items: { colour: 'no-such-palette' } }),
    (body) => {
      const answer = lastToolResult(body)
      expect(answer.error).toMatch(/unknown colour option no-such-palette/)
      expect(answer.options.colour.length).toBeGreaterThan(0)
      chosen = answer.options.colour[0].id as string
      return toolReply('restyle_design', { items: { colour: chosen } })
    },
    textReply('Recoloured the design.'),
  )
  const composer = dock(page).getByRole('textbox', { name: 'Your message' })
  await composer.fill('Give it calmer colours.')
  await composer.press('Enter')
  const log = dock(page).getByRole('log', { name: 'Conversation' })
  await expect(log).toContainText('Recoloured the design.', { timeout: 60_000 })

  expect(chosen).toBeTruthy()
  expect(await designOf(page, frame)).toEqual({ colour: chosen })
  // no style search or brief any more
  expect(systemOf(requests[0]!)).not.toMatch(/search_styles|visual style is/)

  // the run is one undo step
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await designOf(page, frame)).toBeUndefined()
})

test('the AI reads a style prompt only when asked', async ({ page }) => {
  test.setTimeout(180_000)
  const replies: (MessageReply | ((body: string) => MessageReply))[] = []
  await mockMessages(page, replies)
  const buckets: string[] = []
  page.on('request', (request) => {
    if (/\/prompt\/[^/]+\/\d+\.json/.test(request.url())) buckets.push(request.url())
  })
  await configureProvider(page)
  await openTemplate(page, DESIGN)
  expect(buckets).toEqual([])
  await page.locator('#agent-dock-button').click()
  replies.push(toolReply('style_prompt', { style: 'woodcut', kind: 'poster' }), (body) => {
    const prompt = lastToolText(body)
    expect(prompt).toContain('# Linocut and woodcut')
    expect(prompt).toContain('## Palette')
    expect(prompt).not.toContain('{subject}')
    expect(prompt).not.toContain('## Pictures')
    return textReply('The style reference is ready.')
  })
  const composer = dock(page).getByRole('textbox', { name: 'Your message' })
  await composer.fill('Read the woodcut style reference for a poster.')
  await composer.press('Enter')
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText(
    'The style reference is ready.',
    { timeout: 60_000 },
  )
  expect(buckets.some((url) => /\/prompt\/en\//.test(url))).toBe(true)
})
