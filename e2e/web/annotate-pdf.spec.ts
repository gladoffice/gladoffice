// SPDX-License-Identifier: Apache-2.0
// Annotate for AI over a PDF page (docs/spec/ai.md, PDF editor): the marks reach the in-app
// dock as the user's message, with the annotated and the clean page as pictures.
import { expect, test } from '@playwright/test'
import { configureProvider, mockMessages, textReply } from './agent-helpers'
import { fallbackFileApis } from './helpers'
import { openPdf } from './pdf-helpers'

test.use({ serviceWorkers: 'block' })

test('annotating a PDF page sends the marks and pictures to the dock', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const pdf = await openPdf(page)
  const paper = pdf.getByTestId('page-0')
  await expect(paper).toBeVisible()
  const requests = await mockMessages(page, [textReply('I looked at the marks.')])
  await configureProvider(page)
  await page.locator('#ai-button').click()
  const open = page.locator('#agent-dock [data-agent-action="annotate"]')
  await expect(open).toHaveAttribute('aria-pressed', 'false')
  await open.click()
  await expect(open).toHaveAttribute('aria-pressed', 'true')
  const bar = pdf.locator('[data-annotate-bar]')
  await expect(bar).toContainText('Annotating · Esc to finish')

  await bar.locator('[data-annotate-tool="rect"]').click()
  const layer = paper.locator('[data-annotate-layer]')
  // the page is fitted again beside the bar: its box is read once the layer takes the pointer
  await expect(layer).toHaveAttribute('data-active', 'true')
  await layer.hover({ position: { x: 40, y: 40 } })
  await page.mouse.down()
  await layer.hover({ position: { x: 160, y: 110 } })
  await page.mouse.up()
  await expect(layer.locator('[data-mark="rect"]')).toHaveCount(1)
  await bar.locator('[data-annotate-tool="pin"]').click()
  await layer.click({ position: { x: 80, y: 80 } })
  const note = bar.locator('[data-pin-note="1"]')
  await expect(note).toBeFocused()
  await note.fill('Check this line')
  await bar.locator('[data-annotate-send]').click()

  const dock = page.locator('#agent-dock')
  await expect(dock.getByRole('log', { name: 'Conversation' })).toContainText(
    'I looked at the marks.',
    { timeout: 60_000 },
  )
  const body = JSON.parse(requests[0]!) as {
    messages: { content: { type: string; text?: string }[] }[]
  }
  const { content } = body.messages.at(-1)!
  const text = content.map((block) => block.text ?? '').join('\n')
  expect(text).toContain('"pageNumber":1')
  expect(text).toContain('"note":"Check this line"')
  expect(content.filter((block) => block.type === 'image')).toHaveLength(2)
  await expect(bar).toHaveCount(0)
  await expect(layer).toHaveAttribute('data-faded', 'true')
})
