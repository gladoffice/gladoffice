// SPDX-License-Identifier: Apache-2.0
// The agent dock in an SVG tab (docs/spec/svg-editor.md, AI), against a mocked Anthropic
// endpoint: no request leaves the machine.
import { expect, test, type Page } from '@playwright/test'
import { configureProvider, mockMessages, textReply, toolReply } from './agent-helpers'
import { editor, fallbackFileApis, featureSvg, featureSvgOff } from './helpers'

test.skip(!featureSvg, featureSvgOff)

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })
test.setTimeout(120_000)

const dock = (page: Page) => page.locator('#agent-dock')
const composer = (page: Page) => dock(page).getByRole('textbox', { name: 'Your message' })
const transcript = (page: Page) => dock(page).getByRole('log', { name: 'Conversation' })
const changes = (page: Page) => dock(page).getByLabel('Changes', { exact: true })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('the dock is available in an SVG tab once AI is configured', async ({ page }) => {
  const requests = await mockMessages(page, [
    toolReply('svg_apply', {
      ops: [
        { op: 'addEllipse', id: 'sun', name: 'Sun', cx: 400, cy: 200, rx: 60, ry: 60 },
        { op: 'setStyle', ids: ['sun'], fill: '#ffcc00' },
        {
          op: 'setKeys',
          node: 'sun',
          property: 'y',
          keys: [
            { time: 0, value: 200 },
            { time: 1500, value: 120, easing: 'easeInOutQuad' },
          ],
        },
      ],
    }),
    textReply('Added a rising sun.'),
  ])
  await page.getByRole('link', { name: 'New SVG Vector', exact: true }).click()
  const svg = await editor(page, 'svg')
  // no AI control anywhere until a provider is configured
  await expect(page.locator('#agent-dock-button')).toBeHidden()
  await configureProvider(page)
  await page.locator('#agent-dock-button').click()
  await expect(dock(page)).toBeVisible()
  await expect(dock(page)).not.toContainText('not available in this editor')
  await composer(page).fill('Draw a sun that rises.')
  await composer(page).press('Enter')
  await expect(transcript(page)).toContainText('Added a rising sun.')
  // the request carried the svg tools and the drawing's outline
  expect(requests[0]).toContain('svg_apply')
  expect(requests[0]).toContain('artboard')
  await expect(svg.locator('[data-node-id="sun"]').first()).toBeVisible()
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  // one run, one undo step
  await dock(page).getByRole('button', { name: 'Undo run' }).click()
  await expect(changes(page).getByText('Undone', { exact: true }).first()).toBeVisible()
  await expect(svg.locator('[data-node-id="sun"]')).toHaveCount(0)
})
