// SPDX-License-Identifier: Apache-2.0
// A local agent in the desktop app (docs/spec/ai-acp.md, Desktop: Local agents on this
// computer; desktop-electron.md, Tests): turned on in the AI settings, each widening change
// confirmed in the app's own dialog, then the fake ACP agent (e2e/fixtures/acp) answers in
// the AI panel through the addon's agent host, with no extension.
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { chooseProvider, closeAiDock, openAiSettings } from '../web/bar-menu-helpers'
import { dismissReadyOffer } from '../web/agent-helpers'
import { editor, homeCardName, repoRoot } from '../web/helpers'
import { launchApp } from './electron'
import { answerDialogs, dialogsAsked, homeReady, stubDialogs } from './desktop-helpers'

const fakeAgent = join(repoRoot, 'e2e/fixtures/acp/fake-acp-agent.mjs')

test('a local agent turned on in the AI settings answers in the AI panel', async () => {
  test.skip(process.platform === 'win32', 'the command line quotes a POSIX path')
  test.setTimeout(180_000)
  const launched = await launchApp()
  try {
    const { app, page } = launched
    await stubDialogs(app)
    await homeReady(page)
    await page.getByRole('link', { name: homeCardName('New Doc') }).click()
    await editor(page, 'docs')
    await openAiSettings(page)
    const panel = page.locator('#ai-panel')
    await chooseProvider(panel, 'acp')
    const local = panel.locator('#acp-local')
    await expect(local).toBeVisible()
    const status = local.locator('#acp-local-status')

    // Allow (the first button) for each change that widens what can start
    await answerDialogs(app, 0, 0, 0)
    await local.locator('#acp-on').check()
    await local.locator('#acp-understood').check()
    await expect(status).toHaveText('Saved.')
    await local.locator('#acp-allowed input[value="custom"]').check()
    await expect(status).toHaveText('Saved.')
    const line = local.locator('#acp-custom-line')
    await line.fill(`"${process.execPath}" "${fakeAgent}"`)
    await line.dispatchEvent('change')
    await expect(status).toHaveText('Saved.')
    expect((await dialogsAsked(app)).every(({ kind }) => kind === 'message')).toBe(true)

    await expect(panel.locator('#acp-status')).toHaveAttribute('data-status', 'found', {
      timeout: 30_000,
    })
    await panel.getByRole('button', { name: 'Use these settings' }).click()
    await dismissReadyOffer(page)
    await closeAiDock(page)
    await page.locator('#ai-button').click()
    const dock = page.locator('#agent-dock')
    const composer = dock.getByRole('textbox', { name: 'Your message' })
    await composer.fill('say Hello from the local agent.')
    await composer.press('Enter')
    await expect(
      dock.getByRole('log', { name: 'Conversation' }).locator('p', {
        hasText: /^Hello from the local agent\.$/,
      }),
    ).toBeVisible({ timeout: 90_000 })

    // the agent's permission question is asked in the app's own dialog, which answers Reject
    // (an Allow the settings did not take would answer it first)
    await app.evaluate(() => {
      ;(globalThis as { e2eDialogs?: { answers: unknown[] } }).e2eDialogs!.answers.length = 0
    })
    await answerDialogs(app, 2)
    const asked = (await dialogsAsked(app)).length
    await composer.fill('permission Edit the heading')
    await composer.press('Enter')
    await expect(
      dock.getByRole('log', { name: 'Conversation' }).locator('p', { hasText: /^denied$/ }),
    ).toBeVisible({ timeout: 90_000 })
    expect((await dialogsAsked(app)).slice(asked)).toEqual([
      { kind: 'message', buttons: ['Allow', 'Always allow', 'Reject'] },
    ])
    await expect(dock.getByRole('button', { name: 'Allow once' })).toHaveCount(0)
  } finally {
    await launched.close()
  }
})
