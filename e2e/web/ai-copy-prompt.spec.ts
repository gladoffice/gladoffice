// SPDX-License-Identifier: Apache-2.0
// Copy prompt (docs/spec/ai-copy-prompt.md): with the copy-prompt provider an AI action
// sends nothing; it copies a prompt for the user's own MCP-connected AI tool and shows it.
import { expect, test, type Page } from '@playwright/test'
import { chooseProvider, closeAiDock, openAiSettings } from './bar-menu-helpers'
import { dismissReadyOffer } from './agent-helpers'
import { allowClipboard, clipboardTestOptions, editor, fallbackFileApis } from './helpers'
import { copiedText, recordClipboardWrites } from './helpers/clipboard'

test.use({ ...clipboardTestOptions, serviceWorkers: 'block' })

const DOC_TEXT = 'Tide pools hold small worlds.'

/** Settings › AI: the copy-prompt provider; any provider request fails the test. */
async function copyPromptProvider(page: Page) {
  const requests: string[] = []
  await page.route(
    /^https:\/\/(api\.anthropic\.com|api\.openai\.com|generativelanguage)/,
    (route) => {
      requests.push(route.request().url())
      return route.abort()
    },
  )
  await openAiSettings(page)
  const panel = page.locator('#ai-panel')
  await chooseProvider(panel, 'prompt')
  await expect(panel.locator('#key')).toBeHidden()
  await expect(panel.locator('#test')).toBeHidden()
  await panel.getByRole('button', { name: 'Use these settings' }).click()
  await dismissReadyOffer(page)
  await closeAiDock(page)
  return requests
}

/** A new Docs document with text, and its tab id. */
async function docWithText(page: Page) {
  await page.locator('.create-card.docs').click()
  const frame = await editor(page, 'docs')
  await frame.locator('.tiptap').first().click()
  await page.keyboard.type(DOC_TEXT)
  const tabId = (await page
    .locator('.tab[role=tab][aria-selected=true]')
    .getAttribute('id'))!.replace(/^tab-/, '')
  return { frame, tabId }
}

const dialog = (page: Page) => page.locator('dialog.copy-prompt')

/**
 * Holds the page's one-second intervals, the dialog's countdown, until `runCountdown`: on a slow
 * machine it closed the dialog while the test still read it.
 */
const holdCountdown = (page: Page) =>
  page.evaluate(() => {
    const set = window.setInterval.bind(window)
    window.setInterval = ((run: () => void, ms?: number) =>
      set(() => {
        if (ms !== 1000 || (window as Window & { __countdownRuns?: boolean }).__countdownRuns) run()
      }, ms)) as typeof window.setInterval
  })
const runCountdown = (page: Page) =>
  page.evaluate(() => {
    ;(window as Window & { __countdownRuns?: boolean }).__countdownRuns = true
  })

test.beforeEach(async ({ page, context }) => {
  await allowClipboard(context)
  await recordClipboardWrites(page)
  await fallbackFileApis(page)
  await page.goto('/')
})

test('copy prompt: an AI action copies the prompt and the dialog closes itself', async ({
  page,
}) => {
  const requests = await copyPromptProvider(page)
  const { frame, tabId } = await docWithText(page)
  // a Docs ribbon AI action that sends at once: Review › Editor
  await frame.getByText('Review', { exact: true }).first().click()
  // With no selection, Docs asks before proofreading the whole document, in the shell's dialog.
  await frame.locator('[data-command="review.editor"]').click()
  await holdCountdown(page)
  await page.locator('#confirm-dialog .gladoffice-dialog-primary').click()
  await expect(dialog(page)).toBeVisible()
  await expect(dialog(page)).toContainText('Prompt copied.')
  await expect(dialog(page).locator('.copy-prompt-countdown')).toContainText(
    /This window closes in [1-5] s/,
  )
  const prompt = await dialog(page).locator('textarea').inputValue()
  expect(prompt).toContain(`tab id "${tabId}"`)
  expect(prompt).toContain('live_tab_execute')
  expect(prompt).toContain('Proofread the entire document')
  // the AI tool reads the document itself
  expect(prompt).not.toContain(DOC_TEXT)
  expect(await copiedText(page)).toBe(prompt)
  // nothing touches the dialog: it closes by itself
  await runCountdown(page)
  await expect(dialog(page)).toHaveCount(0)
  expect(requests).toEqual([])
})

test('copy prompt: touching the dialog stops its countdown', async ({ page }) => {
  await copyPromptProvider(page)
  await docWithText(page)
  await page.locator('#ai-button').click()
  const composer = page.locator('#agent-dock').getByRole('textbox', { name: 'Your message' })
  await composer.fill('Make the first sentence bold.')
  await holdCountdown(page)
  await composer.press('Enter')
  await expect(dialog(page)).toBeVisible()
  await dialog(page).locator('textarea').click()
  await expect(dialog(page).locator('.copy-prompt-countdown')).toHaveCount(0)
  await runCountdown(page)
  await page.waitForTimeout(6000)
  await expect(dialog(page)).toBeVisible()
  // the prompt is editable, and Copy again copies the edited text
  await dialog(page).locator('textarea').fill('Edited prompt')
  await dialog(page).getByRole('button', { name: 'Copy again' }).click()
  await expect.poll(() => copiedText(page)).toBe('Edited prompt')
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
})

test('copy prompt: translate slide copies a prompt for the chosen language', async ({ page }) => {
  const requests = await copyPromptProvider(page)
  await page.locator('.create-card.slides').click()
  const slides = await editor(page, 'slides')
  const tabId = (await page
    .locator('.tab[role=tab][aria-selected=true]')
    .getAttribute('id'))!.replace(/^tab-/, '')
  // the control that calls a provider itself stays with copy prompt
  await holdCountdown(page)
  await slides.locator('[data-slide-review]').click()
  await slides.locator('[data-translate-slide="ja"]').click()
  await expect(dialog(page)).toBeVisible()
  await expect(dialog(page)).toContainText('Prompt copied.')
  const prompt = await dialog(page).locator('textarea').inputValue()
  expect(prompt).toContain(`tab id "${tabId}"`)
  expect(prompt).toContain('slide 1 of this presentation')
  expect(prompt).toContain('into Japanese (ja)')
  expect(prompt).toContain('live_tab_execute')
  expect(await copiedText(page)).toBe(prompt)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  expect(requests).toEqual([])
})
