// SPDX-License-Identifier: Apache-2.0
// The AI panel on a local agent (docs/spec/ai-acp.md): Chromium with the unpacked
// extension, whose native host is the checkout's real `gladoffice bridge-host` (the agent
// host), and the fake ACP agent (e2e/fixtures/acp/fake-acp-agent.mjs) as a custom agent.
// The agent edits the document through the real `gladoffice mcp` live tools.
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openAiSettings } from './bar-menu-helpers'
import { useExtension } from './extension-helpers'
import { editor, repoRoot } from './helpers'

test.skip(
  ({ browserName }) => browserName !== 'chromium' || process.platform === 'win32',
  'Chromium loads unpacked extensions; Windows registers native hosts in the registry',
)

const profiles = useExtension()
const cli = resolve(repoRoot, 'packages/cli/bin/gladoffice')
const fakeAgent = resolve(repoRoot, 'e2e/fixtures/acp/fake-acp-agent.mjs')

/** A Chromium profile whose native host is the real relay, with its own endpoint and data folders. */
async function launchWithConnector(name: string) {
  // the launcher builds the CLI bundle from the checkout when it is missing or stale
  execFileSync(process.execPath, [cli, '--version'], { stdio: 'pipe' })
  const xdg = mkdtempSync(join(profiles.root(), 'xdg-'))
  const home = mkdtempSync(join(profiles.root(), 'home-'))
  return profiles.launch(name, {
    exec: `XDG_RUNTIME_DIR="${xdg}" GLADOFFICE_HOME="${home}" exec "${process.execPath}" "${cli}" bridge-host "$@"`,
  })
}

/** Open a new Docs document and pick the fake agent as the custom local agent. */
async function docsOnLocalAgent(page: Page, baseURL: string) {
  await page.goto(baseURL)
  await page.getByRole('link', { name: 'New Doc', exact: true }).click()
  const docs = await editor(page, 'docs')
  const tabId = (await page
    .locator('.tab[role=tab][aria-selected=true]')
    .getAttribute('id'))!.replace(/^tab-/, '')
  await openAiSettings(page)
  const panel = page.locator('#ai-panel')
  await panel.locator('#provider').selectOption('acp')
  await panel.locator('#acp-agent').selectOption('custom')
  const command = panel.locator('#acp-command')
  await command.fill(`"${process.execPath}" "${fakeAgent}"`)
  await command.dispatchEvent('change')
  // the extension's host looks the program up
  await expect(panel.locator('#acp-status')).toHaveAttribute('data-status', 'found', {
    timeout: 30_000,
  })
  await expect(panel.locator('#acp-status')).toContainText(`Found: ${process.execPath}`)
  await panel.getByRole('button', { name: 'Use these settings' }).click()
  await page.getByRole('button', { name: 'Close AI settings' }).click()
  await page.locator('#agent-dock-button').click()
  const dock = page.locator('#agent-dock')
  return {
    docs,
    tabId,
    dock,
    composer: dock.getByRole('textbox', { name: 'Your message' }),
    conversation: dock.getByRole('log', { name: 'Conversation' }),
  }
}

test('the AI panel runs a local agent through the extension and the agent edits the document', async ({
  baseURL,
}) => {
  test.setTimeout(240_000)
  const context = await launchWithConnector('acp-edit')
  try {
    const page = await context.newPage()
    const { docs, tabId, composer, conversation } = await docsOnLocalAgent(page, baseURL!)
    const insert = {
      tabId,
      tool: 'insert_content',
      input: { html: '<p>Written by the local agent.</p>' },
    }
    await composer.fill(
      ['mcp live_connect {}', `mcp live_tab_execute ${JSON.stringify(insert)}`, 'say Done.'].join(
        '\n',
      ),
    )
    await composer.press('Enter')
    await expect(
      docs.locator('.ProseMirror p', { hasText: 'Written by the local agent.' }),
    ).toBeVisible({ timeout: 90_000 })
    // the run ends with the agent's own answer (the prompt's echo holds "say Done." too)
    await expect(conversation.locator('p', { hasText: /^Done\.$/ })).toBeVisible()
    // the user's Send was the approval: the panel's own MCP server was never asked about
    await expect(page.locator('#bridge-dialog')).toBeHidden()
  } finally {
    await context.close()
  }
})

test("the panel asks for the agent's permission and the user's Deny reaches the agent", async ({
  baseURL,
}) => {
  test.setTimeout(240_000)
  const context = await launchWithConnector('acp-permission')
  try {
    const page = await context.newPage()
    const { dock, composer, conversation } = await docsOnLocalAgent(page, baseURL!)
    await composer.fill('permission Edit the heading')
    await composer.press('Enter')
    await expect(dock.getByText('Allow this action?')).toBeVisible({ timeout: 90_000 })
    await dock.getByRole('button', { name: 'Deny' }).click()
    await expect(conversation).toContainText('denied')
    await expect(dock.getByText('Allow this action?')).toHaveCount(0)
  } finally {
    await context.close()
  }
})
