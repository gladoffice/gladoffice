// SPDX-License-Identifier: Apache-2.0
// Made for Video on a style page (docs/spec/styles-site.md, Prompt, Video motion guide).
import { expect, test } from '@playwright/test'

test('Made for Video ends the prompt with the tool-neutral motion guide and the review request', async ({
  page,
}) => {
  await page.goto('/styles/woodcut')
  const text = page.locator('.prompt-text')
  await text.scrollIntoViewIfNeeded()
  // the island adds the design guide once it runs
  await expect(text).toHaveValue(/\n## Design guide\n/)
  const kind = page.locator('.prompt-kind')
  await kind.selectOption('video')
  await expect(text).toHaveValue(
    /\n## Design guide\n[\s\S]*\n## Video motion guide\n\nMotion for a video:[\s\S]*whatever tool/,
  )
  const value = (await text.inputValue()).trimEnd()
  expect(value).toMatch(/Review line and deliver the fixed version\.$/)
  // no GladOffice op names for an outside AI
  expect(value).not.toMatch(/setTransition|groupElements|design check/)
  await kind.selectOption('any')
  await expect(text).not.toHaveValue(/## Video motion guide/)
})
