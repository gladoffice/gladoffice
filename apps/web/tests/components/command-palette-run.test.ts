// SPDX-License-Identifier: Apache-2.0
// Every command of the shell command palette runs the shell action it names
// (docs/spec/shell.md, Command palette): open, save, save as, Home, switch tab, theme,
// the AI button's entry, install or updates, language, and the keyboard choice of a command.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'

const f = vi.hoisted(() => ({
  installEntry: vi.fn(() => true),
  appUpdatesEntry: vi.fn(() => false),
  openInstall: vi.fn(),
  changeLanguage: vi.fn(async () => {}),
  createNew: vi.fn(),
}))
vi.mock('../../src/lib/workspace.svelte', async () => {
  const shell = await import('./fake-shell.svelte')
  return {
    workspace: shell.workspace,
    ai: shell.ai,
    activeTab: shell.activeTab,
    activate: vi.fn(),
    createTab: vi.fn(),
    openFiles: vi.fn(),
    openFilesIn: vi.fn(),
    requestSave: vi.fn(),
  }
})
vi.mock('../../src/lib/theme.svelte', async () => ({
  theme: (await import('./fake-shell.svelte')).theme,
  toggleTheme: vi.fn(),
}))
vi.mock('../../src/lib/new-link.svelte', () => ({ createNew: f.createNew }))
vi.mock('../../src/lib/language-switch', () => ({ changeLanguage: f.changeLanguage }))
vi.mock('../../src/lib/install.svelte', () => ({
  install: { installed: false },
  installEntry: f.installEntry,
  appUpdatesEntry: f.appUpdatesEntry,
  openInstall: f.openInstall,
}))

import { rememberSite } from '@gladoffice/platform/known-sites'
import { removeLocalPref } from '@gladoffice/platform/local-pref'
import PaletteHarness from './PaletteHarness.svelte'
import { ui } from '../../src/lib/ui.svelte'
import { FakeTab, ai, workspace, theme } from './fake-shell.svelte'
import { agentDock } from '../../src/lib/agent-dock.svelte'
import { activate, openFiles, requestSave } from '../../src/lib/workspace.svelte'
import { toggleTheme } from '../../src/lib/theme.svelte'
import { homeCategories } from '../../src/file-kind'

let component: ReturnType<typeof mount> | undefined
let report: FakeTab
let budget: FakeTab

beforeEach(() => {
  vi.clearAllMocks()
  f.installEntry.mockReturnValue(true)
  f.appUpdatesEntry.mockReturnValue(false)
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false
        this.dispatchEvent(new Event('close'))
      },
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value() {},
  })
  report = new FakeTab('report', 'docs', 'a')
  budget = new FakeTab('budget', 'sheets', 'b')
  Object.assign(budget, { title: 'Budget.xlsx' })
  Object.assign(report, { title: 'Report.docx' })
  workspace.tabs = [report, budget]
  workspace.active = 'report'
  theme.effective = 'light'
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  workspace.tabs = []
  workspace.active = 'home'
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
})

/** Open the palette and click the command with this id; the palette closes. */
function run(id: string): void {
  component ??= mount(PaletteHarness, { target: document.body })
  flushSync()
  fireEvent.click(within(document.body).getByRole('button', { name: 'Open commands' }))
  flushSync()
  const option = document.getElementById(`command-${id}`)
  expect(option, id).not.toBeNull()
  fireEvent.click(option!)
  flushSync()
  expect(document.querySelector('#command-palette')).toBeNull()
}

it('palette Open file asks for any supported file', () => {
  run('open')
  expect(openFiles).toHaveBeenCalledTimes(1)
  expect(openFiles).toHaveBeenCalledWith()
})

it('palette Open PDF asks for PDF files only', () => {
  run('open-pdf')
  expect(openFiles).toHaveBeenCalledWith(['.pdf'])
})

it('palette Save and Save As save the active tab, Save As asking where', () => {
  run('save')
  expect(requestSave).toHaveBeenLastCalledWith(report)
  run('save-as')
  expect(requestSave).toHaveBeenLastCalledWith(report, true)
  expect(requestSave).toHaveBeenCalledTimes(2)
})

it('palette offers no Save without a tab in front', () => {
  workspace.active = 'home'
  component = mount(PaletteHarness, { target: document.body })
  flushSync()
  fireEvent.click(within(document.body).getByRole('button', { name: 'Open commands' }))
  flushSync()
  expect(document.getElementById('command-save')).toBeNull()
  expect(document.getElementById('command-save-as')).toBeNull()
})

it('palette Home and Switch to a tab bring that page to the front', () => {
  run('home')
  expect(activate).toHaveBeenLastCalledWith('home')
  run('tab-budget')
  expect(activate).toHaveBeenLastCalledWith('budget')
  expect(document.body.textContent).not.toContain('undefined')
})

it('palette theme names the other theme and switches to it', () => {
  component = mount(PaletteHarness, { target: document.body })
  flushSync()
  fireEvent.click(within(document.body).getByRole('button', { name: 'Open commands' }))
  flushSync()
  expect(document.getElementById('command-theme')!.textContent).toContain('dark')
  fireEvent.click(document.getElementById('command-theme')!)
  flushSync()
  expect(toggleTheme).toHaveBeenCalledTimes(1)
  theme.effective = 'dark'
  fireEvent.click(within(document.body).getByRole('button', { name: 'Open commands' }))
  flushSync()
  expect(document.getElementById('command-theme')!.textContent).toContain('light')
})

it('the palette has one AI entry: it opens and closes the agent dock, with or without a provider', () => {
  for (const available of [false, true]) {
    ai.available = available
    agentDock.open = false
    run('ai')
    expect(agentDock.open).toBe(true)
    run('ai')
    expect(agentDock.open).toBe(false)
  }
  ai.available = true
  // the AI button's entry is the only AI one
  fireEvent.click(within(document.body).getByRole('button', { name: 'Open commands' }))
  flushSync()
  const ids = [...document.querySelectorAll('[role="option"]')].map((option) => option.id)
  expect(ids.filter((id) => /ai|agent/.test(id))).toEqual(['command-ai'])
  expect(document.getElementById('command-ai')!.textContent).toContain('Open AI assistant')
})

it('palette Install opens the install guide, and Updates and storage where the app updates itself', () => {
  run('install')
  expect(f.openInstall).toHaveBeenCalledTimes(1)
  void unmount(component!)
  component = undefined
  document.body.replaceChildren()
  f.installEntry.mockReturnValue(false)
  f.appUpdatesEntry.mockReturnValue(true)
  run('app-updates')
  expect(f.openInstall).toHaveBeenCalledTimes(2)
  expect(document.getElementById('command-install')).toBeNull()
})

it('palette Language switches the interface language', () => {
  run('lang-fr')
  expect(f.changeLanguage).toHaveBeenCalledWith('fr')
  run('lang-zh')
  expect(f.changeLanguage).toHaveBeenLastCalledWith('zh')
})

it('palette arrow keys move the choice and Enter runs the chosen command', () => {
  component = mount(PaletteHarness, { target: document.body })
  flushSync()
  const view = within(document.body)
  fireEvent.click(view.getByRole('button', { name: 'Open commands' }))
  flushSync()
  const search = view.getByRole('searchbox', { name: 'Type a command' })
  // "save" matches Save and Save As, in that order
  fireEvent.input(search, { target: { value: 'save' } })
  flushSync()
  const options = () => view.getAllByRole('option')
  expect(options().map((option) => option.id)).toEqual(['command-save', 'command-save-as'])
  expect(options()[0]!.getAttribute('aria-selected')).toBe('true')
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  flushSync()
  expect(options()[1]!.getAttribute('aria-selected')).toBe('true')
  // ArrowDown wraps to the first, ArrowUp back to the last
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  flushSync()
  expect(options()[0]!.getAttribute('aria-selected')).toBe('true')
  fireEvent.keyDown(search, { key: 'ArrowUp' })
  flushSync()
  expect(search.getAttribute('aria-activedescendant')).toBe('command-save-as')
  fireEvent.keyDown(search, { key: 'Enter' })
  flushSync()
  expect(requestSave).toHaveBeenCalledWith(report, true)
})

it('palette Website content, Tools, Batch convert and a tool leave the editor for their page', async () => {
  rememberSite({ repository: 'ada/bakery' })
  try {
    for (const [command, page, part] of [
      ['page-content', 'content', ''],
      ['page-tools', 'tools', ''],
      ['page-convert', 'convert', ''],
      ['tool-units', 'tools', 'units'],
    ] as const) {
      vi.mocked(activate).mockClear()
      run(command)
      // the page shows only over Home (App.svelte)
      expect(activate).toHaveBeenCalledWith('home', false)
      expect([ui.page, ui.pagePart]).toEqual([page, part])
      // the first opening loads the tools' names
      await vi.dynamicImportSettled()
    }
  } finally {
    removeLocalPref('gladoffice.content.sites')
    ui.page = undefined
  }
})

it('palette New <card> makes a new document of each Home card', async () => {
  for (const category of homeCategories) {
    run(`new-${category.id}`)
    expect(f.createNew).toHaveBeenLastCalledWith(category)
    await unmount(component!)
    component = undefined
    document.body.replaceChildren()
  }
  expect(f.createNew).toHaveBeenCalledTimes(homeCategories.length)
})
