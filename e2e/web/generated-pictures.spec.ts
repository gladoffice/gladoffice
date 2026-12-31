// SPDX-License-Identifier: Apache-2.0
// Pictures by the user's own provider (docs/spec/generated-pictures.md), through the real shell
// and editor frames: the controls follow the provider in use, and the key goes only from the
// shell to the provider. Every provider request is answered by a mock.
import { expect, test, type Page } from '@playwright/test'
import { configureProvider, dismissReadyOffer } from './agent-helpers'
import { chooseProvider, closeAiDock, openAiSettings } from './bar-menu-helpers'
import { editor, fallbackFileApis } from './helpers'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })
test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const KEY = 'fake-openai-e2e-key'
/** one red pixel */
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
}

interface Asked {
  path: string
  key: string
  body: Record<string, unknown>
}
/** OpenAI's model lookup passes and its image endpoints answer; returns the picture requests. */
async function mockOpenAi(page: Page): Promise<Asked[]> {
  const asked: Asked[] = []
  await page.route('https://api.openai.com/**', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const path = new URL(request.url()).pathname
    const picture = path.startsWith('/v1/images/')
    const body = picture ? (request.postDataJSON() as Record<string, unknown>) : {}
    if (picture) asked.push({ path, key: request.headers().authorization ?? '', body })
    await route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify(
        picture
          ? { data: Array.from({ length: Number(body.n) }, () => ({ b64_json: PNG })) }
          : { id: 'chat-model' },
      ),
    })
  })
  return asked
}
async function useOpenAi(page: Page) {
  await openAiSettings(page)
  const panel = page.locator('#ai-panel')
  await chooseProvider(panel, 'openai')
  await panel.locator('#model').fill('chat-model')
  await panel.locator('#key').fill(KEY)
  await panel.getByRole('button', { name: 'Use these settings' }).click()
  await dismissReadyOffer(page)
  await closeAiDock(page)
}

test('Design: the button follows the provider, and one picture goes in', async ({ page }) => {
  const asked = await mockOpenAi(page)
  await page.goto('/#/new/design')
  const frame = await editor(page, 'design')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  const button = frame.locator('[data-command="panel.elements.Generate a picture"]')
  await expect(button).toBeAttached()
  await expect(button).toBeHidden()
  // a provider that makes no pictures
  await configureProvider(page)
  await expect(button).toBeHidden()
  await useOpenAi(page)
  await expect(button).toBeVisible()

  await button.click()
  const dialog = frame.locator('[data-picture-dialog]')
  await expect(dialog.locator('[data-picture-cost]')).toContainText('OpenAI')
  await dialog.locator('[data-picture-prompt]').fill('a red kite')
  await dialog.locator('[data-picture-shape="square"]').check()
  expect(asked).toEqual([])
  await dialog.locator('[data-picture-generate]').click()
  await expect(dialog).toHaveCount(0)
  // the new picture is selected: its toolbar offers another one in its place
  await expect(frame.locator('[data-command="toolbar.image.Generate a picture"]')).toBeVisible()
  expect(asked).toHaveLength(1)
  expect(asked[0]).toMatchObject({
    path: '/v1/images/generations',
    key: `Bearer ${KEY}`,
    body: { prompt: 'a red kite', n: 1 },
  })
})

test('Design: one of several pictures is chosen, then changed by a description', async ({
  page,
}) => {
  const asked = await mockOpenAi(page)
  await page.goto('/#/new/design')
  const frame = await editor(page, 'design')
  await useOpenAi(page)
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-command="panel.elements.Generate a picture"]').click()
  const dialog = frame.locator('[data-picture-dialog]')
  await dialog.locator('[data-picture-prompt]').fill('a red kite')
  await dialog.locator('[data-picture-count="3"]').check()
  await dialog.locator('[data-picture-generate]').click()
  const choice = dialog.locator('[data-picture-choice] button')
  await expect(choice).toHaveCount(3)
  await expect(choice.first()).toBeFocused()
  await choice.nth(1).click()
  await expect(dialog).toHaveCount(0)

  await frame.locator('[data-command="toolbar.image.Generate a picture"]').click()
  await dialog.locator('[data-picture-change]').check()
  await dialog.locator('[data-picture-prompt]').fill('make it blue')
  expect(asked).toHaveLength(1)
  await dialog.locator('[data-picture-generate]').click()
  await expect(dialog).toHaveCount(0)
  expect(asked.map(({ path, body }) => [path, body.n])).toEqual([
    ['/v1/images/generations', 3],
    ['/v1/images/edits', 1],
  ])
  expect(JSON.stringify(asked[1]!.body.images)).toContain('data:image/png;base64,')
  expect(asked[1]!.body).not.toHaveProperty('mask')
})

test('Image: Generative fill adds its own layer from the selection', async ({ page }) => {
  const asked = await mockOpenAi(page)
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  await expect(root.locator('[data-pe-canvas]')).toBeVisible()
  await useOpenAi(page)
  await root.locator('[data-pe-select-menu]').click()
  await root.locator('[data-command="image.select.select-all"]').click()
  await root.locator('[data-pe-select-menu]').click()
  await root.locator('[data-command="image.select.generative-fill"]').click()
  const dialog = page.locator('[data-picture-dialog]').or(root.locator('[data-picture-dialog]'))
  await dialog.locator('[data-picture-prompt]').fill('a red wall')
  await dialog.locator('[data-picture-generate]').click()
  await expect(dialog).toHaveCount(0)
  await expect(root.locator('.pe-layer-name', { hasText: 'Generative fill' })).toHaveCount(1)
  expect(asked).toHaveLength(1)
  expect(asked[0]!.path).toBe('/v1/images/edits')
  expect(Object.keys(asked[0]!.body)).toEqual(expect.arrayContaining(['images', 'mask']))
})
