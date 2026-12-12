// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { PERMISSION_INPUT_MS, answersPermission, guardedCommands } from './agent-guard'

function setup(custom = 'my-agent --acp') {
  const state = { noNetwork: false, input: 0, now: 10_000, allow: true }
  const addon = {
    fetch_send: vi.fn((..._args: unknown[]) => 'sent'),
    fetch_cancel: vi.fn((_id: string) => undefined),
    agent_start: vi.fn(async (entry: string) => ({ agent: `a-${entry}` })),
    agent_send: vi.fn((_agent: string, _line: string) => undefined),
    agent_stop: vi.fn((_agent: string) => undefined),
    agent_settings_get: vi.fn(() => ({ enabled: true, agents: ['codex', 'custom'], custom })),
  }
  const confirm = vi.fn(async (_text: { message: string }) => state.allow)
  const guard = guardedCommands({
    addon,
    noNetwork: () => state.noNetwork,
    confirm,
    language: () => 'en-US',
    lastInput: () => state.input,
    now: () => state.now,
  })
  return { state, addon, confirm, guard, commands: guard.commands }
}

const request = (url: string) => ({ id: 'r', url, method: 'POST', headers: [] })

describe('Work fully offline', () => {
  it('with no network an AI request is refused, except to this computer', async () => {
    const { state, addon, commands } = setup()
    const body = new Uint8Array()
    await expect(commands.fetch_send(request('https://api.example.com/v1'), body)).resolves.toBe(
      'sent',
    )
    state.noNetwork = true
    await expect(commands.fetch_send(request('https://api.example.com/v1'), body)).rejects.toThrow(
      /^offline$/,
    )
    await expect(
      commands.fetch_send(request('https://localhost.example.com/'), body),
    ).rejects.toThrow(/^offline$/)
    await expect(commands.fetch_send(request('not a url'), body)).rejects.toThrow(/^offline$/)
    for (const url of [
      'http://localhost:11434/v1',
      'http://127.0.0.1:1234/',
      'https://[::1]:8080/',
    ])
      await expect(commands.fetch_send(request(url), body), url).resolves.toBe('sent')
    // these reach this computer too, but not on every system
    for (const url of ['http://127.1.2.3:1234/', 'http://0.0.0.0:1234/', 'https://a.localhost/'])
      await expect(commands.fetch_send(request(url), body), url).rejects.toThrow(/^offline$/)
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

describe('requests to this computer need the user', () => {
  const body = new Uint8Array()
  const sent = (addon: ReturnType<typeof setup>['addon']) =>
    addon.fetch_send.mock.calls.map(([sent]) => (sent as { url: string }).url)

  it('a request to this computer goes only to an origin the user allowed in this run', async () => {
    const { state, addon, confirm, commands } = setup()
    state.allow = false
    await expect(commands.fetch_send(request('http://127.0.0.1:631/admin'), body)).rejects.toThrow(
      /^refused$/,
    )
    expect(confirm.mock.calls[0]![0].message).toContain('http://127.0.0.1:631')
    // the provider's Test connection (a completion on the desktop), before its settings are
    // saved, then its chats
    state.allow = true
    state.input = 1
    const completion = 'http://localhost:11434/v1/chat/completions'
    await expect(commands.fetch_send(request(completion), body)).resolves.toBe('sent')
    await expect(commands.fetch_send(request(completion), body)).resolves.toBe('sent')
    expect(confirm).toHaveBeenCalledTimes(2)
    // another port, scheme or spelling of the host is another origin
    state.allow = false
    for (const url of [
      'http://localhost:11435/v1',
      'https://localhost:11434/v1',
      'http://127.0.0.1:11434/v1',
    ]) {
      state.input += 1
      await expect(commands.fetch_send(request(url), body), url).rejects.toThrow(/^refused$/)
    }
    await expect(commands.fetch_send(request('https://api.example.com/v1'), body)).resolves.toBe(
      'sent',
    )
    expect(confirm).toHaveBeenCalledTimes(5)
    expect(sent(addon)).toEqual([completion, completion, 'https://api.example.com/v1'])
  })

  it('after a Cancel only the user’s next input asks again, and only one question is open at a time', async () => {
    const { state, addon, confirm, commands } = setup()
    let answer: (allow: boolean) => void = () => undefined
    confirm.mockImplementation(() => new Promise<boolean>((done) => (answer = done)))
    const first = commands.fetch_send(request('http://localhost:1234/v1/models'), body)
    const same = commands.fetch_send(request('http://localhost:1234/v1/chat'), body)
    await expect(commands.fetch_send(request('http://localhost:8080/'), body)).rejects.toThrow(
      /^refused$/,
    )
    expect(confirm).toHaveBeenCalledTimes(1)
    answer(false)
    await expect(first).rejects.toThrow(/^refused$/)
    await expect(same).rejects.toThrow(/^refused$/)
    await expect(
      commands.fetch_send(request('http://localhost:1234/v1/models'), body),
    ).rejects.toThrow(/^refused$/)
    expect(confirm).toHaveBeenCalledTimes(1)
    state.input = 1
    const again = commands.fetch_send(request('http://localhost:1234/v1/models'), body)
    await Promise.resolve()
    expect(confirm).toHaveBeenCalledTimes(2)
    answer(true)
    await expect(again).resolves.toBe('sent')
    expect(sent(addon)).toEqual(['http://localhost:1234/v1/models'])
  })

  it('a request cancelled while its question is open is never sent', async () => {
    const { addon, confirm, guard, commands } = setup()
    let answer: (allow: boolean) => void = () => undefined
    confirm.mockImplementation(() => new Promise<boolean>((done) => (answer = done)))
    const asking = (id: string) =>
      commands.fetch_send({ ...request('http://localhost:1234/v1'), id }, body)
    const waiting = asking('w')
    const reloaded = asking('r')
    await expect(asking('w')).rejects.toThrow(/^refused$/)
    commands.fetch_cancel('w')
    commands.fetch_cancel('other')
    guard.pageLoading()
    answer(true)
    await expect(waiting).rejects.toThrow(/^cancelled$/)
    await expect(reloaded).rejects.toThrow(/^cancelled$/)
    expect(addon.fetch_send).not.toHaveBeenCalled()
    expect(addon.fetch_cancel.mock.calls).toEqual([['other']])
    await expect(commands.fetch_send(request('http://localhost:1234/v1'), body)).resolves.toBe(
      'sent',
    )
  })

  it('every spelling of this computer counts as this computer', async () => {
    const { state, addon, commands } = setup()
    state.allow = false
    for (const url of [
      'http://localhost:1/',
      'http://LOCALHOST.:1/',
      'https://app.localhost:1/',
      'http://127.0.0.1:1/',
      'http://127.1.2.3:1/',
      'http://2130706433:1/',
      'http://0x7f.1:1/',
      'http://0.0.0.0:1/',
      'http://[::1]:1/',
      'http://[::]:1/',
      'http://[::ffff:127.0.0.1]:1/',
      'http://[::ffff:0.0.0.0]:1/',
      'http://[0:0:0:0:0:0:0:1]:1/',
    ])
      await expect(commands.fetch_send(request(url), body), url).rejects.toThrow(/^refused$/)
    for (const url of [
      'https://localhost.example.com/',
      'https://0.1.2.3/',
      'https://128.0.0.1/',
      'https://[::ffff:8.8.8.8]/',
      'https://[::2]/',
    ])
      await expect(commands.fetch_send(request(url), body), url).resolves.toBe('sent')
    expect(addon.fetch_send).toHaveBeenCalledTimes(5)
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

  it('a permission is granted only right after a click, tap, Enter or Space that came after its question', () => {
    const { state, addon, guard, commands } = setup()
    const allow = (id: number) =>
      JSON.stringify({
        jsonrpc: '2.0',
        id,
        result: { outcome: { outcome: 'selected', optionId: 'allow' } },
      })
    const cancelled = (id: number) => ({
      jsonrpc: '2.0',
      id,
      result: { outcome: { outcome: 'cancelled' } },
    })
    const ask = (agent: string, id: number) => {
      const line = JSON.stringify({ jsonrpc: '2.0', id, method: 'session/request_permission' })
      guard.heard('agent-message', { agent, index: id, message: JSON.stringify({ agent, line }) })
    }
    const sent = () => addon.agent_send.mock.calls.map(([agent, line]) => [agent, JSON.parse(line)])
    // no question came: other events and lines ask nothing
    state.input = state.now - 100
    const question = JSON.stringify({
      agent: 'a',
      line: '{"jsonrpc":"2.0","id":7,"method":"session/request_permission","params":{}}',
    })
    guard.heard('update-status', { agent: 'a', message: question })
    guard.heard('agent-message', { agent: 'a', index: 2, message: '{"agent":"a","line":"{}"}' })
    commands.agent_send('a', allow(7))
    expect(sent()).toEqual([['a', cancelled(7)]])
    addon.agent_send.mockClear()
    // the user was typing as the question came
    state.now += 10
    ask('a', 7)
    commands.agent_send('a', allow(7))
    // a click after it, but the question was answered already
    state.now += 500
    state.input = state.now - 100
    commands.agent_send('a', allow(7))
    expect(sent()).toEqual([
      ['a', cancelled(7)],
      ['a', cancelled(7)],
    ])
    addon.agent_send.mockClear()
    ask('a', 8)
    state.now += 10
    state.input = state.now - 5
    commands.agent_send('a', allow(8))
    expect(addon.agent_send.mock.calls).toEqual([['a', allow(8)]])
    addon.agent_send.mockClear()
    // one click answers one question: not another agent's, nor another of this one's
    ask('a', 9)
    ask('b', 9)
    state.now += 10
    commands.agent_send('b', allow(9))
    commands.agent_send('a', allow(9))
    expect(sent()).toEqual([
      ['b', cancelled(9)],
      ['a', cancelled(9)],
    ])
    addon.agent_send.mockClear()
    // a question this agent never asked, and a click that came too long ago
    ask('a', 10)
    state.now += 10
    state.input = state.now - 5
    commands.agent_send('a', allow(11))
    ask('a', 12)
    state.input = state.now + 1
    state.now += PERMISSION_INPUT_MS + 2
    commands.agent_send('a', allow(12))
    expect(sent()).toEqual([
      ['a', cancelled(11)],
      ['a', cancelled(12)],
    ])
    addon.agent_send.mockClear()
    // anything else passes as it is
    const prompt = '{"jsonrpc":"2.0","id":8,"method":"session/prompt","params":{}}'
    for (const line of [prompt, 'not json', '[1]']) commands.agent_send('a', line)
    expect(addon.agent_send.mock.calls.map((call) => call[1])).toEqual([prompt, 'not json', '[1]'])
  })

  it("only clicks, taps, Enter and Space count as the user's answer", () => {
    for (const type of ['mouseDown', 'gestureTap', 'touchStart'])
      expect(answersPermission({ type }), type).toBe(true)
    for (const key of ['Enter', ' '])
      for (const type of ['rawKeyDown', 'keyDown'])
        expect(answersPermission({ type, key }), `${type} ${key}`).toBe(true)
    for (const input of [
      { type: 'rawKeyDown', key: 'a' },
      { type: 'keyDown', key: 'Tab' },
      { type: 'char', key: 'Enter' },
      { type: 'mouseMove' },
      { type: 'mouseWheel' },
    ])
      expect(answersPermission(input), JSON.stringify(input)).toBe(false)
  })

  it("the page cannot change the agent's mode, model or options", () => {
    const { state, addon, commands } = setup()
    state.input = state.now
    // a mode such as bypassPermissions, or an option, would skip the questions altogether
    for (const method of ['session/set_mode', 'session/set_model', 'session/set_config_option']) {
      const line = JSON.stringify({ jsonrpc: '2.0', id: 9, method, params: {} })
      expect(() => commands.agent_send('a', line), method).toThrow(/^refused$/)
    }
    expect(addon.agent_send).not.toHaveBeenCalled()
  })

  it('going offline stops every running agent and one still starting', async () => {
    const { state, addon, guard, commands } = setup()
    await commands.agent_start('codex')
    await commands.agent_start('custom')
    guard.stopAgents()
    expect(addon.agent_stop.mock.calls).toEqual([['a-codex'], ['a-custom']])
    addon.agent_stop.mockClear()
    guard.stopAgents()
    expect(addon.agent_stop).not.toHaveBeenCalled()
    // the switch turned on while the addon was starting it
    addon.agent_start.mockImplementationOnce(async (entry: string) => {
      state.noNetwork = true
      return { agent: `a-${entry}` }
    })
    await expect(commands.agent_start('codex')).rejects.toThrow(/^offline$/)
    expect(addon.agent_stop.mock.calls).toEqual([['a-codex']])
  })
})
