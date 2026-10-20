// SPDX-License-Identifier: Apache-2.0
// Visual styles and the AI (docs/spec/agent-editors.md): with stylepick's real picker data,
// engine and briefs, the AI finds a style with search_styles from a Chinese query, applies it
// with restyle_design (one undo step), and the next request's system prompt carries the
// style's brief. The provider is mocked; nothing leaves the machine.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import {
  configureProvider,
  mockMessages,
  textReply,
  toolReply,
  type MessageReply,
} from './agent-helpers'
import { fallbackFileApis, useTemplate } from './helpers'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseGladOfficeFile } from '../../packages/artboard/src/export/gladoffice-file'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })

const DESIGN = 'Aikawa Indigo Wrap'
/** a style's English brief, from the build's static files (`<hash>/brief/en/<NN>.json`) */
function briefOf(id: string): string {
  const data = resolve(__dirname, '../../dist/templates/stylepick')
  for (const hash of readdirSync(data)) {
    const dir = join(data, hash, 'brief', 'en')
    if (!existsSync(dir)) continue
    for (const name of readdirSync(dir)) {
      const bucket = JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<string, string>
      if (bucket[id]) return bucket[id]
    }
  }
  throw new Error(`no brief for ${id} in the build`)
}
const canvas = '.artboard-viewport [data-artboard-page]'
const dock = (page: Page) => page.locator('#agent-dock')

async function openTemplate(page: Page, name: string): Promise<FrameLocator> {
  await page
    .getByRole('button', { name: /^See all / })
    .first()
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

/** the last tool result in a request, parsed */
function lastToolResult(body: string): Record<string, any> {
  const { messages } = JSON.parse(body) as Request
  for (const message of [...messages].reverse()) {
    if (typeof message.content === 'string') continue
    const block = [...message.content].reverse().find((b) => b.type === 'tool_result')
    if (!block) continue
    const content = block.content as string | { type: string; text?: string }[]
    const text = typeof content === 'string' ? content : content.map((c) => c.text ?? '').join('')
    return JSON.parse(text) as Record<string, any>
  }
  throw new Error('no tool result')
}

/** the document's style id as the editor shows it in the Style panel's file: read via save */
async function styleOf(page: Page, frame: FrameLocator): Promise<string | undefined> {
  const next = page.waitForEvent('download')
  await frame.locator('.artboard-root').press('Control+s')
  const download = await next
  const doc = parseGladOfficeFile(await readFile((await download.path())!, 'utf8'))
  return doc.style?.id
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('the AI searches a style in Chinese and restyles the design in one undo step', async ({
  page,
}) => {
  test.setTimeout(180_000)
  let chosen = ''
  const replies: (MessageReply | ((body: string) => MessageReply))[] = []
  const requests = await mockMessages(page, replies)
  await configureProvider(page)
  const frame = await openTemplate(page, DESIGN)
  expect(await styleOf(page, frame)).toBeUndefined()

  await page.locator('#agent-dock-button').click()
  await expect(dock(page)).toBeVisible()
  replies.push(
    toolReply('search_styles', { query: '木刻' }),
    (body) => {
      const found = lastToolResult(body)
      expect(found.styles.length).toBeGreaterThan(0)
      chosen = found.styles[0].id as string
      return toolReply('restyle_design', { style: chosen })
    },
    textReply('Styled the design.'),
  )
  const composer = dock(page).getByRole('textbox', { name: 'Your message' })
  await composer.fill('Give it a woodcut look.')
  await composer.press('Enter')
  const log = dock(page).getByRole('log', { name: 'Conversation' })
  await expect(log).toContainText('Styled the design.', { timeout: 60_000 })

  // the search found a woodcut style from Chinese words; the unstyled design had no brief
  expect(chosen).toMatch(/woodcut/)
  expect(systemOf(requests[0]!)).toContain('search_styles')
  expect(systemOf(requests[0]!)).not.toContain('visual style is')
  expect(await styleOf(page, frame)).toBe(chosen)

  // the next request carries the style's brief
  replies.push(textReply('Here is a tagline.'))
  await composer.fill('Suggest a tagline.')
  await composer.press('Enter')
  await expect(log).toContainText('Here is a tagline.', { timeout: 60_000 })
  const system = systemOf(requests.at(-1)!)
  expect(system).toContain(`The document's visual style is "${chosen}"`)
  expect(system).toContain(briefOf(chosen))

  // the run (search, restyle) is one undo step
  await frame.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click()
  expect(await styleOf(page, frame)).toBeUndefined()
})
