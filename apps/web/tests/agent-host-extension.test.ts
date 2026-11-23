// SPDX-License-Identifier: Apache-2.0
// The web's agent host over hop D (docs/spec/ai-acp.md, The page side): the startup
// listener's routing of agent envelopes and the host itself, with a fake extension.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentHost, AgentHostEvent } from '@gladoffice/platform'
import {
  createExtensionAgentHost,
  panelAgentHost,
  panelRuns,
  PROBE_MS,
} from '../src/agent-host-extension'
import {
  extensionSaidReady,
  listenForBridge,
  receiveAgentEnvelopes,
  type ListenerEvent,
} from '../src/page-bridge-listener'

afterEach(() => {
  receiveAgentEnvelopes(undefined)
  vi.useRealTimers()
})

function fakeWindow(origin = 'https://gladoffice.com') {
  const listeners = new Set<(event: ListenerEvent) => void>()
  const win = {
    location: { origin },
    addEventListener: (_type: 'message', listener: (event: ListenerEvent) => void) =>
      void listeners.add(listener),
    postMessage(data: unknown, targetOrigin: string) {
      if (targetOrigin !== origin) return
      const event = { source: win, origin, data: structuredClone(data) }
      queueMicrotask(() => listeners.forEach((listener) => listener(event)))
    },
  }
  return win
}
type Msg = Record<string, unknown> & { type: string }
/** The extension and its connector: answers the page's agent messages as `answer` says. */
function fakeExtension(win: ReturnType<typeof fakeWindow>, answer: (msg: Msg) => Msg[]) {
  const received: Msg[] = []
  win.addEventListener('message', (event) => {
    const data = event.data as { gladofficeBridge?: number; dir?: string; msg?: Msg }
    if (data?.gladofficeBridge !== 1 || data.dir !== 'to-ext' || !data.msg) return
    received.push(data.msg)
    for (const reply of answer(data.msg)) send(reply)
  })
  const send = (msg: Record<string, unknown>) =>
    win.postMessage(
      { gladofficeBridge: 1, dir: 'to-page', msg: { v: 1, ...msg } },
      win.location.origin,
    )
  return { received, send }
}
const connector = (msg: Msg): Msg[] => {
  switch (msg.type) {
    case 'agent_probe':
      return [
        {
          type: 'agent_found',
          id: msg.id,
          enabled: true,
          found: [
            { entry: 'codex', path: '/usr/bin/codex-acp' },
            { entry: 'opencode', path: null },
          ],
          mcp: true,
        },
      ]
    case 'agent_start':
      if (msg.entry === 'opencode')
        return [{ type: 'agent_exit', agent: msg.agent, code: null, reason: 'not-found' }]
      if (msg.entry === 'kimi')
        return [{ type: 'agent_exit', agent: msg.agent, code: null, reason: 'refused' }]
      return [
        {
          type: 'agent_started',
          agent: msg.agent,
          cwd: '/home/u/.gladoffice/agent-work',
          mcp: { name: 'gladoffice', command: '/usr/bin/gladoffice', args: ['mcp'], env: [] },
        },
      ]
    case 'agent_line':
      return [{ type: 'agent_line', agent: msg.agent, line: `echo ${String(msg.line)}` }]
    case 'agent_stop':
      return [{ type: 'agent_exit', agent: msg.agent, code: null, reason: 'stopped' }]
    default:
      return []
  }
}

describe('extension agent host', () => {
  it('page listener hands agent envelopes to the agent host and never loads the bridge for them', async () => {
    const win = fakeWindow()
    const load = vi.fn(async () => () => {})
    listenForBridge(win, load)
    const agentEnvelopes = vi.fn()
    receiveAgentEnvelopes(agentEnvelopes)
    const extension = fakeExtension(win, () => [])
    extension.send({ type: 'ext_ready' })
    await vi.waitFor(() => expect(extensionSaidReady()).toBe(true))
    extension.send({ type: 'agent_found', id: 'p', enabled: false, found: [], mcp: false })
    extension.send({ type: 'agent_line', agent: 'a', line: '{}' })
    await vi.waitFor(() => expect(agentEnvelopes).toHaveBeenCalledTimes(2))
    expect(load).not.toHaveBeenCalled()
    // any other envelope still loads the bridge
    extension.send({ type: 'hello', id: 'h', client: { name: 'x', version: '1' } })
    await vi.waitFor(() => expect(load).toHaveBeenCalledOnce())
  })

  it('extension agent host probes, starts, relays lines and stops over hop D', async () => {
    const win = fakeWindow()
    listenForBridge(win, async () => () => {})
    const extension = fakeExtension(win, connector)
    const host = createExtensionAgentHost(win, receiveAgentEnvelopes)
    expect(await host.probe()).toEqual({
      enabled: true,
      found: [
        { entry: 'codex', path: '/usr/bin/codex-acp' },
        { entry: 'opencode', path: null },
      ],
      mcp: true,
    })
    const events: AgentHostEvent[] = []
    const agent = await host.start('codex', (event) => events.push(event))
    expect(agent.cwd).toBe('/home/u/.gladoffice/agent-work')
    expect(agent.mcp?.command).toBe('/usr/bin/gladoffice')
    agent.send('{"jsonrpc":"2.0"}')
    await vi.waitFor(() =>
      expect(events).toEqual([{ type: 'line', line: 'echo {"jsonrpc":"2.0"}' }]),
    )
    agent.stop()
    await vi.waitFor(() =>
      expect(events.at(-1)).toEqual({ type: 'exit', code: null, reason: 'stopped' }),
    )
    // the page names the agent only; the extension fills its program
    const start = extension.received.find((m) => m.type === 'agent_start')!
    expect(start).toEqual({ v: 1, type: 'agent_start', agent: expect.any(String), entry: 'codex' })
    expect(extension.received.find((m) => m.type === 'agent_probe')).toEqual({
      v: 1,
      type: 'agent_probe',
      id: expect.any(String),
    })
    await expect(host.start('opencode', () => {})).rejects.toThrow('not-found')
    await expect(host.start('kimi', () => {})).rejects.toThrow('refused')
    // the extension's options page, where the user turns agents on
    host.openSettings!()
    await vi.waitFor(() =>
      expect(extension.received.at(-1)).toEqual({ v: 1, type: 'agent_options' }),
    )
  })

  it('a probe the extension does not answer counts as no host', async () => {
    vi.useFakeTimers()
    const win = fakeWindow()
    listenForBridge(win, async () => () => {})
    const host = createExtensionAgentHost(win, receiveAgentEnvelopes)
    const probe = host.probe()
    const failed = expect(probe).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(PROBE_MS + 1)
    await failed
  })

  it("the panel's agent is welcomed only with a live run's token and its run's end is announced", async () => {
    const exits: ((event: AgentHostEvent) => void)[] = []
    let next = 0
    const tokenOf = (n: number) => n.toString(16).padStart(32, '0')
    const inner: AgentHost = {
      probe: async () => ({ enabled: true, found: [], mcp: true }),
      start: async (_entry, onEvent) => {
        exits.push(onEvent)
        const token = tokenOf(++next)
        const env = [
          { name: 'GLADOFFICE_LIVE_CLIENT', value: 'GladOffice AI panel' },
          { name: 'GLADOFFICE_LIVE_TOKEN', value: token },
        ]
        return {
          cwd: '/w',
          mcp: { name: 'gladoffice', command: '/n', args: [], env },
          send() {},
          stop() {},
        }
      },
    }
    const ended: string[] = []
    panelRuns.onEnd((token) => ended.push(token))
    const panel = (token?: string) => ({
      name: 'GladOffice AI panel',
      version: '1',
      ...(token ? { token } : {}),
    })
    const host = panelAgentHost(inner)!
    expect(panelRuns.welcomes(panel(tokenOf(1)))).toBeUndefined()
    const first = await host.start('codex', () => {})
    const second = await host.start('codex', () => {})
    expect(panelRuns.welcomes(panel(tokenOf(1)))).toBe(tokenOf(1))
    expect(panelRuns.welcomes(panel(tokenOf(2)))).toBe(tokenOf(2))
    // the public name alone, another token, or the token under another name: asked as usual
    expect(panelRuns.welcomes(panel())).toBeUndefined()
    expect(panelRuns.welcomes(panel(tokenOf(9)))).toBeUndefined()
    expect(
      panelRuns.welcomes({ name: 'Claude Code', version: '1', token: tokenOf(1) }),
    ).toBeUndefined()
    first.stop()
    first.stop()
    expect(ended).toEqual([tokenOf(1)])
    expect(panelRuns.welcomes(panel(tokenOf(1)))).toBeUndefined()
    expect(panelRuns.welcomes(panel(tokenOf(2)))).toBe(tokenOf(2))
    exits[1]!({ type: 'exit', code: 0, reason: 'exited' })
    second.stop()
    expect(ended).toEqual([tokenOf(1), tokenOf(2)])
    expect(panelRuns.welcomes(panel(tokenOf(2)))).toBeUndefined()
    // a host without an MCP entry gives no token to welcome
    const bare = panelAgentHost({
      ...inner,
      start: async () => ({ cwd: '/w', mcp: null, send() {}, stop() {} }),
    })!
    ;(await bare.start('codex', () => {})).stop()
    expect(ended).toHaveLength(2)
    const failing = panelAgentHost({
      ...inner,
      start: async () => Promise.reject(new Error('failed')),
    })!
    await expect(failing.start('codex', () => {})).rejects.toThrow('failed')
  })
})
