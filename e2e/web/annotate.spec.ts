// SPDX-License-Identifier: Apache-2.0
// Annotate for AI (docs/spec/ai.md, editors.md): marks drawn over a slide reach the
// in-app dock as the user's message, with the annotated and the clean page as pictures.
import { expect, test } from '@playwright/test'
import { configureProvider, mockMessages, textReply } from './agent-helpers'
import { editor, fallbackFileApis } from './helpers'

test.use({ serviceWorkers: 'block' })

const SHOTS = process.env.GLADOFFICE_ANNOTATE_SHOTS

test('annotating a slide sends the marks and pictures to the dock', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.slides').click()
  const slides = await editor(page, 'slides')
  const viewport = slides.locator('.artboard-viewport')
  await expect(viewport.locator('[data-artboard-page]').first()).toBeVisible()
  const requests = await mockMessages(page, [textReply('I made the title bigger.')])
  await configureProvider(page)
  // Annotate starts from the assistant's composer; the top bar has none with a provider
  // (shell.md, Agent dock, Composer tool buttons)
  await expect(slides.locator('[data-annotate-open]')).toHaveCount(0)
  await page.locator('#ai-button').click()
  const open = page.locator('#agent-dock [data-agent-action="annotate"]')
  await expect(open).toHaveText('Annotate')
  await expect(open).toHaveAttribute('aria-pressed', 'false')
  await open.click()
  await expect(open).toHaveAttribute('aria-pressed', 'true')
  const bar = slides.locator('[data-annotate-bar]')
  await expect(bar).toContainText('Annotating · Esc to finish')

  // a highlight around the title placeholder, a stroke, and a pin with a note
  const page0 = viewport.locator('[data-artboard-page]').first()
  const box = (await page0.boundingBox())!
  const at = (x: number, y: number) => ({ x: box.x + box.width * x, y: box.y + box.height * y })
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    // the frame's own offset is already in the bounding box
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 })
    await page.mouse.move(to.x, to.y, { steps: 4 })
    await page.mouse.up()
  }
  await bar.locator('[data-annotate-tool="ellipse"]').click()
  await drag(at(0.08, 0.25), at(0.92, 0.55))
  await bar.locator('[data-annotate-tool="pen"]').click()
  await bar.locator('[data-annotate-color="blue"]').click()
  await drag(at(0.2, 0.62), at(0.8, 0.64))
  await bar.locator('[data-annotate-tool="pin"]').click()
  await page.mouse.click(at(0.5, 0.4).x, at(0.5, 0.4).y)
  const note = bar.locator('[data-pin-note="1"]')
  await expect(note).toBeFocused()
  await note.fill('Make this title bigger')
  await bar.locator('[data-annotate-comment]').fill('Tidy up this slide')
  const layer = slides.locator('[data-annotate-layer]')
  await expect(layer.locator('[data-mark]')).toHaveCount(2)
  await expect(layer.locator('[data-pin]')).toHaveCount(1)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/annotate-marks.png` })

  const send = bar.locator('[data-annotate-send]')
  await expect(send).toHaveText(/Send to AI/)
  await send.click()

  // the dock opens with the user's message and the run answers
  const dock = page.locator('#agent-dock')
  await expect(dock.getByRole('log', { name: 'Conversation' })).toContainText(
    'I made the title bigger.',
    { timeout: 60_000 },
  )
  await expect(dock).toContainText('Tidy up this slide')
  const body = JSON.parse(requests[0]!) as {
    messages: { role: string; content: { type: string; text?: string; source?: unknown }[] }[]
  }
  const user = body.messages.at(-1)!
  const text = user.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
  expect(text).toContain('Tidy up this slide')
  expect(text).toContain('"note":"Make this title bigger"')
  expect(text).toMatch(/"kind":"ellipse"/)
  expect(text).toMatch(/"kind":"pen","color":"blue"/)
  // the pin and the highlight name the title placeholder under them
  expect(text).toMatch(/"pins":\[\{"n":1,[^\]]*"elements":\[\{"id":"[^"]+","type":"text"/)
  const images = user.content.filter((block) => block.type === 'image')
  expect(images).toHaveLength(2)
  // the marks stay, faded, until the AI's change lands; nothing entered the document
  await expect(bar).toHaveCount(0)
  await expect(open).toHaveAttribute('aria-pressed', 'false')
  await expect(layer).toHaveAttribute('data-faded', 'true')
  await expect(page.locator('#agent-dock')).toBeVisible()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/annotate-sent.png` })
  if (SHOTS) {
    // the annotated picture the model received
    const first = images[0] as { source: { data: string; media_type: string } }
    const { writeFileSync } = await import('node:fs')
    writeFileSync(`${SHOTS}/annotate-payload.png`, Buffer.from(first.source.data, 'base64'))
  }
})
