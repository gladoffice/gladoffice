// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shell's keys pressed inside an editor frame (docs/spec/shell.md, Keyboard shortcuts):
// Ctrl/⌘+S, +Shift+S and +O go to the shell at once; +K, +N (app only) and +P only when
// the editor did not take the key itself; +P prints in the frame, never the shell.
import { MessageChannel } from 'node:worker_threads'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'

const f = vi.hoisted(() => ({ app: undefined as string | undefined }))
vi.mock('@gladoffice/platform', async (original) => {
  const module = await original<typeof import('@gladoffice/platform')>()
  return {
    ...module,
    platform: new Proxy(module.platform, {
      get: (target, key) => (key === 'app' ? f.app : Reflect.get(target, key)),
    }),
  }
})
vi.mock('@gladoffice/docs/src/web/index.ts', () => ({
  mountEditor: async () => ({ save: vi.fn(), dispose: vi.fn() }),
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

const channel = new MessageChannel()
const messages: Record<string, unknown>[] = []
const commands = () => messages.filter((m) => m.type === 'command').map((m) => m.command)
const print = vi.fn()

beforeAll(async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal('print', print)
  document.body.innerHTML = '<div id="editor-root"></div>'
  channel.port1.on('message', (value) => messages.push(value))
  await import('../src/editor-runtime')
  window.dispatchEvent(
    new MessageEvent('message', {
      origin: location.origin,
      source: window.parent,
      ports: [channel.port2 as unknown as MessagePort],
      data: {
        type: 'initialize',
        kind: 'docs',
        theme: 'light',
        lang: 'en',
        ai: false,
        agentSessionId: 's',
      },
    }),
  )
  await vi.waitFor(() => expect(messages.some((m) => m.type === 'mounted')).toBe(true))
})
afterAll(() => {
  channel.port1.close()
  channel.port2.close()
  vi.unstubAllGlobals()
})
beforeEach(() => {
  messages.length = 0
  print.mockClear()
  f.app = undefined
})

/** press a key on an element inside the frame, as the editor would receive it */
function press(key: string, init: KeyboardEventInit = {}, handledByEditor = false): KeyboardEvent {
  const target = document.getElementById('editor-root')!
  const event = new KeyboardEvent('keydown', {
    key,
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
    ...init,
  })
  if (handledByEditor) target.addEventListener('keydown', (e) => e.preventDefault(), { once: true })
  target.dispatchEvent(event)
  return event
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

it('Ctrl+S, Ctrl+Shift+S and Ctrl+O in a frame ask the shell to save, save as and open', async () => {
  expect(press('s').defaultPrevented).toBe(true)
  press('S', { shiftKey: true })
  press('o', { ctrlKey: false, metaKey: true })
  await vi.waitFor(() => expect(commands()).toEqual(['save', 'save-as', 'open']))
})

it('the same keys work in a frame on a layout without Latin letters', async () => {
  expect(press('ы', { code: 'KeyS' }).defaultPrevented).toBe(true)
  press('Ы', { code: 'KeyS', shiftKey: true })
  press('щ', { code: 'KeyO' })
  await vi.waitFor(() => expect(commands()).toEqual(['save', 'save-as', 'open']))
  press('з', { code: 'KeyP' })
  expect(print).toHaveBeenCalledTimes(1)
})

it('Ctrl+K in a frame opens the shell palette unless the editor took the key', async () => {
  press('k', {}, true)
  await settle()
  expect(commands()).toEqual([])
  press('k')
  await vi.waitFor(() => expect(commands()).toEqual(['palette']))
})

it('Ctrl+N in a frame asks the shell for New only in the app, and not when the editor took it', async () => {
  press('n')
  await settle()
  expect(commands()).toEqual([])
  f.app = 'desktop'
  press('n', {}, true)
  await settle()
  expect(commands()).toEqual([])
  press('n')
  await vi.waitFor(() => expect(commands()).toEqual(['new']))
})

it('Ctrl+P of an input method that is composing prints nothing', () => {
  expect(press('p', { ctrlKey: true, isComposing: true }).defaultPrevented).toBe(true)
  expect(print).not.toHaveBeenCalled()
})

it('Ctrl+P in a frame prints the frame, or hands over to the editor’s own print', async () => {
  press('p')
  expect(print).toHaveBeenCalledTimes(1)
  const own = (event: Event) => event.preventDefault()
  window.addEventListener('gladoffice-print-request', own)
  press('p')
  window.removeEventListener('gladoffice-print-request', own)
  expect(print).toHaveBeenCalledTimes(1)
  // the editor's own Ctrl+P (Code's quick open) wins
  press('p', {}, true)
  expect(print).toHaveBeenCalledTimes(1)
  await settle()
  expect(commands()).toEqual([])
})
