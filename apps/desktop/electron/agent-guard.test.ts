// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { guardedCommands } from './agent-guard'
import type { Choice } from './dialogs'

function setup(custom = 'my-agent --acp') {
  const state = { noNetwork: false, allow: true, pick: 0 }
  const addon = {
    fetch_send: vi.fn((..._args: unknown[]) => 'sent'),
    agent_start: vi.fn(async (entry: string) => ({ agent: `a-${entry}` })),
    agent_send: vi.fn((_agent: string, _line: string) => undefined),
    agent_stop: vi.fn((_agent: string) => undefined),
    agent_settings_get: vi.fn(() => ({ enabled: true, agents: ['codex', 'custom'], custom })),
  }
  const confirm = vi.fn(async (_text: { message: string }) => state.allow)
  const choose = vi.fn(async (_text: Choice) => state.pick)
  const answered = vi.fn((_agent: string, _id: unknown) => undefined)
  const guard = guardedCommands({
    addon,
    noNetwork: () => state.noNetwork,
    confirm,
    choose,
    answered,
    language: () => 'en-US',
  })
  return { state, addon, confirm, choose, answered, guard, commands: guard.commands }
}

const request = (url: string) => ({ id: 'r', url, method: 'POST', headers: [] })

const options = [
  { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
  { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'no', name: 'Reject', kind: 'reject_once' },
]
/** the agent's question on its way to the page, as the addon sends it */
const ask = (
  guard: ReturnType<typeof setup>['guard'],
  agent: string,
  id: number,
  params: unknown,
) => {
  const line = JSON.stringify({ jsonrpc: '2.0', id, method: 'session/request_permission', params })
  guard.heard('agent-message', { agent, index: id, message: JSON.stringify({ agent, line }) })
}
const selected = (id: number, optionId: string) =>
  JSON.stringify({ jsonrpc: '2.0', id, result: { outcome: { outcome: 'selected', optionId } } })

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

  it("a permission question is asked in the app's dialog, and only the dialog's choice reaches the agent", async () => {
    const { state, addon, choose, answered, guard, commands } = setup()
    await commands.agent_start('codex')
    ask(guard, 'a-codex', 7, { toolCall: { title: 'Edit\u{202e} the heading' }, options })
    // the page answers before the user does: a script could
    commands.agent_send('a-codex', selected(7, 'yes'))
    commands.agent_send('a-codex', JSON.stringify({ jsonrpc: '2.0', id: 7, error: { code: 1 } }))
    // a null method is an answer to some agents
    const outcome = { outcome: 'selected', optionId: 'yes' }
    for (const method of [null, 'session/prompt'])
      commands.agent_send(
        'a-codex',
        JSON.stringify({ jsonrpc: '2.0', id: 7, method, result: { outcome } }),
      )
    expect(addon.agent_send).not.toHaveBeenCalled()
    state.pick = 2
    await vi.waitFor(() => expect(answered).toHaveBeenCalledWith('a-codex', 7))
    expect(choose).toHaveBeenCalledWith({
      title: 'Allow this agent action?',
      message: 'A local AI agent asks for permission:\n\n• Codex: Edit\\u{202e} the heading',
      buttons: ['Allow', 'Always allow', 'Reject'],
      cancelId: 2,
    })
    expect(addon.agent_send.mock.calls).toEqual([['a-codex', selected(7, 'no')]])
    // a page's answer after the dialog's, or to a question never asked, still stops here
    commands.agent_send('a-codex', selected(7, 'yes'))
    commands.agent_send('a-codex', selected(8, 'yes'))
    expect(addon.agent_send).toHaveBeenCalledTimes(1)
  })

  it('permission questions are asked one at a time, and a stopped agent gets no answer', async () => {
    const { state, addon, choose, answered, guard, commands } = setup()
    await commands.agent_start('custom')
    await commands.agent_start('codex')
    let pick!: (index: number) => void
    choose.mockImplementationOnce(() => new Promise((resolve) => (pick = resolve)))
    // with no Reject of the agent's, a Cancel of ours is the default and the Escape answer
    ask(guard, 'a-custom', 1, { toolCall: { title: 'Run tests' }, options: [{ optionId: 'ok' }] })
    ask(guard, 'a-custom', 1, { options: [] })
    ask(guard, 'a-codex', 1, { options: [{ optionId: 'ok', kind: 'allow_once' }] })
    await vi.waitFor(() => expect(choose).toHaveBeenCalledTimes(1))
    expect(choose.mock.calls[0]![0]).toMatchObject({
      message: expect.stringContaining('• Custom agent: Run tests'),
      buttons: ['ok', 'Cancel'],
      cancelId: 1,
    })
    pick(1)
    state.pick = 0
    await vi.waitFor(() => expect(answered).toHaveBeenCalledTimes(2))
    expect(choose).toHaveBeenCalledTimes(2)
    expect(choose.mock.calls[1]![0].buttons).toEqual(['ok', 'Cancel'])
    expect(addon.agent_send.mock.calls).toEqual([
      [
        'a-custom',
        JSON.stringify({ jsonrpc: '2.0', id: 1, result: { outcome: { outcome: 'cancelled' } } }),
      ],
      ['a-codex', selected(1, 'ok')],
    ])
    // Work fully offline stopped it while the user was choosing
    addon.agent_send.mockClear()
    choose.mockImplementationOnce(() => new Promise((resolve) => (pick = resolve)))
    ask(guard, 'a-codex', 2, { options })
    await vi.waitFor(() => expect(choose).toHaveBeenCalledTimes(3))
    guard.stopAgents()
    pick(0)
    await vi.waitFor(() => expect(answered).toHaveBeenCalledWith('a-codex', 2))
    // an agent that is not running asks nothing
    ask(guard, 'a-codex', 3, { options })
    await vi.waitFor(() => expect(answered).toHaveBeenCalledWith('a-codex', 3))
    expect(choose).toHaveBeenCalledTimes(3)
    expect(addon.agent_send).not.toHaveBeenCalled()
  })

  it('a cancelled prompt or a failed dialog answers the question cancelled, once', async () => {
    const { state, addon, choose, answered, guard, commands } = setup()
    await commands.agent_start('codex')
    const cancelled = (id: number) =>
      JSON.stringify({ jsonrpc: '2.0', id, result: { outcome: { outcome: 'cancelled' } } })
    let pick!: (index: number) => void
    choose.mockImplementationOnce(() => new Promise((resolve) => (pick = resolve)))
    ask(guard, 'a-codex', 1, { options })
    // JSON may escape the slash
    const line = '{"jsonrpc":"2.0","id":2,"method":"session\\/request_permission","params":{}}'
    guard.heard('agent-message', { agent: 'a-codex', index: 2, message: JSON.stringify({ line }) })
    await vi.waitFor(() => expect(choose).toHaveBeenCalledTimes(1))
    const cancel = '{"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":"s"}}'
    commands.agent_send('a-codex', cancel)
    expect(addon.agent_send.mock.calls).toEqual([
      ['a-codex', cancelled(1)],
      ['a-codex', cancelled(2)],
      ['a-codex', cancel],
    ])
    // the user's later Allow is not sent, and the second question is not asked
    pick(0)
    await vi.waitFor(() => expect(answered).toHaveBeenCalledWith('a-codex', 2))
    expect(choose).toHaveBeenCalledTimes(1)
    expect(addon.agent_send).toHaveBeenCalledTimes(3)
    // a dialog that fails answers cancelled, and the next question is still asked
    addon.agent_send.mockClear()
    choose.mockRejectedValueOnce(new Error('no window'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined)
    ask(guard, 'a-codex', 3, { options })
    state.pick = 0
    ask(guard, 'a-codex', 4, { options })
    await vi.waitFor(() => expect(answered).toHaveBeenCalledWith('a-codex', 4))
    expect(addon.agent_send.mock.calls).toEqual([
      ['a-codex', cancelled(3)],
      ['a-codex', selected(4, 'yes')],
    ])
  })

  it('other events and lines ask nothing, and other lines pass as they are', () => {
    const { addon, choose, guard, commands } = setup()
    const line = '{"jsonrpc":"2.0","id":7,"method":"session/request_permission","params":{}}'
    guard.heard('update-status', { agent: 'a', message: JSON.stringify({ agent: 'a', line }) })
    guard.heard('agent-message', { agent: 'a', index: 2, message: '{"agent":"a","line":"{}"}' })
    expect(choose).not.toHaveBeenCalled()
    const prompt = '{"jsonrpc":"2.0","id":8,"method":"session/prompt","params":{}}'
    const unknown = '{"jsonrpc":"2.0","id":3,"error":{"code":-32601,"message":"Method not found"}}'
    for (const sent of [prompt, unknown, 'not json', '[1]']) commands.agent_send('a', sent)
    expect(addon.agent_send.mock.calls.map((call) => call[1])).toEqual([
      prompt,
      unknown,
      'not json',
      '[1]',
    ])
  })

  it("the page cannot change the agent's mode, model or options", () => {
    const { addon, commands } = setup()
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
