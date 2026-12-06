// SPDX-License-Identifier: Apache-2.0
// Opt-in live check of the in-app AI against DeepSeek's OpenAI-compatible endpoint
// (docs/spec/ai.md, Network: real CORS per provider is a manual release check). It runs
// only when GLADOFFICE_TEST_DEEPSEEK_KEY_FILE names a file holding a real key, so CI
// never runs it. The key is read from that file at run time and typed into the masked
// field without being logged; traces, screenshots and videos are off.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, openFile } from './helpers'
import { openPdf } from './pdf-helpers'
import { cell } from './sheets-helpers'
import { closeAiDock } from './bar-menu-helpers'

const KEY_FILE = process.env.GLADOFFICE_TEST_DEEPSEEK_KEY_FILE
const MODEL = process.env.GLADOFFICE_TEST_DEEPSEEK_MODEL ?? 'deepseek-flash'
const OUT = process.env.GLADOFFICE_TEST_AI_OUT
const ENDPOINT = 'https://api.deepseek.com/v1'

test.skip(!KEY_FILE, 'needs GLADOFFICE_TEST_DEEPSEEK_KEY_FILE (a real DeepSeek key)')
test.use({ trace: 'off', screenshot: 'off', video: 'off', viewport: { width: 1600, height: 1000 } })
test.describe.configure({ timeout: 300_000 })

const dock = (page: Page) => page.locator('#agent-dock')
const composer = (page: Page) => dock(page).locator('textarea')
const transcript = (page: Page) => dock(page).locator('[role="log"]')
const canvas = '.artboard-viewport [data-artboard-page]'
const hosts = new Set<string>()

async function shot(page: Page, name: string) {
  if (OUT) await page.screenshot({ path: `${OUT}/${name}.png` })
}
function note(name: string, text: string) {
  if (!OUT) return
  mkdirSync(OUT, { recursive: true })
  writeFileSync(`${OUT}/${name}.txt`, text)
}

test.beforeEach(async ({ page }) => {
  page.context().on('request', (request) => hosts.add(new URL(request.url()).host))
  await fallbackFileApis(page)
  await page.goto('/')
})
test.afterAll(() => note('hosts', [...hosts].sort().join('\n')))

/** The custom provider pointed at DeepSeek, filled through the settings dialog. */
async function configure(page: Page, key = readFileSync(KEY_FILE!, 'utf8').trim()) {
  await page.locator('#ai-button').click()
  const panel = page.locator('#ai-panel')
  await panel.locator('#provider').selectOption('custom')
  await panel.locator('#endpoint').fill(ENDPOINT)
  await panel.locator('#model').fill(MODEL)
  // Set without a logged fill: the key never appears in a step title or error.
  await panel.locator('#key').evaluate((input: HTMLInputElement, value) => {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, key)
  await panel.locator('button[type="submit"]').click()
  // Use these settings tests the key first; a first pass offers the assistant in a modal
  const status = panel.locator('#settings-status')
  await expect(status).not.toBeEmpty()
  await expect(status).not.toHaveText('Testing the connection…', { timeout: 60_000 })
  const ready = page.getByRole('dialog', { name: 'The AI assistant is ready' })
  if (await ready.isVisible()) await ready.getByRole('button', { name: 'Cancel' }).click()
  return panel
}
async function closeSettings(page: Page) {
  await closeAiDock(page)
}

async function openDock(page: Page) {
  await page.locator('#ai-button').click()
  await expect(dock(page)).toBeVisible()
}
/** Send and wait until the run has ended (the Stop button is gone again). */
async function ask(page: Page, prompt: string, name: string) {
  await composer(page).fill(prompt)
  await composer(page).press('Enter')
  const stop = dock(page).getByRole('button', { name: /^(Stop|停止)$/ })
  await expect(stop).toBeVisible({ timeout: 20_000 })
  await expect(stop).toBeHidden({ timeout: 240_000 })
  await record(page, name)
}
/** The dock's text and every tool's output (folded in the transcript) for the report. */
async function record(page: Page, name: string) {
  const tools = await dock(page)
    .locator('details')
    .evaluateAll((all) =>
      all.map(
        (d) =>
          `${d.querySelector('summary')?.textContent?.trim()}\n${d.querySelector('pre')?.textContent ?? ''}`,
      ),
    )
  note(name, `${await dock(page).innerText()}\n\n--- tool outputs ---\n${tools.join('\n---\n')}`)
  await shot(page, name)
}
async function undoRun(page: Page) {
  await dock(page).getByRole('button', { name: 'Undo run' }).last().click()
  await expect(dock(page).getByText('Undone', { exact: true }).last()).toBeVisible()
}
async function visibleAi(frame: FrameLocator | Page) {
  return frame.locator('html').evaluate(() => {
    const ai = /(^|[^A-Za-z])AI([^A-Za-z]|$)|Copilot/
    const labels: string[] = []
    for (const element of document.querySelectorAll(
      'button, [role="button"], [role="menuitem"], [data-tip], [aria-label], summary',
    )) {
      const box = element.getBoundingClientRect()
      if (!box.width || !box.height) continue
      const label = [
        element.getAttribute('aria-label'),
        element.getAttribute('data-tip'),
        element.textContent,
      ]
        .filter(Boolean)
        .join(' ')
      if (ai.test(label)) labels.push(label.replace(/\s+/g, ' ').trim().slice(0, 70))
    }
    return [...new Set(labels)]
  })
}

test('configuring DeepSeek shows the AI controls, then Docs inserts a heading and Undo run removes it', async ({
  page,
}) => {
  await page.locator('.create-card.docs').click()
  const frame = await editor(page, 'docs')
  await page.waitForTimeout(1000)
  expect(await visibleAi(frame)).toEqual([])
  const panel = await configure(page)
  await expect(panel.locator('#key')).toHaveAttribute('type', 'password')
  await shot(page, 'settings-masked')
  await closeSettings(page)
  await expect.poll(() => visibleAi(frame).then((l) => l.length)).toBeGreaterThan(0)
  note('docs-ai-labels', (await visibleAi(frame)).join('\n'))

  await frame.locator('.tiptap').first().click()
  await page.keyboard.type('Our team met on Monday. We agreed to ship the beta in March.')
  await openDock(page)
  await ask(
    page,
    'Insert a heading "Meeting notes" at the very top of the document. Do nothing else.',
    'docs-run',
  )
  await expect(frame.locator('.tiptap').first()).toContainText('Meeting notes')
  await undoRun(page)
  await expect(frame.locator('.tiptap').first()).not.toContainText('Meeting notes')
  await expect(frame.locator('.tiptap').first()).toContainText('ship the beta in March')
})

test('Sheets writes values and a SUM formula, and Undo run clears them', async ({ page }) => {
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await configure(page)
  await closeSettings(page)
  note('sheets-ai-labels', (await visibleAi(frame)).join('\n'))
  await openDock(page)
  await ask(
    page,
    'In the active sheet put 10, 20, 30 in A1:A3 and the formula =SUM(A1:A3) in A4. Nothing else.',
    'sheets-run',
  )
  await expect.poll(() => cell(frame, 'A4')).toBe(60)
  await undoRun(page)
  await expect.poll(() => cell(frame, 'A4')).toBeFalsy()
})

test('Slides sets the title and Undo run restores it', async ({ page }) => {
  await page.locator('.create-card.slides').click()
  const frame = await editor(page, 'slides')
  await configure(page)
  await closeSettings(page)
  note('slides-ai-labels', (await visibleAi(frame)).join('\n'))
  await openDock(page)
  await ask(
    page,
    'Set the title of slide 1 to "Quarterly review". Change nothing else.',
    'slides-run',
  )
  await expect(frame.locator(canvas).first()).toContainText('Quarterly review')
  await undoRun(page)
  await expect(frame.locator(canvas).first()).not.toContainText('Quarterly review')
})

test('Design adds a text and Undo run removes it', async ({ page }) => {
  await page.locator('.create-card.design').click()
  const frame = await editor(page, 'design')
  await configure(page)
  await closeSettings(page)
  note('design-ai-labels', (await visibleAi(frame)).join('\n'))
  await openDock(page)
  await ask(
    page,
    'Add one text element "Summer sale" in red (#d00000), large, centred on the page. Nothing else.',
    'design-run',
  )
  await expect(frame.locator(canvas).first()).toContainText('Summer sale')
  await undoRun(page)
  await expect(frame.locator(canvas).first()).not.toContainText('Summer sale')
})

test('PDF Summarize preset answers about the document', async ({ page }) => {
  const frame = await openPdf(page)
  await configure(page)
  await closeSettings(page)
  note('pdf-ai-labels', (await visibleAi(frame)).join('\n'))
  // the whole-document prompts are the dock's chips (shell.md, Agent dock)
  await openDock(page)
  await dock(page)
    .getByRole('group', { name: 'Suggested prompts' })
    .getByRole('button', { name: 'Summarize', exact: true })
    .click()
  await dock(page).getByRole('textbox', { name: 'Your message' }).press('Enter')
  const stop = dock(page).getByRole('button', { name: 'Stop' })
  await expect(stop).toBeVisible({ timeout: 20_000 })
  await expect(stop).toBeHidden({ timeout: 240_000 })
  await record(page, 'pdf-run')
  await expect(transcript(page)).not.toContainText('could not')
})

test('Music changes the tempo and Undo run restores it', async ({ page }) => {
  await openFile(page, 'fixtures/music/morning-light.gladmusic')
  const music = await editor(page, 'music')
  await configure(page)
  await closeSettings(page)
  note('music-ai-labels', (await visibleAi(page)).join('\n'))
  const tempo = music.locator('.music-tempo input')
  const before = await tempo.inputValue()
  await openDock(page)
  await ask(page, 'Set the tempo of this song to 120 BPM. Change nothing else.', 'music-run')
  await expect(tempo).toHaveValue('120')
  await undoRun(page)
  await expect(tempo).toHaveValue(before)
})

test('an attached picture is read by the model', async ({ page }) => {
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  await configure(page)
  await closeSettings(page)
  // A picture drawn here, so the answer can only come from looking at it.
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 400
    canvas.height = 200
    const context = canvas.getContext('2d')!
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, 400, 200)
    context.fillStyle = '#0050c8'
    context.font = 'bold 72px sans-serif'
    context.fillText('ZEBRA 7', 40, 130)
    return canvas.toDataURL('image/png').split(',')[1]!
  })
  await openDock(page)
  const chooser = page.waitForEvent('filechooser')
  await dock(page).getByRole('button', { name: 'Attach files' }).click()
  await (
    await chooser
  ).setFiles({ name: 'word.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(dock(page)).toContainText('word.png')
  await ask(
    page,
    'What word and number are written in the attached picture? Answer only; do not edit.',
    'image-run',
  )
  await expect(transcript(page)).toContainText(/ZEBRA/i)
})

test('a wrong key, going offline and Stop each end with a clear message', async ({ page }) => {
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  // a wrong key fails Use these settings' test: the reason shows, and no assistant tab
  const panel = await configure(page, 'sk-gladoffice-not-a-real-key-0000000000')
  await expect(panel.locator('#settings-status')).toContainText('The provider rejected the API key')
  await expect(page.locator('#agent-dock-assistant-tab')).toHaveCount(0)
  await shot(page, 'error-wrong-key')
  await closeSettings(page)

  await configure(page)
  await closeSettings(page)
  await openDock(page)
  await page.context().setOffline(true)
  await composer(page).fill('Say hello.')
  await composer(page).press('Enter')
  await expect(dock(page)).toContainText('could not be reached', { timeout: 60_000 })
  await shot(page, 'error-offline')
  await page.context().setOffline(false)

  await composer(page).fill(
    'Write a 400-word essay about rivers as a chat reply. Do not edit the document.',
  )
  await composer(page).press('Enter')
  const stop = dock(page).getByRole('button', { name: 'Stop' })
  await expect(stop).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(2500)
  await stop.click()
  await expect(stop).toBeHidden({ timeout: 30_000 })
  await expect(composer(page)).toBeEnabled()
  note('stop-run', await dock(page).innerText())
  await shot(page, 'stopped')
})

test('in Chinese the dock is translated and the AI answers', async ({ page }) => {
  await page.locator('.create-card.docs').click()
  const frame = await editor(page, 'docs')
  await configure(page)
  await closeSettings(page)
  await page.locator('#language-button').click()
  await page.getByRole('menuitemradio', { name: /简体中文|中文（简体）/ }).click()
  await frame.locator('.tiptap').first().click()
  await page.keyboard.type('Hello world.')
  await openDock(page)
  await ask(page, '用一句话回答：这个文档里写了什么？不要修改文档。', 'zh-run')
  await expect(transcript(page)).toContainText(/[一-鿿]/)
})
