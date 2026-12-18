// SPDX-License-Identifier: Apache-2.0
// Copy prompt end to end with a real AI tool (docs/spec/ai-copy-prompt.md): Slides' Check
// spelling copies a prompt, Claude Code runs it with `gladoffice mcp`, and the open deck
// changes through the live tools (browser-bridge.md). It calls a paid model, so it runs
// only by hand: GLADOFFICE_HARNESS_CHECK=1 (docs/testing/e2e.md, Copy prompt with a real AI tool).
import { expect, test } from '@playwright/test'
import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { dismissReadyOffer } from './agent-helpers'
import { chooseProvider, closeAiDock, openAiSettings } from './bar-menu-helpers'
import { useExtension } from './extension-helpers'
import { editor, fallbackFileApis, repoRoot } from './helpers'
import { copiedText } from './helpers/clipboard'

test.skip(
  ({ browserName }) =>
    !process.env.GLADOFFICE_HARNESS_CHECK ||
    browserName !== 'chromium' ||
    process.platform === 'win32',
  'calls a paid model: run by hand with GLADOFFICE_HARNESS_CHECK=1 (Chromium, Linux or macOS)',
)

const MISSPELT = 'Teh quik brown fox jumps'
const FIXED = 'The quick brown fox jumps'
const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

const profiles = useExtension()

/** `claude -p` with only the GladOffice MCP server, its output once it exits. */
function runClaude(prompt: string, mcpConfig: string, cwd: string) {
  const args = [
    '-p',
    prompt,
    '--model',
    process.env.GLADOFFICE_HARNESS_MODEL ?? 'sonnet',
    '--mcp-config',
    mcpConfig,
    '--strict-mcp-config',
    '--setting-sources',
    '',
    '--no-session-persistence',
    '--allowedTools',
    'mcp__gladoffice',
  ]
  return new Promise<string>((done, fail) => {
    const child = spawn('claude', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d: Buffer) => (out += d))
    child.stderr.on('data', (d: Buffer) => (out += d))
    child.on('error', fail)
    child.on('close', (code) =>
      code === 0 ? done(out) : fail(new Error(`claude exited ${code}: ${out}`)),
    )
  })
}

test('copy prompt: Claude Code runs the copied Check spelling prompt on the open deck', async ({
  baseURL,
}) => {
  test.setTimeout(600_000)
  const cli = resolve(repoRoot, 'packages/cli/bin/gladoffice')
  execFileSync(process.execPath, [cli, '--version'], { stdio: 'pipe' })
  // the relay's endpoint directory, apart from the user's own
  const xdg = join(profiles.root(), 'cli-xdg')
  mkdirSync(xdg, { mode: 0o700 })
  const context = await profiles.launch('harness', {
    exec: `XDG_RUNTIME_DIR="${xdg}" exec "${process.execPath}" "${cli}" bridge-host "$@"`,
  })
  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const page = await context.newPage()
    await fallbackFileApis(page)
    await page.goto(baseURL!)

    await openAiSettings(page)
    const panel = page.locator('#ai-panel')
    await chooseProvider(panel, 'prompt')
    await panel.getByRole('button', { name: 'Use these settings' }).click()
    await dismissReadyOffer(page)
    await closeAiDock(page)

    await page.locator('.create-card.slides').click()
    const slides = await editor(page, 'slides')
    await slides.getByRole('button', { name: 'Text', exact: true }).first().click()
    await slides.getByRole('button', { name: 'Add a heading' }).first().click()
    await page.keyboard.type(MISSPELT)
    // out of the text, then nothing selected: the slide toolbar holds the review menu
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    const heading = slides.locator(`${canvas} [data-el-type="text"]`).last()
    await expect(heading).toContainText(MISSPELT)

    await slides.locator('[data-slide-review]').click({ timeout: 30_000 })
    await slides.locator('[data-check-spelling]').click({ timeout: 30_000 })
    const dialog = page.locator('dialog.copy-prompt')
    await expect(dialog).toContainText('Prompt copied.')
    const prompt = (await copiedText(page))!
    expect(prompt).toContain('live_tab_execute')
    expect(prompt).not.toContain(MISSPELT)
    await page.keyboard.press('Escape')

    const scratch = join(profiles.root(), 'harness')
    mkdirSync(scratch, { recursive: true })
    const mcpConfig = join(scratch, 'mcp.json')
    writeFileSync(
      mcpConfig,
      JSON.stringify({
        mcpServers: {
          gladoffice: {
            command: process.execPath,
            args: [cli, 'mcp'],
            env: { XDG_RUNTIME_DIR: xdg },
          },
        },
      }),
    )
    const run = runClaude(prompt, mcpConfig, scratch)
    let finished = false
    void run.finally(() => (finished = true)).catch(() => {})
    // live_connect asks the user once, in the page
    const allow = page.locator('#bridge-dialog').getByRole('button', { name: 'Allow' })
    while (!finished) {
      if (await allow.isVisible()) await allow.click()
      await page.waitForTimeout(500)
    }
    const output = await run
    const after = await heading.innerText()
    if (process.env.GLADOFFICE_HARNESS_RESULT)
      writeFileSync(
        process.env.GLADOFFICE_HARNESS_RESULT,
        JSON.stringify({ prompt, before: MISSPELT, after, output }, null, 2),
      )
    expect(after).toContain(FIXED)

    // the AI tool's edits are undoable in the editor
    await heading.click()
    await page.keyboard.press('Escape')
    await expect
      .poll(
        async () => {
          await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
          return heading.innerText()
        },
        { timeout: 20_000 },
      )
      .toContain(MISSPELT)
  } finally {
    await context.close()
  }
})
