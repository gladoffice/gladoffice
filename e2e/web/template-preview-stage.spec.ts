// SPDX-License-Identifier: Apache-2.0
// A template's preview draws each page with its continuous stage behind it (docs/spec/shell.md,
// Preview pages with a stage; docs/spec/slides-stage.md, 2.3): the website and deck templates
// with a stage, one of each kind.
import { expect, test } from '@playwright/test'
import { fallbackFileApis } from './helpers'

for (const [id, kind] of [
  ['website-pocket-post-parade-g35382', 'strip'],
  ['website-spindle-skate-hall-g35376', 'road'],
  ['website-chair-in-the-round-g35379', 'model'],
  ['presentation-the-lantern-below-g35380', 'strip'],
  ['presentation-the-foley-room-g35375', 'road'],
  ['presentation-croissant-tasting-g35378', 'model'],
] as const)
  test(`a stage template's preview page draws its stage still (${id})`, async ({ page }) => {
    await fallbackFileApis(page)
    await page.goto(`/#/templates/${id}`)
    const preview = page.locator('.template-preview')
    await expect(preview.getByRole('button', { name: 'Use this template' })).toBeEnabled({
      timeout: 30_000,
    })
    // the main page: the stage's still behind the elements, drawn
    const main = preview.locator('.template-preview-stage .stage-fit')
    const still = main
      .locator(`[data-stage="${kind}"] img.stage-still, img[data-stage-still]`)
      .first()
    await expect(still).toBeVisible({ timeout: 30_000 })
    await expect
      .poll(() => still.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0)
    // the page strip of a deck draws it too
    if (id.startsWith('presentation-'))
      await expect(
        preview
          .locator(`.template-preview-pages :is([data-stage="${kind}"], [data-stage-still])`)
          .first(),
      ).toBeAttached()
  })
