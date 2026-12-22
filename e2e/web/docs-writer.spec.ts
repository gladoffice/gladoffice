// SPDX-License-Identifier: Apache-2.0
// The Docs long-form writer driven from the shell agent dock
// (docs/spec/docs-writer-controller.md), against an in-page streaming provider
// mock that holds each response open: no request leaves the machine.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import {
  configureProvider,
  sseReply,
  sseText,
  sseTextStart,
  sseTextEnd,
  sseToolCall,
  streamingProvider,
} from './agent-helpers'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })

const dock = (page: Page) => page.locator('#agent-dock')
const composer = (page: Page) => dock(page).getByRole('textbox', { name: 'Your message' })
const body = (frame: FrameLocator) => frame.locator('.tiptap').first()
const card = (frame: FrameLocator) => frame.locator('.ai-writer-card')

/** Ask for a document; the model hands the writing to write_document. */
async function startWrite(page: Page, provider: Awaited<ReturnType<typeof streamingProvider>>) {
  await configureProvider(page)
  await page.locator('.create-card.docs').click()
  const frame = await editor(page, 'docs')
  await page.locator('#ai-button').click()
  await composer(page).fill('Write a short report about tide pools.')
  await composer(page).press('Enter')
  await expect.poll(() => provider.requests().then((all) => all.length)).toBe(1)
  expect(await provider.requests().then((all) => all[0])).toContain('write_document')
  await provider.reply(
    0,
    sseToolCall('toolu_writer_1', 'write_document', {
      plan: 'Title: Tide pools. Two short paragraphs about life in tide pools.',
      title: 'Tide pools',
    }),
  )
  // The writer's own request is tool-less and streams the fragment.
  await expect.poll(() => provider.requests().then((all) => all.length)).toBe(2)
  const writer = JSON.parse((await provider.requests())[1]!) as {
    tools?: unknown
    stream?: boolean
  }
  expect(writer.tools).toBeUndefined()
  expect(writer.stream).toBe(true)
  await provider.push(1, sseTextStart() + sseText('<p>Anemones wave in the shallow water.</p>'))
  await expect(body(frame)).toContainText('Anemones wave in the shallow water.')
  await expect(card(frame)).toContainText('Writing the document')
  return frame
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('a dock request streams a visible draft and one Undo removes the written text', async ({
  page,
}) => {
  const provider = await streamingProvider(page)
  await page.goto('/')
  const frame = await startWrite(page, provider)
  await provider.push(1, sseText('<p>Crabs hide under the rocks.</p>'))
  await expect(body(frame)).toContainText('Crabs hide under the rocks.')
  await provider.push(1, sseTextEnd())
  await provider.close(1)
  // The loop reports the result to the model, which answers.
  await expect.poll(() => provider.requests().then((all) => all.length)).toBe(3)
  await provider.reply(2, sseReply('The report is written.'))
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText(
    'The report is written.',
  )
  await expect(card(frame)).toHaveCount(0)
  await expect(body(frame)).toContainText('Anemones wave in the shallow water.')
  await expect(body(frame)).toContainText('Crabs hide under the rocks.')
  // The whole write is one undoable edit in the editor.
  await body(frame).click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(body(frame)).not.toContainText('Anemones')
  await expect(body(frame)).not.toContainText('Crabs')
})

test('Stop with partial output then Keep keeps the written text', async ({ page }) => {
  const provider = await streamingProvider(page)
  await page.goto('/')
  const frame = await startWrite(page, provider)
  await card(frame).getByRole('button', { name: 'Stop', exact: true }).click()
  await expect.poll(() => provider.aborted(1)).toBe(true)
  await expect(card(frame)).toContainText('Only part of the content was written')
  await card(frame).getByRole('button', { name: 'Keep', exact: true }).click()
  await expect.poll(() => provider.requests().then((all) => all.length)).toBe(3)
  await provider.reply(2, sseReply('I kept the part that was written.'))
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText(
    'I kept the part that was written.',
  )
  await expect(card(frame)).toHaveCount(0)
  await expect(body(frame)).toContainText('Anemones wave in the shallow water.')
})

test('Stop with partial output then Discard leaves the document unchanged', async ({ page }) => {
  const provider = await streamingProvider(page)
  await page.goto('/')
  const frame = await startWrite(page, provider)
  await card(frame).getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(card(frame)).toContainText('Only part of the content was written')
  await card(frame).getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(body(frame)).not.toContainText('Anemones')
  await expect.poll(() => provider.requests().then((all) => all.length)).toBe(3)
  await provider.reply(2, sseReply('Nothing was added.'))
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText(
    'Nothing was added.',
  )
  await expect(card(frame)).toHaveCount(0)
  await expect(body(frame)).not.toContainText('Anemones')
})

test('closing the tab mid-stream applies nothing later', async ({ page }) => {
  const provider = await streamingProvider(page)
  await page.goto('/')
  const frame = await startWrite(page, provider)
  await expect(body(frame)).toContainText('Anemones')
  const tab = page.locator('.tab[aria-selected="true"]')
  const id = await tab.getAttribute('id')
  await page.locator(`#${id} .tab-close`).click()
  // An unsaved draft may ask before closing; discard it.
  const discard = page.locator('#close-dialog').getByRole('button', { name: 'Discard' })
  await expect(async () => {
    if (await discard.isVisible()) await discard.click()
    await expect(page.locator(`#${id}`)).toHaveCount(0, { timeout: 500 })
  }).toPass()
  // The writer stream is aborted; late output starts nothing.
  await expect.poll(() => provider.aborted(1)).toBe(true)
  await provider.push(1, sseText('<p>Too late.</p>')).catch(() => {})
  await page.waitForTimeout(1000)
  expect(await provider.requests()).toHaveLength(2)
  await expect(page.locator('iframe[data-editor-kind="docs"]')).toHaveCount(0)
})
