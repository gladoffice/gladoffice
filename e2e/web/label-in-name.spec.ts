// SPDX-License-Identifier: Apache-2.0
// Label in name (WCAG 2.5.3; docs/spec/accessibility.md, Names, roles and states): on Home and
// in every editor's chrome, a control named by aria-label or aria-labelledby has a name that
// starts with the text it shows (a number shown is a value the name need only contain), so a
// speech-input user can say what they see. The test names are the acceptance list in the spec.
import { expect, test, type Frame, type Page } from '@playwright/test'
import { homeCardRegistry, type HomeCardEntry } from '../../apps/web/src/shell-registry'
import { editor, fallbackFileApis, feature3d, featureSvg, featureVideo } from './helpers'
import { nameMismatches } from './label-in-name-helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test("Home: each control's accessible name starts with its visible text", async ({ page }) => {
  await page.goto('./')
  // the parts that load after the first paint: the template counts, the template and music
  // strips
  await expect(page.locator('.card-templates.design')).toHaveAttribute('aria-label', /\S/)
  await expect(page.locator('.home-music-open').first()).toBeVisible()
  await expect(page.locator('.template-card, .strip-item').first()).toBeVisible()
  expect(await nameMismatches(page)).toEqual([])
})

const on = { svg: featureSvg, video: featureVideo, '3d': feature3d }
const cards = (homeCardRegistry as readonly HomeCardEntry[]).filter(
  (card) => !card.feature || on[card.feature],
)

/** the open editor's document: its frame, or the page around an editor mounted in it */
async function editorScope(page: Page): Promise<{ scope: Page | Frame; root: string }> {
  const panel = page.locator('.editor-panel:not([hidden])')
  const frame = panel.locator('iframe[data-editor-kind]')
  if (await frame.count())
    return { scope: (await (await frame.elementHandle())!.contentFrame())!, root: 'body' }
  return { scope: page, root: `[id="${await panel.getAttribute('id')}"]` }
}

for (const card of cards) {
  test(`${card.id}: each control's accessible name starts with its visible text`, async ({
    page,
  }) => {
    await page.goto('./')
    await page.locator(`.create-card.${card.id}`).click()
    await editor(page, card.kind)
    // the top bar with its open tab, then the editor's own chrome
    expect(await nameMismatches(page, '.shell-bar')).toEqual([])
    const { scope, root } = await editorScope(page)
    expect(await nameMismatches(scope, root)).toEqual([])
  })
}
