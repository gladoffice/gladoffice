// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// An editor frame takes the focus before it says mounted; the shell hands it over again only
// when the focus is not in that frame (docs/spec/shell.md, Focus).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorToShell } from '../src/protocol'

vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {
    settings: { get: vi.fn(async (_key: string, fallback: unknown) => fallback), set: vi.fn() },
    autosave: {
      put: vi.fn(),
      remove: vi.fn(),
      get: vi.fn(async (): Promise<unknown> => undefined),
      list: vi.fn(async () => []),
    },
    files: { recent: vi.fn(async () => []), get: vi.fn(async () => undefined) },
  },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../src/lib/dialogs.svelte', () => ({ askClose: vi.fn(async () => 'discard') }))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')

beforeEach(async () => {
  vi.resetModules()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

async function mountedFrame(focus: (frame: HTMLIFrameElement) => void): Promise<unknown[]> {
  const { connect } = await import('../src/lib/workspace/editor')
  const tab = workspace.createTab('docs')
  workspace.activate(tab.id)
  const frame = document.body.appendChild(document.createElement('iframe'))
  tab.frame = frame
  connect(tab)
  const sent: unknown[] = []
  tab.send = (message) => void sent.push(message)
  focus(frame)
  const mounted: EditorToShell = { type: 'mounted' }
  tab.channel!.onmessage!(new MessageEvent('message', { data: mounted }))
  return sent
}

it('a frame that says mounted with the focus is not handed it again', async () => {
  const sent = await mountedFrame((frame) => frame.focus())
  expect(sent).not.toContainEqual({ type: 'focus' })
})

it('a focus in an open shell dialog is not handed to the editor', async () => {
  const tab = workspace.createTab('docs')
  const posted: unknown[] = []
  tab.channel = { postMessage: (message: unknown) => void posted.push(message) } as MessagePort
  const dialog = document.body.appendChild(document.createElement('dialog'))
  dialog.open = true
  const ok = dialog.appendChild(document.createElement('button'))
  ok.focus()
  tab.send({ type: 'focus' })
  expect(posted).toEqual([])
  dialog.open = false
  tab.send({ type: 'focus' })
  expect(posted).toEqual([{ type: 'focus' }])
})

it('a save asked for while the editor loads runs once it has mounted, in the front tab only', async () => {
  const { connect } = await import('../src/lib/workspace/editor')
  const load = (save: 'shell' | 'frame') => {
    const tab = workspace.createTab('docs')
    workspace.activate(tab.id)
    tab.frame = document.body.appendChild(document.createElement('iframe'))
    connect(tab)
    const sent: { type: string }[] = []
    tab.send = (message) => void sent.push(message)
    const say = (data: EditorToShell) =>
      tab.channel!.onmessage!(new MessageEvent('message', { data }))
    if (save === 'shell') workspace.requestSave(tab)
    // the key pressed inside the loading editor's frame (a password prompt)
    else say({ type: 'command', command: 'save' })
    return { sent, say }
  }
  for (const save of ['shell', 'frame'] as const) {
    const left = load(save)
    const front = load(save)
    left.say({ type: 'mounted' })
    front.say({ type: 'mounted' })
    await vi.waitFor(() => expect(front.sent.map((m) => m.type)).toContain('serialize'))
    expect(left.sent.map((m) => m.type)).not.toContain('serialize')
  }
})

it('a kept save is dropped when the editor could not open in time', () => {
  vi.useFakeTimers()
  try {
    const tab = workspace.createTab('docs')
    workspace.requestSave(tab, true)
    expect(tab.saveOnMount).toBe(true)
    vi.advanceTimersByTime(15_000)
    expect(tab.failure).toBe(true)
    expect(tab.saveOnMount).toBeUndefined()
    // nor is one asked for on the failure panel
    workspace.requestSave(tab)
    expect(tab.saveOnMount).toBeUndefined()
  } finally {
    vi.useRealTimers()
  }
})

it("a frame taken out of the page while the tab's code loads is sent nothing", async () => {
  const { connect } = await import('../src/lib/workspace/editor')
  const open = () => {
    const tab = workspace.createTab('docs')
    tab.frame = document.body.appendChild(document.createElement('iframe'))
    const post = vi.fn()
    Object.defineProperty(tab.frame.contentWindow!, 'postMessage', { value: post })
    connect(tab)
    return { tab, frame: tab.frame, post }
  }
  const gone = open()
  const kept = open()
  gone.frame.remove()
  // asked for after the other's, so that one has had its answer too
  await vi.waitFor(() => expect(kept.post).toHaveBeenCalled(), { timeout: 10_000 })
  expect(gone.post).not.toHaveBeenCalled()
  // its next load is given a channel
  expect(gone.tab.channel).toBeUndefined()
})

it('a frame that says mounted without the focus is handed it', async () => {
  const sent = await mountedFrame(() => (document.activeElement as HTMLElement | null)?.blur())
  expect(sent).toContainEqual({ type: 'focus' })
})
