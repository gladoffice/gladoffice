// SPDX-License-Identifier: Apache-2.0
// Importing a DESIGN.md (docs/spec/stylepick.md 8.1): the Design panel's Import DESIGN.md…
// applies the file's colours in one undo step, shows the result line and From DESIGN.md.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, useTemplate } from './helpers'

const DESIGN = 'Aikawa Indigo Wrap'
const canvas = '.artboard-viewport [data-artboard-page]'
const MD = [
  '# Acme — design system',
  '```css',
  ':root {',
  '  --color-bg: #FFF8F0; --color-surface: #FFFFFF; --color-text: #1B1B3A;',
  '  --color-primary: #E4572E; --color-secondary: #17BEBB; --color-border: #E0D6CC;',
  "  --font-heading: 'Sora', sans-serif; --font-body: 'Inter', sans-serif; --radius-md: 12px;",
  '}',
  '```',
].join('\n')

async function artboard(page: Page): Promise<FrameLocator> {
  const iframe = page.locator('.editor-panel:not([hidden]) iframe[data-editor-kind]')
  // a wait for the first open, as long as editor()'s
  await expect(iframe).toBeVisible({ timeout: 120_000 })
  const frame = await editor(
    page,
    (await iframe.getAttribute('data-editor-kind')) as 'design' | 'slides',
  )
  await expect(frame.locator(canvas).first()).toBeVisible()
  return frame
}

/** the colours the page's text is drawn in: of each element that holds a text's letters */
const textColours = (frame: FrameLocator) =>
  frame
    .locator(`${canvas} [data-el-type="text"]`)
    .evaluateAll((els) =>
      els.flatMap((el) =>
        [el, ...el.querySelectorAll('*')]
          .filter((node) =>
            [...node.childNodes].some((c) => c.nodeType === 3 && c.textContent?.trim()),
          )
          .map((node) => getComputedStyle(node).color),
      ),
    )

test('a design takes the colours of an imported DESIGN.md and undo restores it', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await page.goto('/')
  await page
    .locator('.templates-section')
    .getByRole('link', { name: /^See all / })
    .click()
  const gallery = page.locator('#template-gallery')
  await gallery.getByPlaceholder('Search by name, tag or style').fill(DESIGN)
  await expect(gallery.getByTestId('template-card')).toHaveCount(1, { timeout: 60_000 })
  await useTemplate(gallery.getByTestId('template-card'))
  const frame = await artboard(page)

  const panel = frame.locator('[data-design-panel]')
  await expect(async () => {
    if (!(await panel.isVisible()))
      await frame.getByRole('button', { name: 'Design', exact: true }).first().click()
    await expect(panel).toBeVisible({ timeout: 2000 })
  }).toPass()
  const before = await textColours(frame)

  await panel.locator('[data-designmd-file]').setInputFiles({
    name: 'DESIGN.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(MD),
  })
  await expect(panel.locator('[data-designmd-result]')).toContainText('Applied Acme: colors', {
    timeout: 30_000,
  })
  await expect(panel.locator('[data-design-item="colour"] [data-option]')).toHaveText(
    'From DESIGN.md',
  )
  expect(before.length).toBeGreaterThan(0)
  await expect.poll(() => textColours(frame)).not.toEqual(before)
  expect(await textColours(frame)).toContain('rgb(27, 27, 58)')

  // one undo step restores the template's colours
  await frame.locator('.artboard-root').press('Control+z')
  await expect.poll(() => textColours(frame)).toEqual(before)
  await expect(panel.locator('[data-design-item="colour"] [data-option]')).not.toHaveText(
    'From DESIGN.md',
  )
})
