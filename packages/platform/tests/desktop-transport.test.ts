// SPDX-License-Identifier: Apache-2.0
// The page's transport to the desktop app (docs/spec/desktop-electron.md, Page transport): a
// fake Electron preload (`gladofficeDesktop`) and a fake Tauri IPC.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentHostEvent } from '../src/types'

type Listener = (payload: unknown) => void
const calls: { command: string; args: unknown; body?: Uint8Array }[] = []
const listeners = new Map<string, Set<Listener>>()
let answer: (command: string, args: unknown) => unknown = () => null
let computePorts = 0
let windowEvents: EventTarget

const emit = (event: string, payload: unknown) =>
  listeners.get(event)?.forEach((listener) => listener(payload))

/** The preload's object, its main process answering `answer` and the compute port `serve`. */
function fakeElectron(serve?: (message: Record<string, unknown>, port: MessagePort) => void) {
  return {
    async invoke(command: string, args?: unknown, body?: Uint8Array) {
      calls.push({ command, args, ...(body ? { body } : {}) })
      try {
        return await answer(command, args)
      } catch (error) {
        // as ipcRenderer.invoke rejects for a handler that threw
        throw new Error(
          `Error invoking remote method 'gladoffice:invoke': Error: ${(error as Error).message}`,
        )
      }
    },
    on(event: string, listener: Listener) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(listener)
      return () => void listeners.get(event)!.delete(listener)
    },
    computePort(nonce: string) {
      computePorts++
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = ({ data }) => serve?.(data as Record<string, unknown>, port1)
      windowEvents.dispatchEvent(new MessageEvent('message', { data: { computePort: nonce }, ports: [port2] }))
    },
  }
}

beforeEach(() => {
  vi.resetModules()
  windowEvents = new EventTarget()
  vi.stubGlobal('addEventListener', windowEvents.addEventListener.bind(windowEvents))
  vi.stubGlobal('removeEventListener', windowEvents.removeEventListener.bind(windowEvents))
})

afterEach(() => {
  for (const key of ['gladofficeDesktop', '__TAURI_INTERNALS__', 'top'])
    delete (globalThis as Record<string, unknown>)[key]
  vi.unstubAllGlobals()
  calls.length = 0
  listeners.clear()
  answer = () => null
  computePorts = 0
})

const inElectron = (serve?: Parameters<typeof fakeElectron>[0]) =>
  ((globalThis as Record<string, unknown>).gladofficeDesktop = fakeElectron(serve))

describe('desktop transport (docs/spec/desktop-electron.md, Page transport)', () => {
  it('Electron: a command goes with its arguments and raw body, and a refusal is the app’s own reason', async () => {
    inElectron()
    const { desktopPlatformOptions, invoke, isDesktopApp, isDesktopFrame } = await import(
      '../src/desktop'
    )
    expect([isDesktopApp(), isDesktopFrame()]).toEqual([true, false])
    expect(desktopPlatformOptions().app).toBe('desktop')
    answer = (command) => {
      if (command === 'write_file') throw new Error('file-in-use: another program has it open')
      return 'ok'
    }
    const body = new Uint8Array([1, 2, 3])
    await expect(invoke('git_changes', { path: '/a.docx' }, body)).resolves.toBe('ok')
    expect(calls).toEqual([{ command: 'git_changes', args: { path: '/a.docx' }, body }])
    await expect(invoke('write_file', { path: '/a.docx' }, body)).rejects.toBe(
      'file-in-use: another program has it open',
    )
  })

  it('Electron: an event’s listener gets its payload', async () => {
    inElectron()
    const { onUpdateStatus } = await import('../src/desktop')
    const heard: unknown[] = []
    await onUpdateStatus((status) => heard.push(status))
    emit('update-status', { state: 'checking' })
    expect(heard).toEqual([{ state: 'checking' }])
  })

  it('Electron: window buttons call the window commands', async () => {
    inElectron()
    answer = (command) => command === 'window_is_maximized'
    const { windowCommand } = await import('../src/desktop')
    await expect(windowCommand<boolean>('is_maximized')).resolves.toBe(true)
    await windowCommand('toggle_maximize')
    expect(calls.map(({ command }) => command)).toEqual([
      'window_is_maximized',
      'window_toggle_maximize',
    ])
  })

  it('Electron: an editor frame reaches the app through the top window', async () => {
    const top = { gladofficeDesktop: fakeElectron() }
    vi.stubGlobal('top', top)
    const { desktopFrameOptions, invoke, isDesktopApp, isDesktopFrame } = await import(
      '../src/desktop'
    )
    expect([isDesktopApp(), isDesktopFrame()]).toEqual([false, true])
    expect(desktopFrameOptions().app).toBe('desktop')
    await invoke('fetch_cancel', { id: 'x' })
    expect(calls).toEqual([{ command: 'fetch_cancel', args: { id: 'x' } }])
  })

  it('Electron: native calls go on the compute port, with a copy of the bytes, and progress comes on it', async () => {
    inElectron((message, port) => {
      if (message.command === 'native_caps')
        return port.postMessage({ id: message.id, result: { version: 1, onnx: null } })
      port.postMessage({ event: 'native-ocr-progress', payload: 0.5 })
      if (message.command === 'native_ocr_recognize') {
        const bytes = message.bytes as Uint8Array
        return port.postMessage({ id: message.id, result: bytes.map((byte) => byte * 2) })
      }
      port.postMessage({ id: message.id, error: 'no such engine' })
    })
    vi.stubGlobal('localStorage', { getItem: () => null })
    const { invokeNative, nativeCaps, onNativeEvent } = await import('../src/native-compute')
    expect(await nativeCaps()).toEqual({ version: 1, onnx: null })
    const progress: unknown[] = []
    await onNativeEvent('native-ocr-progress', (payload) => progress.push(payload))
    const bytes = new Uint8Array([1, 2, 3])
    const out = await invokeNative('native_ocr_recognize', bytes, { lang: 'eng' })
    expect([...out]).toEqual([2, 4, 6])
    // the caller's bytes stay whole for the WASM path
    expect([...bytes]).toEqual([1, 2, 3])
    expect(progress).toEqual([0.5])
    await expect(invokeNative('native_trace_run', bytes)).rejects.toBe('no such engine')
    expect(computePorts).toBe(1)
    expect(calls).toEqual([])
  })

  it('Electron: an agent’s messages come in order, those before agent_start’s answer included, and no other agent’s', async () => {
    inElectron()
    const message = (agent: string, type: string, extra: object) =>
      JSON.stringify({ v: 1, type, agent, ...extra })
    answer = (command) => {
      if (command !== 'agent_start') return null
      // the agent speaks before start answers; another agent speaks too
      emit('agent-message', {
        agent: 'a1',
        index: 1,
        message: message('a1', 'agent_line', { line: 'second' }),
      })
      emit('agent-message', {
        agent: 'a2',
        index: 0,
        message: message('a2', 'agent_line', { line: 'other' }),
      })
      return { agent: 'a1', cwd: '/work', mcp: null }
    }
    const { desktopAgentHost } = await import('../src/desktop-agent-host')
    const events: AgentHostEvent[] = []
    const session = await desktopAgentHost.start('codex', (event) => events.push(event))
    expect(session.cwd).toBe('/work')
    expect(calls[0]).toEqual({ command: 'agent_start', args: { entry: 'codex' } })
    emit('agent-message', {
      agent: 'a1',
      index: 0,
      message: message('a1', 'agent_line', { line: 'first' }),
    })
    emit('agent-message', {
      agent: 'a1',
      index: 2,
      message: message('a1', 'agent_exit', { code: 0, reason: 'exited' }),
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(events).toEqual([
      { type: 'line', line: 'first' },
      { type: 'line', line: 'second' },
      { type: 'exit', code: 0, reason: 'exited' },
    ])
    expect(listeners.get('agent-message')?.size).toBe(0)
  })

  it('Tauri: a raw body sends each argument in a header', async () => {
    const tauriCalls: unknown[][] = []
    ;(globalThis as Record<string, unknown>).__TAURI_INTERNALS__ = {
      invoke: async (...args: unknown[]) => void tauriCalls.push(args),
      transformCallback: () => 1,
    }
    const { invoke, isDesktopApp } = await import('../src/desktop')
    expect(isDesktopApp()).toBe(true)
    const body = new Uint8Array([7])
    await invoke('fetch_send', { request: { id: 'r', url: 'https://a.example/é' } }, body)
    await invoke('bridge_send', undefined, body)
    await invoke('git_log', { path: '/f' })
    expect(tauriCalls).toEqual([
      [
        'fetch_send',
        body,
        {
          headers: {
            request: encodeURIComponent(JSON.stringify({ id: 'r', url: 'https://a.example/é' })),
          },
        },
      ],
      ['bridge_send', body, undefined],
      ['git_log', { path: '/f' }],
    ])
  })
})
