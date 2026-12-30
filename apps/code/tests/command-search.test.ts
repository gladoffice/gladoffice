// SPDX-License-Identifier: Apache-2.0
// Search commands in Code & Text (docs/spec/command-search.md): the adapter lists the toolbar,
// the syntax menu and the status bar's pickers, and shows each where it lives.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { type CommandSearchSource } from '@gladoffice/ui/command-search'
import {
  commandlessControls,
  expectRanksFirst,
  type GuardException,
} from '../../../packages/ui/tests/command-guard'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mountEditor } from '../src/index'
import { CODE_SHORTCUT_ROWS, SHOWN } from '../src/shortcut-rows'

// the adapter the editor's quick access loads, kept for the test
let adapter: CommandSearchSource | undefined
vi.mock('../src/command-search', async (original) => {
  const module = await original<typeof import('../src/command-search')>()
  return {
    source: (ctx: Parameters<typeof module.source>[0]) => (adapter = module.source(ctx)),
  }
})

const context = (file: OfficeFile): EditorContext => ({
  file,
  lang: 'en',
  platform: {} as EditorContext['platform'],
  onDirty: vi.fn(),
  onTitle: vi.fn(),
  request: vi.fn(),
  exportFile: vi.fn(async () => true),
})
const markdown: OfficeFile = {
  id: 'f1',
  name: 'notes.md',
  bytes: new TextEncoder().encode('# One\n\ntext\n'),
  mimeType: 'text/markdown',
  lastModified: 1,
}

async function open() {
  adapter = undefined
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, context(markdown))
  flushSync()
  const button = host.querySelector<HTMLButtonElement>('[data-command="quick.search"]')!
  button.click()
  await vi.waitFor(
    () =>
      expect(
        host.querySelector(
          '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
        ),
      ).toBeTruthy(),
    { timeout: 10000 },
  )
  return {
    host,
    handle,
    button,
    field: host.querySelector<HTMLInputElement>(
      '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
    )!,
  }
}

afterEach(() => document.body.replaceChildren())

/** what Run may click (docs/spec/command-search.md, Run), for the owner's review */
const DIRECT: string[] = [
  'shortcuts.list',
  'toolbar.checkSpelling',
  'toolbar.find',
  'toolbar.preview',
  'toolbar.project',
  'toolbar.syntax.batch',
  'toolbar.syntax.c',
  'toolbar.syntax.cpp',
  'toolbar.syntax.csharp',
  'toolbar.syntax.css',
  'toolbar.syntax.dockerfile',
  'toolbar.syntax.go',
  'toolbar.syntax.html',
  'toolbar.syntax.java',
  'toolbar.syntax.javascript',
  'toolbar.syntax.json',
  'toolbar.syntax.kotlin',
  'toolbar.syntax.latex',
  'toolbar.syntax.lua',
  'toolbar.syntax.makefile',
  'toolbar.syntax.markdown',
  'toolbar.syntax.perl',
  'toolbar.syntax.php',
  'toolbar.syntax.plain',
  'toolbar.syntax.powershell',
  'toolbar.syntax.python',
  'toolbar.syntax.r',
  'toolbar.syntax.ruby',
  'toolbar.syntax.rust',
  'toolbar.syntax.sql',
  'toolbar.syntax.swift',
  'toolbar.syntax.typescript',
  'toolbar.syntax.xml',
  'toolbar.syntax.yaml',
  'toolbar.wrap',
]
const CLICKABLE = 'button, a[href], [role^="menuitem"], input[type="checkbox"]'

/** the command ids the editor's English alias file names (read as text: it is not package API) */
const aliasIds = [
  ...readFileSync(
    resolve(process.cwd(), '../../packages/ui/src/command-search/aliases/code/en.ts'),
    'utf8',
  ).matchAll(/^\s*'([^']+)':/gm),
].map((match) => match[1]!)

/** buttons that are deliberately no command, each with its reason */
const GUARD_ALLOW: GuardException[] = []

describe('Code & Text command search', () => {
  it('code: every searchable command can be located in the UI', async () => {
    const { host, handle, field } = await open()
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    // every control of the toolbar and the status bar's pickers carries its command id
    for (const control of host.querySelectorAll('.code-tools button, .code-status-end button'))
      expect(control.getAttribute('data-command'), control.outerHTML).toBeTruthy()
    const commands = await adapter!.commands()
    // docs/spec/command-search.md, Ranking: a well-known command ranks first for its exact name
    expectRanksFirst(commands, 'Wrap lines', 'toolbar.wrap')
    const ids = commands.map((command) => command.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ['toolbar.find', 'toolbar.wrap', 'toolbar.preview']) expect(ids).toContain(id)
    expect(ids).toContain('toolbar.syntax.python')
    expect(ids).toContain('status.encoding')
    for (const command of commands) {
      expect(command.id && command.name, command.id).toBeTruthy()
      if (command.place === 'shortcut' || command.place === 'context') continue
      expect(command.path.length, command.id).toBeGreaterThan(0)
      const element = await adapter!.reveal(command.id)
      expect(element?.isConnected, command.id).toBe(true)
      expect(element?.getAttribute('data-command'), command.id).toBe(command.id)
    }
    // the File menu's rows are the shared code's; the aliases may name them too
    const fileRows = [
      ...host.querySelectorAll<HTMLElement>('.gladoffice-file-menu-panel > [data-command]'),
    ].map((row) => row.dataset.command!)
    expect(fileRows).toContain('file.exportEpub')
    expect(aliasIds.length).toBeGreaterThan(10)
    for (const id of aliasIds) expect([...ids, ...fileRows], id).toContain(id)
    handle.dispose()
  }, 30000)

  it('code: every visible button has a command id', async () => {
    // the guard (docs/spec/command-search.md, Acceptance): a button added without an id fails
    const { host, handle, field } = await open()
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    expect(commandlessControls(host, GUARD_ALLOW)).toEqual([])
    handle.dispose()
  }, 30000)

  it('code: the search lists Wrap lines and Enter shows it without running it', async () => {
    const { host, handle, field } = await open()
    const wrap = host.querySelector<HTMLButtonElement>('[data-command="toolbar.wrap"]')!
    expect(wrap.getAttribute('aria-pressed')).toBe('false')
    field.value = 'soft wrap'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(host.querySelector('.gladoffice-command-search-list')!.textContent).toContain(
      'Wrap lines',
    )
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await vi.waitFor(() => expect(document.activeElement).toBe(wrap))
    expect(wrap.hasAttribute('data-spotlight')).toBe(true)
    expect(wrap.getAttribute('aria-pressed')).toBe('false')
    handle.dispose()
  })

  it('code: the Keyboard shortcuts list’s keys are commands', async () => {
    const { field, handle } = await open()
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    const commands = await adapter!.commands()
    const byId = new Map(commands.map((command) => [command.id, command]))
    expect(byId.get('shortcuts.list')?.name).toBe('Keyboard shortcuts')
    for (const row of CODE_SHORTCUT_ROWS) {
      const command = byId.get(`shortcut.${row.id}`)
      if (SHOWN.has(row.id)) {
        expect(command, row.id).toBeUndefined()
        continue
      }
      expect(command?.place, row.id).toBe('shortcut')
      expect(command?.shortcut, row.id).toBeTruthy()
    }
    expect(byId.get('shortcut.moveLine')).toMatchObject({
      name: 'Move the line up or down',
      shortcut: 'Alt+↑, Alt+↓',
    })
    handle.dispose()
  }, 30000)

  it('code: the commands Run can activate', async () => {
    const { field, handle } = await open()
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    const direct = (await adapter!.commands()).filter((command) => command.direct)
    expect(direct.map((command) => command.id).sort()).toEqual(DIRECT)
    for (const command of direct) {
      const element = await adapter!.reveal(command.id)
      expect(element?.matches(CLICKABLE), command.id).toBe(true)
    }
    handle.dispose()
  }, 30000)
})
