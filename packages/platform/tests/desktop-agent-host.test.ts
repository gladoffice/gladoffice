// SPDX-License-Identifier: Apache-2.0
// The desktop app's agent host over a fake `__TAURI_INTERNALS__` (docs/spec/ai-acp.md,
// Agent host messages): the `agent_*` commands and the channel each agent talks on.
import { afterEach, describe, expect, it } from 'vitest'
import { createPlatform } from '../src/platform'
import { desktopFrameOptions, desktopPlatformOptions } from '../src/desktop'
import { desktopAgentHost } from '../src/desktop-agent-host'
import type { AgentHostEvent } from '../src/types'

const calls: { command: string; args: Record<string, unknown> }[] = []
const callbacks = new Map<number, (event: unknown) => void>()
const unregistered: number[] = []
let answer: (command: string, args: Record<string, unknown>) => unknown = () => null

function fakeDesktop() {
  ;(globalThis as Record<string, unknown>).__TAURI_INTERNALS__ = {
    async invoke(command: string, args: Record<string, unknown>) {
      calls.push({ command, args })
      return answer(command, args)
    },
    transformCallback(callback: (event: unknown) => void) {
      callbacks.set(callbacks.size + 1, callback)
      return callbacks.size
    },
    unregisterCallback(id: number) {
      unregistered.push(id)
    },
  }
}

afterEach(() => {
  delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__
  delete (globalThis as Record<string, unknown>).__GLADOFFICE_MOBILE__
  calls.length = 0
  callbacks.clear()
  unregistered.length = 0
  answer = () => null
})

const MCP = {
  name: 'gladoffice',
  command: '/usr/local/bin/gladoffice',
  args: ['mcp'],
  env: [{ name: 'GLADOFFICE_LIVE_PAGE', value: 'main' }],
}
const line = (text: string) => JSON.stringify({ v: 1, type: 'agent_line', agent: 'a1', line: text })

describe('desktop agent host', () => {
  it('desktop agent host probes, starts, relays and stops agents over the app commands', async () => {
    fakeDesktop()
    // the platform itself carries no agent host: the shell's AI panel loads this module
    expect('agentHost' in createPlatform(desktopPlatformOptions())).toBe(false)
    expect('agentHost' in desktopFrameOptions()).toBe(false)

    const found = {
      enabled: true,
      found: [
        { entry: 'codex', path: '/usr/bin/codex-acp' },
        { entry: 'opencode', path: null },
      ],
      mcp: true,
    }
    answer = (command) => (command === 'agent_probe' ? found : null)
    expect(await desktopAgentHost.probe()).toEqual(found)
    // the page names no program: the app resolves the ticked agents from its own settings
    expect(calls.at(-1)).toEqual({ command: 'agent_probe', args: {} })

    // the settings live in the app; the page reads them and saves the user's changes
    const settings = { enabled: true, agents: ['codex'], custom: '' }
    answer = (command, args) =>
      command === 'agent_settings_get'
        ? settings
        : command === 'agent_settings_set'
          ? args.settings
          : null
    expect(await desktopAgentHost.settings!.read()).toEqual(settings)
    expect(await desktopAgentHost.settings!.save({ ...settings, enabled: false }, 'de')).toEqual({
      ...settings,
      enabled: false,
    })
    // the language only picks the words of the app's native confirmation
    expect(calls.at(-1)).toEqual({
      command: 'agent_settings_set',
      args: { settings: { ...settings, enabled: false }, language: 'de' },
    })
    // the user cancelled the app's confirmation; any other error is a failure
    answer = () => Promise.reject('cancelled')
    await expect(desktopAgentHost.settings!.save(settings)).rejects.toThrow(/^cancelled$/)
    answer = () => Promise.reject('disk full')
    await expect(desktopAgentHost.settings!.save(settings)).rejects.toThrow(/^failed$/)

    let channel = 0
    answer = (command, args) => {
      if (command !== 'agent_start') return null
      channel = Number(String(args.channel).replace('__CHANNEL__:', ''))
      // a line the agent wrote before start answered
      callbacks.get(channel)!({ index: 0, message: line('{"early":1}') })
      return { agent: 'a1', cwd: '/data/agent-work', mcp: MCP }
    }
    const events: AgentHostEvent[] = []
    const agent = await desktopAgentHost.start('codex', (event) => events.push(event))
    expect(agent).toMatchObject({ cwd: '/data/agent-work', mcp: MCP })
    expect(calls.at(-1)).toMatchObject({
      command: 'agent_start',
      args: { entry: 'codex', channel: `__CHANNEL__:${channel}` },
    })
    // held until the caller has the agent
    expect(events).toEqual([])
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(events).toEqual([{ type: 'line', line: '{"early":1}' }])

    // out of order: the channel puts them back in order
    const send = callbacks.get(channel)!
    send({ index: 2, message: line('{"b":2}') })
    expect(events).toHaveLength(1)
    send({ index: 1, message: line('{"a":1}') })
    send({
      index: 3,
      message: JSON.stringify({
        v: 1,
        type: 'agent_exit',
        agent: 'a1',
        code: null,
        reason: 'stopped',
      }),
    })
    send({ index: 4, end: true })
    expect(events.slice(1)).toEqual([
      { type: 'line', line: '{"a":1}' },
      { type: 'line', line: '{"b":2}' },
      { type: 'exit', code: null, reason: 'stopped' },
    ])
    expect(unregistered).toEqual([channel])

    agent.send('{"jsonrpc":"2.0"}')
    agent.stop()
    expect(calls.slice(-2)).toEqual([
      { command: 'agent_send', args: { agent: 'a1', line: '{"jsonrpc":"2.0"}' } },
      { command: 'agent_stop', args: { agent: 'a1' } },
    ])
  })

  it('desktop agent host rejects with the reason a program could not start', async () => {
    fakeDesktop()
    answer = (command) => {
      if (command === 'agent_start') throw 'not-found'
    }
    await expect(desktopAgentHost.start('opencode', () => {})).rejects.toThrow('not-found')
    answer = (command) => {
      if (command === 'agent_start') throw 'failed'
    }
    await expect(desktopAgentHost.start('codex', () => {})).rejects.toThrow('failed')
    // off, or not ticked
    answer = (command) => {
      if (command === 'agent_start') throw 'refused'
    }
    await expect(desktopAgentHost.start('custom', () => {})).rejects.toThrow('refused')
    // each channel is given back
    expect(unregistered).toEqual([1, 2, 3])
  })
})
