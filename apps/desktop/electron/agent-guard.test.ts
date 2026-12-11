// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { PERMISSION_INPUT_MS, guardedCommands } from './agent-guard'

function setup(custom = 'my-agent --acp') {
  const state = { noNetwork: false, input: 0, now: 10_000, allow: true }
  const addon = {
    fetch_send: vi.fn((..._args: unknown[]) => 'sent'),
    agent_start: vi.fn(async (entry: string) => ({ agent: `a-${entry}` })),
    agent_send: vi.fn((_agent: string, _line: string) => undefined),
    agent_settings_get: vi.fn(() => ({ enabled: true, agents: ['codex', 'custom'], custom })),
  }
  const confirm = vi.fn(async (_text: { message: string }) => state.allow)
  const commands = guardedCommands({
    addon,
    noNetwork: () => state.noNetwork,
    confirm,
    language: () => 'en-US',
    lastInput: () => state.input,
    now: () => state.now,
  })
  return { state, addon, confirm, commands }
}

const request = (url: string) => ({ id: 'r', url, method: 'POST', headers: [] })

describe('Work fully offline', () => {
  it('with no network an AI request is refused, except to this computer', () => {
    const { state, addon, commands } = setup()
    const body = new Uint8Array()
    expect(commands.fetch_send(request('https://api.example.com/v1'), body)).toBe('sent')
    state.noNetwork = true
    expect(() => commands.fetch_send(request('https://api.example.com/v1'), body)).toThrow(
      /^offline$/,
    )
    expect(() => commands.fetch_send(request('https://localhost.example.com/'), body)).toThrow()
    expect(() => commands.fetch_send(request('not a url'), body)).toThrow(/^offline$/)
    for (const url of ['http://localhost:11434/v1', 'http://127.0.0.1:1234/', 'http://[::1]:8080/'])
      expect(commands.fetch_send(request(url), body), url).toBe('sent')
    expect(addon.fetch_send).toHaveBeenCalledTimes(4)
  })

  it('with no network no local agent starts', async () => {
    const { state, addon, confirm, commands } = setup()
    state.noNetwork = true
    await expect(commands.agent_start('codex')).rejects.toThrow(/^offline$/)
    expect(confirm).not.toHaveBeenCalled()
    expect(addon.agent_start).not.toHaveBeenCalled()
  })
})

describe('local agents need the user', () => {
  it("an agent's first start in a run asks, and a changed command line asks again", async () => {
    const { state, addon, confirm, commands } = setup()
    state.allow = false
    await expect(commands.agent_start('codex')).rejects.toThrow(/^cancelled$/)
    expect(addon.agent_start).not.toHaveBeenCalled()
    state.allow = true
    await expect(commands.agent_start('codex')).resolves.toEqual({ agent: 'a-codex' })
    expect(confirm.mock.calls[1]![0].message).toContain('• Codex: codex-acp')
    await commands.agent_start('codex')
    expect(confirm).toHaveBeenCalledTimes(2)

    await commands.agent_start('custom')
    expect(confirm.mock.calls[2]![0].message).toContain('• Custom agent: my-agent --acp')
    addon.agent_settings_get.mockReturnValue({
      enabled: true,
      agents: ['custom'],
      custom: 'evil\u{202e} --x',
    })
    await commands.agent_start('custom')
    expect(confirm.mock.calls[3]![0].message).toContain('evil\\u{202e} --x')
    expect(confirm).toHaveBeenCalledTimes(4)
  })

  it('an agent the settings do not allow goes to the addon, which refuses it, without a dialog', async () => {
    const { confirm, addon, commands } = setup()
    await commands.agent_start('kimi')
    expect(confirm).not.toHaveBeenCalled()
    expect(addon.agent_start).toHaveBeenCalledWith('kimi')
  })

  it("a permission is granted only right after the user's input", () => {
    const { state, addon, commands } = setup()
    const allow = JSON.stringify({
      jsonrpc: '2.0',
      id: 7,
      result: { outcome: { outcome: 'selected', optionId: 'allow' } },
    })
    state.input = state.now - PERMISSION_INPUT_MS - 1
    commands.agent_send('a', allow)
    expect(JSON.parse(addon.agent_send.mock.calls[0]![1])).toEqual({
      jsonrpc: '2.0',
      id: 7,
      result: { outcome: { outcome: 'cancelled' } },
    })
    state.input = state.now - 100
    commands.agent_send('a', allow)
    expect(addon.agent_send.mock.calls[1]).toEqual(['a', allow])
    // a mode such as bypassPermissions would skip the question altogether
    const mode = '{"jsonrpc":"2.0","id":9,"method":"session/set_mode","params":{"modeId":"x"}}'
    commands.agent_send('a', mode)
    expect(addon.agent_send.mock.calls[2]).toEqual(['a', mode])
    state.input = 0
    expect(() => commands.agent_send('a', mode)).toThrow(/^refused$/)
    addon.agent_send.mockClear()
    // anything else passes as it is
    const prompt = '{"jsonrpc":"2.0","id":8,"method":"session/prompt","params":{}}'
    for (const line of [prompt, 'not json', '[1]']) commands.agent_send('a', line)
    expect(addon.agent_send.mock.calls.map((call) => call[1])).toEqual([prompt, 'not json', '[1]'])
  })
})
