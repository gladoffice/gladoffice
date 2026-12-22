// SPDX-License-Identifier: Apache-2.0
// The template gallery's Style and Looks filters (docs/spec/shell.md, Home › Templates ›
// Gallery filters), on the real catalogue and stylepick's picker data.
import { expect, test, type Locator } from '@playwright/test'
import { fallbackFileApis } from './helpers'

// the gallery and each filter's data load on first use, main-thread work: the gallery alone takes
// 4 to 14 s at CPU throttle 4 (docs/testing/e2e.md, Timing in tests: a wait is generous)
const TEMPLATES_LOAD = 60_000

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

/** the gallery's template count, once it has one */
async function count(gallery: Locator): Promise<number> {
  const text = gallery.getByTestId('template-count')
  await expect(text).toHaveText(/^\d+ templates?$/, { timeout: TEMPLATES_LOAD })
  return Number((await text.textContent())!.split(' ')[0])
}

test('the gallery filters by size, style and looks, and All sizes, Any style and Clear bring every template back', async ({
  page,
}) => {
  await page
    .locator('.templates-section')
    .getByRole('link', { name: 'Poster', exact: true })
    .click()
  const gallery = page.getByRole('dialog', { name: 'Template library' })
  const all = await count(gallery)
  expect(all).toBeGreaterThan(100)
  // nothing chosen at first, and no restyling in the gallery
  await expect(gallery.locator('[data-filter-chip]')).toHaveCount(0)
  await expect(gallery.locator('[data-style-bar]')).toHaveCount(0)

  // Style: the picker lists the styles posters have, with their counts
  const styleButton = gallery.getByRole('button', { name: 'Style', exact: true })
  await styleButton.click()
  const picker = gallery.locator('[data-style-picker]')
  const anyStyle = picker.locator('[data-any-style]')
  await expect(anyStyle).toHaveText(/Any style/, { timeout: TEMPLATES_LOAD })
  await expect(anyStyle).toHaveAttribute('aria-pressed', 'true')
  const first = picker.locator('[data-style-card]').first()
  await expect(first).toBeVisible({ timeout: TEMPLATES_LOAD })
  const id = (await first.getAttribute('data-style-card'))!
  const n = (await first.locator('[data-template-count]').textContent())!.trim()
  const name = (await first.locator('[data-style-name]').textContent())!.trim()
  await first.locator('[data-style-choose]').click()
  await expect(picker).toHaveCount(0)
  await expect(gallery.getByTestId('template-count')).toHaveText(
    Number(n) === 1 ? '1 template' : `${n} templates`,
  )
  await expect(gallery.locator('[data-filter-chip="style"]')).toContainText(name)
  expect(id).toBeTruthy()
  // the cards are the templates as designed: no styled previews
  await expect(gallery.locator('[data-style-preview]')).toHaveCount(0)

  // Any style: every template again
  await styleButton.click()
  await expect(anyStyle).toHaveAttribute('aria-pressed', 'false', { timeout: TEMPLATES_LOAD })
  await anyStyle.click()
  await expect(picker).toHaveCount(0)
  expect(await count(gallery)).toBe(all)
  await expect(gallery.locator('[data-filter-chip]')).toHaveCount(0)

  // Looks: any of the chosen ones
  await gallery.getByRole('button', { name: 'Looks' }).click()
  const panel = gallery.getByRole('dialog', { name: 'Looks' })
  const boxes = panel.locator('[data-look]')
  await expect(boxes.first()).toBeVisible({ timeout: TEMPLATES_LOAD })
  await boxes.nth(0).getByRole('checkbox').check()
  const one = await count(gallery)
  expect(one).toBeLessThan(all)
  await boxes.nth(1).getByRole('checkbox').check()
  const two = await count(gallery)
  expect(two).toBeGreaterThanOrEqual(one)
  await expect(gallery.locator('[data-filter-chip="look"]')).toHaveCount(2)
  await expect(gallery.locator('[data-filter-badge]')).toHaveText('2')
  // not part of the search text
  await expect(gallery.getByPlaceholder('Search by name, tag or style')).toHaveValue('')
  // Clear empties the selection
  await panel.getByRole('button', { name: 'Clear' }).click()
  expect(await count(gallery)).toBe(all)
  await expect(gallery.locator('[data-filter-chip]')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  // Escape closed only the popover
  await expect(gallery).toBeVisible()

  // Size: one choice, its count beside it; with a look, both apply
  await gallery.getByRole('button', { name: 'All sizes' }).click()
  const sizes = gallery.getByRole('dialog', { name: 'All sizes' })
  const format = sizes.locator('[data-size^="f:"]').first()
  await expect(format).toBeVisible()
  const formatCount = Number((await format.textContent())!.trim().split(/\s+/).pop())
  const formatName = (await format.locator('span').first().textContent())!.trim()
  // choosing closes the popover
  await format.getByRole('radio').click()
  await expect(sizes).toHaveCount(0)
  expect(await count(gallery)).toBe(formatCount)
  await gallery.getByRole('button', { name: 'Looks' }).click()
  await panel.locator('[data-look]').first().getByRole('checkbox').check()
  expect(await count(gallery)).toBeLessThanOrEqual(formatCount)
  await panel.getByRole('button', { name: 'Clear' }).click()
  await page.keyboard.press('Escape')
  await gallery.locator('[data-filter-button="size"]').click()
  await expect(gallery.locator('[data-filter-button="size"]')).toHaveText(formatName)
  await gallery
    .getByRole('dialog', { name: formatName })
    .locator('[data-size="all"]')
    .getByRole('radio')
    .click()
  expect(await count(gallery)).toBe(all)
})

// docs/spec/shell.md, Gallery filters › Looks: the groups
test('a Looks group heading chooses all its looks', async ({ page }) => {
  await page
    .locator('.templates-section')
    .getByRole('link', { name: 'Poster', exact: true })
    .click()
  const gallery = page.getByRole('dialog', { name: 'Template library' })
  const all = await count(gallery)
  await gallery.getByRole('button', { name: 'Looks' }).click()
  const panel = gallery.getByRole('dialog', { name: 'Looks' })
  const headings = panel.locator('[data-look-group]')
  await expect(headings.first()).toBeVisible({ timeout: TEMPLATES_LOAD })
  // the first group with looks in scope: its looks are the rows until the next heading
  const heading = headings.first()
  await expect(heading).toHaveAttribute('aria-pressed', 'false')
  await heading.click()
  await expect(heading).toHaveAttribute('aria-pressed', 'true')
  const chosen = await gallery.locator('[data-filter-chip="look"]').count()
  expect(chosen).toBeGreaterThan(0)
  await expect(gallery.locator('[data-filter-badge]')).toHaveText(String(chosen))
  expect(await count(gallery)).toBeLessThanOrEqual(all)
  // pressed again: all of its looks are unchosen
  await heading.click()
  await expect(heading).toHaveAttribute('aria-pressed', 'false')
  await expect(gallery.locator('[data-filter-chip]')).toHaveCount(0)
  expect(await count(gallery)).toBe(all)
  // chosen one by one, the heading shows pressed once the last of them is chosen
  const rowsOfFirstGroup = await panel.evaluate((el) => {
    const out: string[] = []
    for (const node of el.querySelectorAll('[data-look-group], [data-look]')) {
      if (node.hasAttribute('data-look-group') && out.length) break
      if (node.hasAttribute('data-look')) out.push(node.getAttribute('data-look')!)
    }
    return out
  })
  for (const id of rowsOfFirstGroup) {
    await expect(heading).toHaveAttribute('aria-pressed', 'false')
    await panel.locator(`[data-look="${id}"]`).getByRole('checkbox').check()
  }
  await expect(heading).toHaveAttribute('aria-pressed', 'true')
})

test('the gallery filters by use and keeps it in the address', async ({ page }) => {
  await page
    .locator('.templates-section')
    .getByRole('link', { name: 'Website', exact: true })
    .click()
  const gallery = page.getByRole('dialog', { name: 'Template library' })
  const all = await count(gallery)
  const button = gallery.getByRole('button', { name: 'Use', exact: true })
  await button.click()
  const panel = gallery.getByRole('dialog', { name: 'Use' })
  // the groups head their use cases; the first row is the group with most templates
  const group = panel.locator('[data-use][data-group]').first()
  await expect(group).toBeVisible({ timeout: TEMPLATES_LOAD })
  const groupId = (await group.getAttribute('data-use'))!
  const groupCount = Number((await group.textContent())!.trim().split(/\s+/).pop())
  // a use case under it
  const useRow = panel.locator('[data-use]:not([data-group])').first()
  const useId = (await useRow.getAttribute('data-use'))!
  const useCount = Number((await useRow.textContent())!.trim().split(/\s+/).pop())
  expect(useCount).toBeLessThanOrEqual(groupCount)
  await useRow.getByRole('checkbox').check()
  expect(await count(gallery)).toBe(useCount)
  await expect(page).toHaveURL(new RegExp(`[?&]use=${useId}(&|$)`))
  await expect(gallery.locator('[data-filter-chip="use"]')).toHaveCount(1)
  // the search box narrows the list to matching names, keyboard only
  const search = panel.getByRole('searchbox')
  await search.focus()
  await page.keyboard.type('zzzzqqq')
  await expect(panel.locator('[data-use]')).toHaveCount(0)
  await search.fill('')
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  // a reload keeps the filter
  await page.reload()
  const again = page.getByRole('dialog', { name: 'Template library' })
  expect(await count(again)).toBe(useCount)
  // the chip's ✕ brings every template back
  await again.locator('[data-filter-chip="use"] button').click()
  expect(await count(again)).toBe(all)
  expect(groupId).toBeTruthy()
})
