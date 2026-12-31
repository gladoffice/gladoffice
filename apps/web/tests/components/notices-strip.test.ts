// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A notice never lies over an editor's open dialog (docs/spec/shell.md, Notices).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { workspace } from './fake-shell.svelte'

vi.mock('../../src/lib/workspace.svelte', () => import('./fake-shell.svelte'))
vi.mock('../../src/lib/bug-report', () => ({ reportError: vi.fn() }))
vi.mock('../../src/i18n/runtime.svelte', () => ({ t: (key: string) => key }))

const { FakeTab } = await import('./fake-shell.svelte')
const { dismiss, notices, notify } = await import('../../src/lib/notices.svelte')
const { default: Notices } = await import('../../src/components/Notices.svelte')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  notices.splice(0)
  document.body.replaceChildren()
})

it("the notices are a strip while the editor's dialog is open, and go back to the corner after it", async () => {
  document.body.innerHTML =
    '<div class="editor-panel" hidden><iframe class="editor-frame"></iframe></div>' +
    '<div class="editor-panel"><iframe class="editor-frame"></iframe></div>'
  const [behind, front] = [...document.querySelectorAll('iframe')].map((f) => f.contentDocument!)
  workspace.tabs = [new FakeTab('a', 'slides', 's')]
  workspace.active = 'a'
  component = mount(Notices, { target: document.body })
  flushSync()
  const strip = () => document.querySelector('#notices')!.classList.contains('notices-strip')

  // a dialog that is there before the notice
  const dialog = front!.body.appendChild(front!.createElement('dialog'))
  dialog.setAttribute('open', '')
  notify('Exported. Left out: notes', true)
  flushSync()
  expect(strip()).toBe(true)
  dialog.removeAttribute('open')
  await vi.waitFor(() => expect(strip()).toBe(false))

  // one that opens under the notice, and the last notice closed meanwhile
  dialog.setAttribute('open', '')
  await vi.waitFor(() => expect(strip()).toBe(true))
  dismiss(notices[0]!.id)
  flushSync()
  expect(strip()).toBe(false)

  // a dialog of an editor behind counts for nothing
  dialog.remove()
  behind!.body.appendChild(behind!.createElement('dialog')).setAttribute('open', '')
  notify('Saved')
  flushSync()
  expect(strip()).toBe(false)
})
