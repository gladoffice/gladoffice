// SPDX-License-Identifier: Apache-2.0
// Markdown parses run in a worker with a time limit (docs/spec/quality.md, Malformed
// files): a file whose parse never ends is refused and the window keeps responding.
import { expect, test, type Page } from '@playwright/test'
import { dropFile, editor } from './helpers'

/** `marked` takes tens of seconds on this 60 KB emphasis run (quadratic). */
const EMPHASIS = Buffer.from(`${'*a '.repeat(20000)}\n`)

/**
 * The page answers a script while the parse runs elsewhere: a task round trip, which a
 * blocked main thread delays (a frame callback would not do: headless WebKit paints rarely
 * when nothing changes, so it waits seconds for an idle page's next frame).
 */
async function responsive(page: Page): Promise<void> {
  const started = Date.now()
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const channel = new MessageChannel()
        channel.port1.onmessage = resolve
        channel.port2.postMessage(null)
      }),
  )
  // Hang guard: a parse on the main thread holds it for tens of seconds; a busy machine's
  // round trip takes well under a second
  expect(Date.now() - started).toBeLessThan(10_000)
}

test('a Markdown preview past the time limit says so and the window keeps responding', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await dropFile(page, 'emphasis.md', EMPHASIS, 'text/markdown')
  const code = await editor(page, 'code')
  await responsive(page)
  await expect(code.getByText(/too complex to preview/)).toBeVisible({ timeout: 40_000 })
  await responsive(page)
})

test('a Markdown file past the time limit fails its Docs open with Report on GitHub', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await dropFile(page, 'emphasis.md', EMPHASIS, 'text/markdown')
  await editor(page, 'code')
  await page
    .locator('[data-editor-strip="markdown"]')
    .getByRole('button', { name: 'Edit as a document' })
    .click()
  await responsive(page)
  await expect(page.getByText(/too complex to open/).first()).toBeVisible({ timeout: 40_000 })
  await expect(page.getByRole('button', { name: 'Report on GitHub' }).first()).toBeVisible()
})
