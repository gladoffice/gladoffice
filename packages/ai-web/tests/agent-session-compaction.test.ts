// SPDX-License-Identifier: Apache-2.0
// Long conversations in the dock fold into a summary the model writes (docs/spec/ai.md,
// Long conversations); nothing old is cut without one.
import { afterEach, expect, it, vi } from 'vitest'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { forgetConfiguration, setConfiguration } from '../src/settings'
vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
import { config, editor, response } from './agent-session-fixtures'

const sessions: AgentSession[] = []
afterEach(async () => {
  for (const value of sessions.splice(0)) await value.dispose()
  await forgetConfiguration()
})
type Body = { messages: { role: string; content: unknown }[]; tools?: unknown[] }
const bodies = (fetch: ReturnType<typeof vi.fn>) =>
  fetch.mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)) as Body)
const system = (body: Body) => String(body.messages.find((m) => m.role === 'system')?.content)

it('a long conversation is summarized by the model at a Send, not cut', async () => {
  await setConfiguration(config)
  const state = editor()
  const fetch = vi.fn(async () => response('Noted.'))
  const agent = createAgentSession({ surface: state.surface, sessionId: 'long', fetch })
  sessions.push(agent)
  for (let turn = 0; turn < 21; turn++) await agent.send({ text: `Fact ${turn}: remember me.` })
  expect(fetch).toHaveBeenCalledTimes(21)
  expect(agent.snapshot.messages).toHaveLength(42)
  fetch.mockResolvedValueOnce(response('- The user listed facts 0 to 20.'))
  await agent.send({ text: 'What was fact 0?' })
  const [summary, turn] = bodies(fetch).slice(21)
  // the summary request: the folded turns, no tools, the compressor's prompt
  expect(system(summary!)).toContain('conversation compressor')
  expect(summary!.tools ?? []).toEqual([])
  expect(JSON.stringify(summary!.messages)).toContain('Fact 0: remember me.')
  // the next turn starts from the summary and keeps the recent turns verbatim
  const user = turn!.messages.filter((m) => m.role === 'user').map((m) => String(m.content))
  expect(user[0]).toContain('[Summary of earlier conversation (auto-compacted)]')
  expect(user[0]).toContain('The user listed facts 0 to 20.')
  expect(user.at(-1)).toContain('What was fact 0?')
  expect(user.some((text) => text.includes('Fact 20: remember me.'))).toBe(true)
  expect(user.some((text) => text.includes('Fact 0: remember me.'))).toBe(false)
})

it('a conversation over the size budget is summarized by the model, not digested', async () => {
  await setConfiguration(config)
  const state = editor()
  const fetch = vi.fn(async () => response('Short answer.'))
  fetch.mockResolvedValueOnce(response(`Long answer ${'x'.repeat(300 * 1024)}`))
  const agent = createAgentSession({ surface: state.surface, sessionId: 'big', fetch })
  sessions.push(agent)
  await agent.send({ text: 'Write a lot.' })
  await agent.send({ text: 'And a little.' })
  fetch.mockResolvedValueOnce(response('- A long answer was written.'))
  await agent.send({ text: 'Continue.' })
  const [summary, turn] = bodies(fetch).slice(2)
  expect(system(summary!)).toContain('conversation compressor')
  expect(String(turn!.messages.find((m) => m.role === 'user')?.content)).toContain(
    'A long answer was written.',
  )
  expect(JSON.stringify(turn!.messages)).not.toContain('x'.repeat(1000))
})
