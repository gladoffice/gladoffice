// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The artboard editors' toasts are the editors' one shared toast (docs/spec/shell.md, One
// editor toast); a failed action's toast in Slides and Design (docs/spec/quality.md, Bug
// reports).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { setEditorErrorHandler } from '@gladoffice/platform/error-report'
import OverlayHost from './OverlayHost.svelte'
import { errorToast, toast } from './overlays.svelte'
import { clearToast, lastToast } from '../../dev/src/toasts'

const apps: ReturnType<typeof mount>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) void unmount(app)
  setEditorErrorHandler(undefined)
  clearToast()
})
const shown = () => document.querySelector<HTMLElement>('.app-toast')
const report = () =>
  [...(shown()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Report on GitHub')

it('artboard toasts go through the shared toast', async () => {
  apps.push(mount(OverlayHost, { target: document.body }))
  const onClick = vi.fn()
  toast('Slides deleted', { action: { label: 'Undo', onClick } })
  // the host loads with the first toast and shows it
  await vi.waitFor(() => expect(shown()).not.toBeNull())
  expect(lastToast()).toEqual({
    text: 'Slides deleted',
    kind: 'info',
    action: { label: 'Undo', onClick },
  })
  expect(shown()?.getAttribute('role')).toBe('status')
  expect(shown()?.textContent).toContain('Slides deleted')
  errorToast('Could not print')
  flushSync()
  expect(shown()?.getAttribute('role')).toBe('alert')
  expect(shown()?.classList.contains('error')).toBe(true)
})

it("a failed action's toast offers Report on GitHub", async () => {
  const handler = vi.fn()
  setEditorErrorHandler(handler)
  apps.push(mount(OverlayHost, { target: document.body }))
  const error = Object.assign(new Error('Font table missing'), {
    stack: 'Error: Font table\n  at p',
  })
  errorToast('Could not print', error)
  await vi.waitFor(() => expect(shown()?.textContent).toContain('Could not print'))
  report()!.click()
  expect(handler).toHaveBeenCalledWith({
    message: 'Font table missing',
    stack: 'Error: Font table\n  at p',
  })
  // a toast without the thrown error reports its message
  errorToast('Could not load template')
  flushSync()
  report()!.click()
  expect(handler).toHaveBeenLastCalledWith({ message: 'Could not load template' })
})

it('without a host to take the report, the toast has no Report button', async () => {
  apps.push(mount(OverlayHost, { target: document.body }))
  errorToast('Could not print', new Error('x'))
  await vi.waitFor(() => expect(shown()?.textContent).toContain('Could not print'))
  expect(report()).toBeUndefined()
})
