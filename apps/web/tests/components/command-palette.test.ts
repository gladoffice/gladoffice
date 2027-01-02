// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'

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

import PaletteHarness from './PaletteHarness.svelte'
import { ui } from '../../src/lib/ui.svelte'
import { install } from '../../src/lib/install.svelte'
import { createTab } from '../../src/lib/workspace.svelte'
import { homeCategories } from '../../src/file-kind'
import { en } from '../../src/i18n/en'
import { setLanguage } from '../../src/i18n/runtime.svelte'
import { rememberSite } from '@gladoffice/platform/known-sites'
import { removeLocalPref } from '@gladoffice/platform/local-pref'

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  await setLanguage('en')
  install.open = false
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
})

function stubDialog(): void {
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
}

it('the command palette offers New for every Home card and New Website opens a website', () => {
  stubDialog()
  component = mount(PaletteHarness, { target: document.body })
  flushSync()
  const view = within(document.body)
  fireEvent.click(view.getByRole('button', { name: 'Open commands' }))
  flushSync()
  const search = view.getByRole('searchbox', { name: 'Type a command' })
  fireEvent.input(search, { target: { value: 'New ' } })
  flushSync()
  const names = view.getAllByRole('option').map((option) => option.textContent?.trim())
  const cards = homeCategories.map(({ id }) => en[`action_${id}` as keyof typeof en])
  expect(names.filter((name) => cards.includes(name as never))).toEqual(cards)
  expect(names).toContain('New Website')
  fireEvent.input(search, { target: { value: 'New Website' } })
  flushSync()
  expect(view.getAllByRole('option')).toHaveLength(1)
  fireEvent.keyDown(search, { key: 'Enter' })
  flushSync()
  expect(createTab).toHaveBeenCalledWith(
    'design',
    undefined,
    undefined,
    true,
    undefined,
    expect.objectContaining({ kind: 'site' }),
  )
})

it('the command palette offers Website content once a website is known', () => {
  stubDialog()
  component = mount(PaletteHarness, { target: document.body })
  flushSync()
  const view = within(document.body)
  const ids = () => {
    fireEvent.click(view.getByRole('button', { name: 'Open commands' }))
    flushSync()
    return view.getAllByRole('option').map((option) => option.id)
  }
  expect(ids()).not.toContain('command-page-content')
  fireEvent.keyDown(view.getByRole('searchbox'), { key: 'Escape' })
  document.querySelector('dialog')!.close()
  flushSync()
  rememberSite({ repository: 'ada/bakery' })
  try {
    const shown = ids()
    expect(shown.indexOf('command-page-content')).toBe(homeCategories.length)
    expect(shown.indexOf('command-page-tools')).toBe(homeCategories.length + 1)
  } finally {
    removeLocalPref('gladoffice.content.sites')
  }
})

it('the command palette offers Tools, Batch convert, every tool and every shortcut', async () => {
  stubDialog()
  component = mount(PaletteHarness, { target: document.body })
  flushSync()
  const view = within(document.body)
  fireEvent.click(view.getByRole('button', { name: 'Open commands' }))
  flushSync()
  await vi.waitFor(() => expect(document.getElementById('command-tool-calculator')).not.toBeNull())
  // right after the New entries (docs/spec/shell.md, Command palette)
  const ids = view.getAllByRole('option').map((option) => option.id)
  expect(ids.slice(homeCategories.length).slice(0, 14)).toEqual(
    [
      ...['page-tools', 'page-convert', 'tool-calculator', 'tool-qr', 'tool-zones', 'tool-timer'],
      ...['tool-dates', 'tool-units', 'tool-text', 'tool-merge-pdf', 'tool-compress-pictures'],
      ...['tool-remove-background', 'tool-picture-text', 'tool-recording-text'],
    ].map((id) => `command-${id}`),
  )
  expect(ids).not.toContain('command-page-viewers')
  const search = view.getByRole('searchbox', { name: 'Type a command' })
  fireEvent.input(search, { target: { value: 'Batch convert' } })
  flushSync()
  expect(view.getAllByRole('option').map((option) => option.textContent?.trim())).toEqual([
    'Batch convert',
  ])
  // an input method's Enter picks its candidate and runs no command; its Escape does not
  // reach the dialog's own close (fireEvent answers false for a prevented key)
  expect(fireEvent.keyDown(search, { key: 'Escape', isComposing: true })).toBe(false)
  expect(fireEvent.keyDown(search, { key: 'Escape' })).toBe(true)
  fireEvent.keyDown(search, { key: 'Enter', isComposing: true })
  fireEvent.keyDown(search, { key: 'Enter', keyCode: 229 })
  flushSync()
  expect(ui.page).toBeUndefined()
  fireEvent.keyDown(search, { key: 'Enter' })
  flushSync()
  expect(ui.page).toBe('convert')
  expect(location.hash).toBe('#/convert')
  ui.page = undefined
  history.replaceState(null, '', '#/home')
})

it('the command palette finds the tools by what people type, best first', async () => {
  stubDialog()
  component = mount(PaletteHarness, { target: document.body })
  flushSync()
  const view = within(document.body)
  fireEvent.click(view.getByRole('button', { name: 'Open commands' }))
  flushSync()
  await vi.waitFor(() => expect(document.getElementById('command-tool-calculator')).not.toBeNull())
  const search = view.getByRole('searchbox', { name: 'Type a command' })
  const found = (value: string) => {
    fireEvent.input(search, { target: { value } })
    flushSync()
    // by selector: a role query over the whole list takes a quarter of a second
    return [...document.querySelectorAll('#command-list [role="option"]')].map((option) =>
      option.id.replace('command-', ''),
    )
  }
  for (const [query, first] of Object.entries({
    stopwatch: 'tool-timer',
    Countdown: 'tool-timer',
    holiday: 'tool-dates',
    // not the 21 entries "Language: …"
    age: 'tool-dates',
    percent: 'tool-calculator',
    loan: 'tool-calculator',
    'world clock': 'tool-zones',
    'word count': 'tool-text',
    'count words': 'tool-text',
    barcode: 'tool-qr',
    fahrenheit: 'tool-units',
    combine: 'tool-merge-pdf',
    shrink: 'tool-compress-pictures',
    transparent: 'tool-remove-background',
    ocr: 'tool-picture-text',
    transcribe: 'tool-recording-text',
    'file converter': 'page-convert',
    // a name goes before search words
    timer: 'tool-timer',
    text: 'tool-text',
  }))
    expect(found(query)[0], query).toBe(first)
  expect(found('scan')).toEqual(expect.arrayContaining(['tool-qr', 'tool-picture-text']))
  // equals stand in the palette's own order
  expect(found('New ').slice(0, homeCategories.length)).toEqual(
    homeCategories.map(({ id }) => `new-${id}`),
  )
  expect(found('zzzz')).toEqual([])
  await setLanguage('de')
  await vi.waitFor(() => expect(found('Stoppuhr')[0]).toBe('tool-timer'))
  await setLanguage('zh')
  await vi.waitFor(() => expect(found('秒表')[0]).toBe('tool-timer'))
})

it('the command palette builds commands when opened and runs the chosen command', () => {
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
  component = mount(PaletteHarness, { target: document.body })
  flushSync()
  const view = within(document.body)
  expect(document.querySelector('#command-palette')).toBeNull()
  fireEvent.click(view.getByRole('button', { name: 'Open commands' }))
  flushSync()
  const search = view.getByRole('searchbox', { name: 'Type a command' })
  fireEvent.input(search, { target: { value: 'Install GladOffice' } })
  flushSync()
  expect(view.getAllByRole('option')).toHaveLength(1)
  fireEvent.keyDown(search, { key: 'Enter' })
  flushSync()
  expect(install.open).toBe(true)
  expect(document.querySelector('#command-palette')).toBeNull()
})
