// SPDX-License-Identifier: Apache-2.0
// The AI panel on a local agent (docs/spec/ai-acp.md): Chromium with the unpacked
// extension, whose native host is the checkout's real `gladoffice bridge-host` (the agent
// host), and the fake ACP agent (e2e/fixtures/acp/fake-acp-agent.mjs) as the custom agent,
// turned on and ticked on the extension's options page. The agent edits the document
// through the real `gladoffice mcp` live tools.
import { CHROME_DEV_EXTENSION_ID } from '@gladoffice/bridge-protocol'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chooseProvider, closeAiDock, openAiSettings } from './bar-menu-helpers'
import { dismissReadyOffer } from './agent-helpers'
import { useExtension } from './extension-helpers'
import { editor, homeCardName, repoRoot } from './helpers'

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
  // inside the profiles' folder, which useExtension removes after the file
  const xdg = join(profiles.root(), `${name}-xdg`)
  const home = join(profiles.root(), `${name}-home`)
  for (const dir of [xdg, home]) mkdirSync(dir, { mode: 0o700 })
  return profiles.launch(name, {
    exec: `XDG_RUNTIME_DIR="${xdg}" GLADOFFICE_HOME="${home}" exec "${process.execPath}" "${cli}" bridge-host "$@"`,
  })
}

const OPTIONS_URL = `chrome-extension://${CHROME_DEV_EXTENSION_ID}/options.html`

/** On the extension's options page: local agents on, the fake agent as the custom one. */
async function turnAgentsOn(context: BrowserContext, agents: string[] = ['custom']) {
  const options = await context.newPage()
  await options.goto(OPTIONS_URL)
  await options.locator('#agents-on').check()
  // the notice first; on only after "I understand"
  await expect(options.locator('#notice')).toBeVisible()
  await expect(options.locator('#notice')).toContainText('You must trust gladoffice.com')
  await options.locator('#understood').check()
  for (const agent of agents) await options.locator(`#agents input[value="${agent}"]`).check()
  const line = options.locator('#custom-command')
  await line.fill(`"${process.execPath}" "${fakeAgent}"`)
  await line.dispatchEvent('change')
  await expect(options.locator('#saved')).toHaveText(
    'Saved. GladOffice can start the ticked agents.',
  )
  await options.close()
}

/** The local agent settings of the AI dialog, with the provider set to the local agent. */
async function localAgentSettings(page: Page) {
  await openAiSettings(page)
  const panel = page.locator('#ai-panel')
  await chooseProvider(panel, 'acp')
  return panel
}

/** Open a new Docs document and pick the custom local agent the extension allows. */
async function docsOnLocalAgent(page: Page, baseURL: string) {
  await page.goto(baseURL)
  await page.getByRole('link', { name: homeCardName('New Doc') }).click()
  const docs = await editor(page, 'docs')
  const tabId = (await page
    .locator('.tab[role=tab][aria-selected=true]')
    .getAttribute('id'))!.replace(/^tab-/, '')
  const panel = await localAgentSettings(page)
  // the extension's host looks the ticked agent's program up
  await expect(panel.locator('#acp-status')).toHaveAttribute('data-status', 'found', {
    timeout: 30_000,
  })
  await expect(panel.locator('#acp-agent')).toHaveAttribute('value', 'custom')
  await expect(panel.locator('#acp-status')).toContainText(`Found: ${process.execPath}`)
  await panel.getByRole('button', { name: 'Use these settings' }).click()
  await dismissReadyOffer(page)
  await closeAiDock(page)
  await page.locator('#ai-button').click()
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
    await turnAgentsOn(context)
    const page = await context.newPage()
    const { docs, tabId, composer, conversation } = await docsOnLocalAgent(page, baseURL!)
    const insert = {
      tabId,
      tool: 'insert_content',
      input: { html: '<p>Written by the local agent.</p>' },
    }
    await composer.fill(
      [
        'mcp live_connect {}',
        // an AI looks at a document before it edits it (docs/spec/agent-rpc.md, Places)
        `mcp live_tab_inspect ${JSON.stringify({ tabId })}`,
        `mcp live_tab_execute ${JSON.stringify(insert)}`,
        'say Done.',
      ].join('\n'),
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
    await turnAgentsOn(context)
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

/**
 * Post agent messages to the extension as page script could (hop D), and collect the
 * extension's answers for those agents: `expected` of them, or more.
 */
async function postAgentMessages(
  page: Page,
  messages: Record<string, unknown>[],
  expected: number,
) {
  return page.evaluate(
    async ({ list, expected }) => {
      const answers: Record<string, unknown>[] = []
      const ids = new Set(list.map((m) => m.agent))
      window.addEventListener('message', (event) => {
        const data = event.data as {
          gladofficeBridge?: number
          dir?: string
          msg?: { agent?: string }
        }
        if (data?.gladofficeBridge === 1 && data.dir === 'to-page' && ids.has(data.msg?.agent))
          answers.push(data.msg as Record<string, unknown>)
      })
      for (const msg of list)
        window.postMessage(
          { gladofficeBridge: 1, dir: 'to-ext', msg: { v: 1, ...msg } },
          location.origin,
        )
      const until = Date.now() + 60_000
      const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
      // the refusals (the extension's service worker may still have to start), then 3 s for an
      // answer that must not come
      while (answers.length < expected && Date.now() < until) await wait(100)
      await wait(3000)
      return answers
    },
    { list: messages, expected },
  )
}

test('with local agents off the extension refuses every agent and the settings say where to turn them on', async ({
  baseURL,
}) => {
  test.slow()
  const context = await launchWithConnector('acp-off')
  try {
    const page = await context.newPage()
    await page.goto(baseURL!)
    const panel = await localAgentSettings(page)
    const status = panel.locator('#acp-status')
    await expect(status).toHaveAttribute('data-status', 'off', { timeout: 30_000 })
    await expect(status).toContainText('Turn this on in the GladOffice extension settings.')
    await expect(panel.locator('#acp-agent-label')).toBeHidden()
    // the button opens the extension's options page
    const opened = context.waitForEvent('page')
    await status.getByRole('button', { name: 'Open extension settings' }).click()
    const options = await opened
    await expect(options).toHaveURL(OPTIONS_URL)
    await expect(options.locator('#agents-on')).not.toBeChecked()
    await options.close()

    // page script cannot start anything: not the custom agent, not a program of its own
    const marker = join(profiles.root(), 'acp-off-ran')
    const touch = ['-e', `require('fs').writeFileSync(${JSON.stringify(marker)}, '')`]
    const answers = await postAgentMessages(
      page,
      [
        { type: 'agent_start', agent: 'off-custom', entry: 'custom' },
        {
          type: 'agent_start',
          agent: 'off-run',
          entry: 'custom',
          run: { command: process.execPath, args: touch },
        },
        { type: 'agent_start', agent: 'off-old', command: process.execPath, args: touch },
      ],
      2,
    )
    expect(answers).toEqual([
      { v: 1, type: 'agent_exit', agent: 'off-custom', code: null, reason: 'refused' },
      { v: 1, type: 'agent_exit', agent: 'off-run', code: null, reason: 'refused' },
    ])
    expect(existsSync(marker)).toBe(false)
  } finally {
    await context.close()
  }
})

test('the extension refuses an agent that is not ticked and a program sent by the page', async ({
  baseURL,
}) => {
  test.slow()
  const context = await launchWithConnector('acp-ticked')
  try {
    await turnAgentsOn(context)
    const page = await context.newPage()
    await page.goto(baseURL!)
    const panel = await localAgentSettings(page)
    await expect(panel.locator('#acp-status')).toHaveAttribute('data-status', 'found', {
      timeout: 30_000,
    })
    // only the ticked agent is offered
    // (the shared Select: its rows show while its list is open)
    await panel.locator('#acp-agent').click()
    await expect(panel.locator('[role="option"]')).toHaveText(['Custom agent'])
    await panel.locator('#acp-agent').click()
    const marker = join(profiles.root(), 'acp-ticked-ran')
    const touch = ['-e', `require('fs').writeFileSync(${JSON.stringify(marker)}, '')`]
    const answers = await postAgentMessages(
      page,
      [
        { type: 'agent_start', agent: 'not-ticked', entry: 'opencode' },
        {
          type: 'agent_start',
          agent: 'own-run',
          entry: 'custom',
          run: { command: process.execPath, args: touch },
        },
        { type: 'agent_start', agent: 'old-form', command: process.execPath, args: touch },
      ],
      2,
    )
    expect(answers).toEqual([
      { v: 1, type: 'agent_exit', agent: 'not-ticked', code: null, reason: 'refused' },
      { v: 1, type: 'agent_exit', agent: 'own-run', code: null, reason: 'refused' },
    ])
    expect(existsSync(marker)).toBe(false)
  } finally {
    await context.close()
  }
})
