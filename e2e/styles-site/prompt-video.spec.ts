// SPDX-License-Identifier: Apache-2.0
// Made for Video on a style page (docs/spec/styles-site.md, Prompt, Video motion guide).
import { expect } from '@playwright/test'
import { test } from './guard'

test('Made for Video ends the prompt with the tool-neutral motion guide and the review request', async ({
  page,
}) => {
  await page.goto('/styles/woodcut')
  const text = page.locator('.prompt-text')
  await text.scrollIntoViewIfNeeded()
  // the island adds the design guide once it runs
  await expect(text).toHaveValue(/\n## Design guide\n/)
  // Made for is the shared Select: open the list, pick the row
  const kind = page.locator('.prompt-kind')
  const choose = async (value: string) => {
    await kind.click()
    await page.locator(`[role="option"][data-value="${value}"]`).click()
  }
  await choose('video')
  // the tool-neutral guide opens with How to make it (styles-site.md, Video motion guide)
  await expect(text).toHaveValue(
    /\n## Design guide\n[\s\S]*\n## Video motion guide\n\nHow to make it, with whatever you have:\n[\s\S]*\nMotion for a video:[\s\S]*whatever tool/,
  )
  const value = (await text.inputValue()).trimEnd()
  expect(value).toMatch(/Review line and deliver the fixed version\.$/)
  // no GladOffice op names for an outside AI
  expect(value).not.toMatch(/setTransition|groupElements|design check/)
  await choose('any')
  await expect(text).not.toHaveValue(/## Video motion guide/)
})
