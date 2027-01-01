// SPDX-License-Identifier: Apache-2.0
// Without a configured provider no AI control or surface is visible in any
// editor; configuring one shows them at once, in open editors too.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, type IslandKind, homeCardName } from './helpers'
import { configureProvider } from './agent-helpers'
import { fill, gridPoint, selection } from './sheets-nightly-helpers'
import { closeAiDock, openAiSettings } from './bar-menu-helpers'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

// Any visible control whose label mentions AI, in English UI text: its own label and its
// rendered text (innerText), so a labelled group or tab panel (command search's places)
// does not count the hidden AI controls inside it.
async function visibleAiLabels(frame: FrameLocator): Promise<string[]> {
  return frame.locator('html').evaluate(() => {
    const ai = /(^|[^A-Za-z])AI([^A-Za-z]|$)|Copilot/
    const labels: string[] = []
    for (const element of document.querySelectorAll(
      'button, [role="button"], [role="menuitem"], [data-tip], [aria-label]',
    )) {
      const box = element.getBoundingClientRect()
      if (!box.width || !box.height) continue
      const label = [
        element.getAttribute('aria-label'),
        element.getAttribute('data-tip'),
        (element as HTMLElement).innerText,
      ]
        .filter(Boolean)
        .join(' ')
      if (ai.test(label)) labels.push(label.replace(/\s+/g, ' ').slice(0, 60))
    }
    return labels
  })
}

// Memory only: the connection test of Use these settings is answered by a mock.
const configureFakeProvider = configureProvider
const aiButton = (page: Page) => page.locator('#ai-button')

const editors: { kind: IslandKind; open: (page: Page) => Promise<unknown>; dock?: true }[] = [
  { kind: 'docs', open: (page) => newDocument(page, 'New Doc') },
  { kind: 'sheets', open: (page) => newDocument(page, 'New Sheet') },
  // Slides' AI: the shell's agent dock (agent-editors.spec.ts) and, in its frame, Check
  // spelling and Translate slide on the page toolbar
  { kind: 'slides', open: (page) => newDocument(page, 'New Slides'), dock: true },
]
const newDocument = (page: Page, action: string) =>
  page.getByRole('link', { name: homeCardName(action) }).click()

async function dragAcrossCells(page: Page, frame: FrameLocator) {
  const from = await gridPoint(frame, { row: 0, column: 0 })
  const to = await gridPoint(frame, { row: 1, column: 1 })
  await page.mouse.click(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => selection(frame)).toMatch(/A1:B2$/)
}

for (const item of editors) {
  test(`${item.kind}: no AI is visible until a provider is configured`, async ({ page }) => {
    const markRequests: string[] = []
    page.on('request', (request) => {
      if (/\/assets\/AiMark-[^/]+\.js$/.test(request.url())) markRequests.push(request.url())
    })
    await item.open(page)
    const frame = await editor(page, item.kind)
    await page.waitForTimeout(1000)
    expect(await visibleAiLabels(frame)).toEqual([])
    if (item.kind === 'sheets') {
      // The selection prompt offers only ranges within the sheet's data extent.
      await fill(frame, 'A1', [
        [1, 2],
        [3, 4],
      ])
      await dragAcrossCells(page, frame)
      await expect(frame.locator('.ai-ask-trigger')).toHaveCount(0)
    }
    // Docs' and Sheets' Home tabs have no AI control (the AI button opens the panel): their
    // contextual AI is on the Review tab, hidden there too until a provider is configured
    if (!item.dock) {
      await frame.getByText('Review', { exact: true }).first().click()
      await page.waitForTimeout(500)
      expect(await visibleAiLabels(frame)).toEqual([])
    }
    // the one AI button is always there; no other AI control is
    await expect(aiButton(page)).toBeVisible()
    await expect(page.locator('#agent-dock-button')).toHaveCount(0)
    expect(markRequests).toEqual([])
    await configureFakeProvider(page)
    if (item.dock) await expect(aiButton(page)).toBeVisible()
    await expect
      .poll(() => visibleAiLabels(frame).then((labels) => labels.length))
      .toBeGreaterThan(0)
    // each of them carries the one AI mark
    // (Sheets' Translate is there without a provider too, docs/spec/translate-offline.md)
    const mark = frame.locator('.gladoffice-ai-mark:visible').first()
    await expect(mark).toBeVisible()
    await expect(mark).toHaveAttribute('title', 'Uses your AI provider')
    expect(markRequests.length).toBeGreaterThan(0)
    if (item.kind === 'sheets') {
      await dragAcrossCells(page, frame)
      await expect(frame.locator('.ai-ask-trigger .gladoffice-ai-mark')).toHaveAttribute(
        'title',
        'Uses your AI provider',
      )
    }
  })
}

test('sheets at phone width shows no AI group until a provider is configured', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await newDocument(page, 'New Sheet')
  const frame = await editor(page, 'sheets')
  // the ribbon folds at this width; Home has no AI group
  await expect(frame.locator('.ribbon-group.folded').first()).toBeAttached()
  await page.waitForTimeout(1000)
  expect(await visibleAiLabels(frame)).toEqual([])
  await expect(frame.locator('.ribbon-group-fold', { hasText: 'AI assistant' })).toHaveCount(0)
})

test('one AI button: the key tab before a usable configuration, the assistant tab after', async ({
  page,
}) => {
  // Home: the AI button opens the dock on its key tab, the settings shown; no modal
  await expect(aiButton(page)).toHaveAttribute('aria-pressed', 'false')
  await aiButton(page).click()
  const dock = page.locator('#agent-dock')
  await expect(dock).toBeVisible()
  await expect(aiButton(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#ai-panel #provider')).toBeVisible()
  await expect(page.locator('#agent-dock-assistant-tab')).toHaveCount(0)
  await expect(page.locator('dialog#ai-dialog')).toHaveCount(0)
  await closeAiDock(page)
  // a document without a provider: still the key tab, no composer
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  await aiButton(page).click()
  await expect(page.locator('#ai-panel #provider')).toBeVisible()
  await expect(dock.getByRole('textbox', { name: 'Your message' })).toHaveCount(0)
  await closeAiDock(page)
  await configureFakeProvider(page)
  // with a usable configuration: the assistant tab
  await aiButton(page).click()
  await expect(page.locator('#agent-dock-assistant-tab')).toHaveAttribute('aria-selected', 'true')
  await expect(dock.getByRole('textbox', { name: 'Your message' })).toBeVisible()
  await expect(page.locator('#ai-panel #provider')).toBeHidden()
  // the Docs chips carry the whole-document actions
  const chips = dock.getByRole('group', { name: 'Suggested prompts' })
  await expect(chips.getByRole('button')).toHaveText(['AI Summarize', 'AI Polish', 'AI Format'])
  // the key tab shows the whole form
  await page.locator('#agent-dock-key-tab').click()
  await expect(page.locator('#ai-panel #provider')).toBeVisible()
  await expect(page.locator('#ai-panel #instructions')).toBeVisible()
})

test('docs: AI hides again once the key is forgotten, also in newly opened editors', async ({
  page,
}) => {
  await configureFakeProvider(page)
  await page.locator('.create-card.docs').click()
  const frame = await editor(page, 'docs')
  await frame.getByText('Review', { exact: true }).first().click()
  await expect(frame.locator('.gladoffice-ai').first()).toBeVisible()
  // the AI mark on the Review tab's AI controls
  await expect(frame.locator('.gladoffice-ai .gladoffice-ai-mark').first()).toBeVisible()
  await openAiSettings(page)
  await page.locator('#ai-panel').getByRole('button', { name: 'Forget key' }).click()
  await closeAiDock(page)
  await expect.poll(() => visibleAiLabels(frame)).toEqual([])
})

test('docs: AI controls outside Home are hidden too (Review, View, context menu)', async ({
  page,
}) => {
  await page.locator('.create-card.docs').click()
  const frame = await editor(page, 'docs')
  for (const tab of ['Review', 'View']) {
    await frame.getByText(tab, { exact: true }).first().click()
    expect(await visibleAiLabels(frame)).toEqual([])
  }
  await frame.locator('.tiptap').first().click({ button: 'right' })
  await expect(frame.getByText('New Comment', { exact: true })).toBeVisible()
  expect(await visibleAiLabels(frame)).toEqual([])
})
