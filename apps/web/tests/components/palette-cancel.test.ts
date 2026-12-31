// SPDX-License-Identifier: Apache-2.0
// Escape and a second Ctrl+K cancel a command palette opening that has not finished
// (docs/spec/shell.md, Command palette).
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'

const deferred = vi.hoisted(() => ({
  release: undefined as (() => void) | undefined,
  pending: Promise.resolve(),
  mounted: Promise.resolve(),
  markMounted: undefined as (() => void) | undefined,
}))

vi.mock('../../src/components/Header.svelte', () => ({ default: () => {} }))
vi.mock('../../src/components/Home.svelte', () => ({ default: () => {} }))
vi.mock('../../src/components/EditorPanel.svelte', () => ({ default: () => {} }))
vi.mock('../../src/components/Notices.svelte', () => ({ default: () => {} }))
vi.mock('../../src/components/DropOverlay.svelte', () => ({ default: () => {} }))
vi.mock('../../src/components/CommandPalette.svelte', async () => {
  await deferred.pending
  const actual = await vi.importActual<{ default: (...args: unknown[]) => unknown }>(
    '../../src/components/CommandPalette.svelte',
  )
  return {
    default(...args: unknown[]) {
      deferred.markMounted?.()
      return actual.default(...args)
    },
  }
})
vi.mock('../../src/lib/workspace.svelte', async () => {
  const shell = await import('./fake-shell.svelte')
  return {
    workspace: shell.workspace,
    ai: shell.ai,
    activeTab: shell.activeTab,
    broadcast: vi.fn(),
    activate: vi.fn(),
    panelOrder: () => [],
    fileMenuState: () => ({ fromTemplate: false, openWith: [] }),
    openFiles: vi.fn(),
    requestSave: vi.fn(),
    fileMenuNew: vi.fn(),
  }
})
vi.mock('../../src/lib/theme.svelte', async () => ({
  theme: (await import('./fake-shell.svelte')).theme,
  toggleTheme: vi.fn(),
}))

import { askConfirm } from '../../src/lib/dialogs.svelte'
import App from '../../src/App.svelte'
import { ui } from '../../src/lib/ui.svelte'

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  ui.paletteOpen = false
  document.body.replaceChildren()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
})

function stubDialog(): void {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true
    },
  })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value() {},
  })
}

async function cancelBeforeLoad(key: KeyboardEventInit) {
  deferred.pending = new Promise<void>((resolve) => {
    deferred.release = resolve
  })
  deferred.mounted = new Promise<void>((resolve) => {
    deferred.markMounted = resolve
  })
  component = mount(App, { target: document.body })
  flushSync()
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  flushSync()
  expect(ui.paletteOpen).toBe(true)
  fireEvent.keyDown(window, key)
  flushSync()
  deferred.release!()
  await deferred.mounted
  flushSync()
  expect(ui.paletteOpen).toBe(false)
  expect(document.querySelector('#command-palette')).toBeNull()
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  flushSync()
  expect(document.querySelector('#command-palette')).not.toBeNull()
  await unmount(component)
  component = undefined
  ui.paletteOpen = false
}

it('Escape and a second Ctrl+K cancel a command palette opening that has not finished', async () => {
  stubDialog()
  await cancelBeforeLoad({ key: 'Escape' })
  await cancelBeforeLoad({ key: 'k', ctrlKey: true })
})

it('the first question opens the shell dialog and closing it answers no', async () => {
  stubDialog()
  component = mount(App, { target: document.body })
  flushSync()
  expect(document.querySelector('#confirm-dialog')).toBeNull()
  const answer = askConfirm({ message: 'Discard changes?', confirm: 'Discard' })
  await vi.waitFor(() =>
    expect(document.querySelector('#confirm-dialog[open] #confirm-message')?.textContent).toContain(
      'Discard changes?',
    ),
  )
  fireEvent(document.querySelector('#confirm-dialog')!, new Event('close'))
  expect(await answer).toBe(false)
})
