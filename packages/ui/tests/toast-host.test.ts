// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The editors' shared toast (docs/spec/architecture.md, React-free subpaths of
// @gladoffice/ui; docs/spec/quality.md, Bug reports).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  canCopyEditorError,
  copyEditorError,
  setEditorErrorHandler,
} from '@gladoffice/platform/error-report'
import ToastHost from '../src/svelte/ToastHost.svelte'
import { setToastEmitter, showToast, type ToastData } from '../src/toast-bus'
import './setup-popover'

let host: ReturnType<typeof mount> | undefined
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  setEditorErrorHandler(undefined)
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const LABEL = 'Report on GitHub'
const button = () => [...document.querySelectorAll('button')].find((b) => b.textContent === LABEL)
const toast = () => document.querySelector<HTMLElement>('.app-toast')
const open = () => {
  host = mount(ToastHost, {
    target: document.body,
    props: { copyError: { label: LABEL, can: canCopyEditorError, copy: copyEditorError } },
  })
  flushSync()
}

it('showToast reaches the registered emitter, defaults to success and keeps the error', () => {
  const seen: ToastData[] = []
  setToastEmitter((t) => seen.push(t))
  showToast('Saved')
  showToast('Heads up', 'info')
  const error = new Error('x')
  showToast('Failed', 'error', error)
  setToastEmitter(null)
  showToast('dropped')
  expect(seen).toEqual([
    { text: 'Saved', kind: 'success' },
    { text: 'Heads up', kind: 'info' },
    { text: 'Failed', kind: 'error', error },
  ])
})

it('an editor error toast offers Report on GitHub', () => {
  const handler = vi.fn()
  setEditorErrorHandler(handler)
  open()
  showToast('Saved', 'success')
  flushSync()
  expect(toast()!.classList.contains('success')).toBe(true)
  expect(button()).toBeUndefined()

  const error = Object.assign(new Error('Compare failed: bad zip'), {
    stack: 'Error: bad zip\n    at compare (docs.js:3:4)',
  })
  showToast('Compare failed: bad zip', 'error', error)
  flushSync()
  button()!.click()
  expect(handler).toHaveBeenCalledWith({
    message: 'Compare failed: bad zip',
    stack: 'Error: bad zip\n    at compare (docs.js:3:4)',
  })
  // a toast with only its text reports the text
  showToast('The file could not be opened', 'error')
  flushSync()
  button()!.click()
  expect(handler).toHaveBeenLastCalledWith({ message: 'The file could not be opened' })
})

it('a toast whose Undo would take back a later change goes at once, and its button does nothing', async () => {
  const { edits } = await import('./toast-edits.svelte')
  open()
  const onClick = vi.fn()
  showToast('Page deleted', 'info', undefined, {
    action: { label: 'Undo', onClick },
    stale: () => edits.count > 0,
  })
  flushSync()
  const undo = document.querySelector<HTMLButtonElement>('.app-toast-action')!
  edits.count++
  flushSync()
  undo.click()
  expect(onClick).not.toHaveBeenCalled()
  vi.advanceTimersByTime(200)
  flushSync()
  expect(toast()).toBeNull()
})

it('without a host to take the report, an error toast has no button', () => {
  open()
  showToast('Print failed', 'error')
  flushSync()
  expect(toast()!.textContent).toContain('Print failed')
  expect(button()).toBeUndefined()
})

it('a toast stays 2 s for success, 4 s for info and errors, 8 s for a reportable error', () => {
  open()
  const shownFor = (kind: ToastData['kind']): number => {
    showToast(kind, kind)
    flushSync()
    let ms = 0
    while (toast()) {
      vi.advanceTimersByTime(100)
      flushSync()
      ms += 100
    }
    return ms
  }
  // the node stays 200 ms past the hide for the fade-out
  expect(shownFor('success')).toBe(2200)
  expect(shownFor('info')).toBe(4200)
  expect(shownFor('error')).toBe(4200)
  setEditorErrorHandler(() => {})
  expect(shownFor('error')).toBe(8200)
})

it('an info toast shows the notice icon and its own class', () => {
  open()
  showToast('Only part of this file was opened', 'info')
  flushSync()
  expect(toast()!.classList.contains('info')).toBe(true)
  expect(toast()!.querySelector('path')!.getAttribute('d')).toBe('M12 7.5v5.3M12 16.4v.1')
})

it('a long toast wraps and stays inside the window', () => {
  // docs/spec/shell.md, Notices › Editor toasts wrap: nowrap cut it off at 390 px
  const source = readFileSync(resolve(__dirname, '../src/svelte/ToastHost.svelte'), 'utf8')
  const rule = source.match(/\n {2}\.app-toast \{([^}]*)\}/)?.[1] ?? ''
  expect(rule).not.toContain('nowrap')
  expect(rule).not.toContain('text-overflow')
  // as wide as its text, never wider than the window less 16 px a side
  expect(rule).toContain('width: max-content')
  expect(rule).toMatch(/max-width: min\(calc\(100vw - 32px\), \d+px\)/)
})

// docs/spec/shell.md, Notices › One editor toast
it('an error toast is an alert and the others are a status', () => {
  open()
  for (const [kind, role] of [
    ['success', 'status'],
    ['info', 'status'],
    ['error', 'alert'],
  ] as const) {
    showToast(kind, kind)
    flushSync()
    expect(toast()!.getAttribute('role')).toBe(role)
  }
})

it('a toast shows in the top layer', () => {
  // a manual popover, so it shows over an open modal dialog (quality.md, Web platform)
  const shown = vi.spyOn(HTMLElement.prototype, 'showPopover')
  open()
  showToast('Exported', 'info')
  flushSync()
  expect(toast()!.getAttribute('popover')).toBe('manual')
  expect(shown.mock.contexts).toContain(toast())
  shown.mockRestore()
})

it('a toast over a modal dialog sits inside it, so its button works, and outlives it', async () => {
  // everything outside an open modal dialog is inert, the top layer included
  open()
  const dialog = document.body.appendChild(document.createElement('dialog'))
  const inner = document.body.appendChild(document.createElement('dialog'))
  dialog.showModal()
  inner.showModal()
  showToast('Slides deleted', 'info', undefined, { action: { label: 'Undo', onClick: () => {} } })
  flushSync()
  expect(toast()!.parentElement).toBe(inner)
  // closed by its opener, or taken off the page: the toast moves to the dialog below, then out
  inner.close()
  await vi.waitFor(() => expect(toast()!.parentElement).toBe(dialog))
  dialog.remove()
  await vi.waitFor(() => expect(toast()!.parentElement).toBe(document.body))
  vi.advanceTimersByTime(5200)
  flushSync()
  expect(toast()).toBeNull()
})

it('an error toast that moves out of a closed dialog is not announced again, and the next one is', async () => {
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run))
  const paint = () => {
    for (let run = frames.shift(); run; run = frames.shift()) run(0)
    flushSync()
  }
  open()
  const dialog = document.body.appendChild(document.createElement('dialog'))
  dialog.showModal()
  showToast('Export failed', 'error')
  flushSync()
  const first = toast()!
  // the dialog goes before the toast was painted: nobody heard it yet
  dialog.close()
  await vi.waitFor(() => expect(first.parentElement).toBe(document.body))
  expect(first.getAttribute('role')).toBe('alert')
  paint()
  dialog.showModal()
  await vi.waitFor(() => expect(first.parentElement).toBe(dialog))
  expect(first.hasAttribute('role')).toBe(false)
  expect(first.textContent).toContain('Export failed')

  showToast('Export failed again', 'error')
  flushSync()
  expect(document.querySelectorAll('.app-toast')).toHaveLength(1)
  expect(toast()).not.toBe(first)
  expect(toast()!.getAttribute('role')).toBe('alert')
  expect(toast()!.parentElement).toBe(dialog)
})

it('an error toast that moves while it fades out is not announced again', async () => {
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => (run(0), 0))
  open()
  const dialog = document.body.appendChild(document.createElement('dialog'))
  dialog.showModal()
  showToast('Export failed', 'error')
  flushSync()
  vi.advanceTimersByTime(4000)
  flushSync()
  expect(toast()!.classList).not.toContain('show')
  dialog.close()
  // the observer's turn only: `waitFor` would run the clock to the end of the fade
  await Promise.resolve()
  expect(toast()!.parentElement).toBe(document.body)
  expect(toast()!.hasAttribute('role')).toBe(false)
})

it('a toast waits while the keyboard focus is on it, then gives the focus back', () => {
  open()
  const before = document.body.appendChild(document.createElement('input'))
  before.focus()
  const run = vi.fn()
  showToast('Slides deleted', 'info', undefined, { action: { label: 'Undo', onClick: run } })
  flushSync()
  const wait = (ms: number) => {
    vi.advanceTimersByTime(ms)
    flushSync()
  }
  const undo = toast()!.querySelector('button')!
  undo.focus()
  wait(20_000)
  expect(toast()).not.toBeNull()
  // the button goes away with the toast: the focus goes back where it was
  undo.click()
  expect(run).toHaveBeenCalledOnce()
  expect(document.activeElement).toBe(before)
  wait(300)
  expect(toast()).toBeNull()
  // left alone, it goes
  showToast('Slides deleted', 'info', undefined, { action: { label: 'Undo', onClick: run } })
  flushSync()
  toast()!.querySelector('button')!.focus()
  wait(20_000)
  expect(toast()).not.toBeNull()
  before.focus()
  wait(1300)
  expect(toast()).toBeNull()
})

it('a toast waits under a mouse, not after a tap, which a touch browser keeps as :hover', () => {
  open()
  const matches = HTMLElement.prototype.matches
  vi.spyOn(HTMLElement.prototype, 'matches').mockImplementation(function (
    this: HTMLElement,
    selector: string,
  ) {
    return selector === ':hover' || matches.call(this, selector)
  })
  for (const mouse of [true, false]) {
    vi.stubGlobal('matchMedia', () => ({ matches: mouse }))
    showToast('Slides deleted', 'info')
    flushSync()
    vi.advanceTimersByTime(20_000)
    flushSync()
    expect(toast() !== null).toBe(mouse)
  }
})

it("a toast's action button runs its action and closes the toast", () => {
  open()
  const run = vi.fn()
  showToast('Slides deleted', 'info', undefined, { action: { label: 'Undo', onClick: run } })
  flushSync()
  const undo = [...toast()!.querySelectorAll('button')].find((b) => b.textContent === 'Undo')!
  // the toast takes the pointer only for its button
  expect(toast()!.classList.contains('has-action')).toBe(true)
  undo.click()
  flushSync()
  expect(run).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(300)
  flushSync()
  expect(toast()).toBeNull()
})

it('a toast with an action stays 5 s; a caller may ask for longer', () => {
  open()
  const shownFor = (more: Parameters<typeof showToast>[3]): number => {
    showToast('x', 'info', undefined, more)
    flushSync()
    let ms = 0
    while (toast()) {
      vi.advanceTimersByTime(100)
      flushSync()
      ms += 100
    }
    return ms
  }
  expect(shownFor({ action: { label: 'Undo', onClick: () => {} } })).toBe(5200)
  expect(shownFor({ duration: 8000 })).toBe(8200)
})

it('notices raised together are one toast, one per line', () => {
  const source = readFileSync(resolve(__dirname, '../src/svelte/ToastHost.svelte'), 'utf8')
  const rule = source.match(/\n {2}\.app-toast-text \{([^}]*)\}/)?.[1] ?? ''
  expect(rule).toContain('white-space: pre-line')
  open()
  showToast(['Clip paths are left out', 'Text is drawn in Helvetica'].join('\n'), 'info')
  flushSync()
  expect(toast()!.querySelector('.app-toast-text')!.textContent).toBe(
    'Clip paths are left out\nText is drawn in Helvetica',
  )
})

it('without a Copy error label, an error toast has no report button', () => {
  setEditorErrorHandler(() => {})
  host = mount(ToastHost, { target: document.body, props: {} })
  flushSync()
  showToast('Could not import', 'error')
  flushSync()
  expect(toast()!.querySelector('button')).toBeNull()
})

// docs/spec/shell.md, One editor toast: the host is no part of an editor's first open
it('the first toast loads the host, which then shows it', async () => {
  const { lazyToastHost } = await import('../src/svelte/lazy-part.svelte')
  const { setToastLoader } = await import('../src/toast-bus')
  const host = lazyToastHost()
  expect(host.component).toBeUndefined()
  showToast('Saved')
  await vi.waitFor(() => expect(host.component).toBeDefined())
  // the host mounts and shows the toast that loaded it
  const mounted = mount(host.component!, { target: document.body, props: {} })
  flushSync()
  expect(toast()!.textContent).toContain('Saved')
  await unmount(mounted)
  setToastLoader(null)
})

// a notice raised before the editor mounts (a template's pictures that did not download,
// docs/spec/quality.md, Bad networks) waits for the host instead of being lost
it('a toast sent before the editor registers its host shows once the host loads', async () => {
  const { lazyToastHost } = await import('../src/svelte/lazy-part.svelte')
  const { setToastLoader } = await import('../src/toast-bus')
  setToastLoader(null)
  showToast('Images that could not be downloaded: 1.', 'info')
  const host = lazyToastHost()
  await vi.waitFor(() => expect(host.component).toBeDefined())
  const mounted = mount(host.component!, { target: document.body, props: {} })
  flushSync()
  expect(toast()!.textContent).toContain('Images that could not be downloaded: 1.')
  await unmount(mounted)
  setToastLoader(null)
})
