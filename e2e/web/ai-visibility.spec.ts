// SPDX-License-Identifier: Apache-2.0
// Without a configured provider no AI control or surface is visible in any
// editor; configuring one shows them at once, in open editors too.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, type IslandKind } from './helpers'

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

async function configureFakeProvider(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'AI settings', exact: true }).click()
  const panel = page.locator('#ai-panel')
  await panel.locator('#provider').selectOption('anthropic')
  await panel.locator('#model').fill('test-model')
  // Memory only and never sent: configuring makes no network request.
  await panel.locator('#key').fill('fake-gladoffice-test-key')
  await panel.getByRole('button', { name: 'Use these settings' }).click()
  await page.getByRole('button', { name: 'Close AI settings' }).click()
}

const editors: { kind: IslandKind; open: (page: Page) => Promise<unknown>; dock?: true }[] = [
  { kind: 'docs', open: (page) => newDocument(page, 'New Doc') },
  { kind: 'sheets', open: (page) => newDocument(page, 'New Sheet') },
  // Slides' AI: the shell's agent dock (agent-editors.spec.ts) and, in its frame, Check
  // spelling and Translate slide on the page toolbar
  { kind: 'slides', open: (page) => newDocument(page, 'New presentation'), dock: true },
]
const newDocument = (page: Page, action: string) =>
  page.getByRole('link', { name: action, exact: true }).click()

for (const item of editors) {
  test(`${item.kind}: no AI is visible until a provider is configured`, async ({ page }) => {
    await item.open(page)
    const frame = await editor(page, item.kind)
    await page.waitForTimeout(1000)
    expect(await visibleAiLabels(frame)).toEqual([])
    await expect(page.locator('#agent-dock-button')).toBeHidden()
    await configureFakeProvider(page)
    if (item.dock) await expect(page.locator('#agent-dock-button')).toBeVisible()
    await expect
      .poll(() => visibleAiLabels(frame).then((labels) => labels.length))
      .toBeGreaterThan(0)
  })
}

test('sheets at phone width shows no AI group until a provider is configured', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await newDocument(page, 'New Sheet')
  const frame = await editor(page, 'sheets')
  // the ribbon folds at this width: the AI assistant group is a "group ▾" button
  await expect(frame.locator('.ribbon-group.folded').first()).toBeAttached()
  await page.waitForTimeout(1000)
  expect(await visibleAiLabels(frame)).toEqual([])
  await expect(frame.locator('.ribbon-group-fold', { hasText: 'AI assistant' })).toBeHidden()
})

test('docs: AI hides again once the key is forgotten, also in newly opened editors', async ({
  page,
}) => {
  await configureFakeProvider(page)
  await page.getByRole('link', { name: 'New Doc', exact: true }).click()
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.ai-entry').first()).toBeVisible()
  await page.getByRole('button', { name: 'AI settings', exact: true }).click()
  await page.locator('#ai-panel').getByRole('button', { name: 'Forget key' }).click()
  await page.getByRole('button', { name: 'Close AI settings' }).click()
  await expect.poll(() => visibleAiLabels(frame)).toEqual([])
})

test('docs: AI controls outside Home are hidden too (Review, View, context menu)', async ({
  page,
}) => {
  await page.getByRole('link', { name: 'New Doc', exact: true }).click()
  const frame = await editor(page, 'docs')
  for (const tab of ['Review', 'View']) {
    await frame.getByText(tab, { exact: true }).first().click()
    expect(await visibleAiLabels(frame)).toEqual([])
  }
  await frame.locator('.tiptap').first().click({ button: 'right' })
  await expect(frame.getByText('New Comment', { exact: true })).toBeVisible()
  expect(await visibleAiLabels(frame)).toEqual([])
})
