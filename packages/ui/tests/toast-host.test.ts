// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The editors' shared toast (docs/spec/architecture.md, React-free subpaths of
// @gladoffice/ui; docs/spec/quality.md, Bug reports).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setEditorErrorHandler } from '@gladoffice/platform/error-report'
import ToastHost from '../src/svelte/ToastHost.svelte'
import { setToastEmitter, showToast, type ToastData } from '../src/toast-bus'

let host: ReturnType<typeof mount> | undefined
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  setEditorErrorHandler(undefined)
  vi.useRealTimers()
  document.body.replaceChildren()
})

const LABEL = 'Report on GitHub'
const button = () => [...document.querySelectorAll('button')].find((b) => b.textContent === LABEL)
const toast = () => document.querySelector<HTMLElement>('.app-toast')
const open = () => {
  host = mount(ToastHost, { target: document.body, props: { copyErrorLabel: LABEL } })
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
  expect(toast()!.getAttribute('role')).toBe('status')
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
