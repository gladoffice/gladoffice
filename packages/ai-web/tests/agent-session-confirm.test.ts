// SPDX-License-Identifier: Apache-2.0
// Confirming destructive actions in the dock (docs/spec/ai.md).
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentSurface } from '@gladoffice/platform'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { DECLINED_OUTPUT } from '../src/agent-skill'
import { forgetConfiguration, setConfiguration } from '../src/settings'
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
import { config, editor, response } from './agent-session-fixtures'

const sessions: AgentSession[] = []
afterEach(async () => {
  for (const value of sessions.splice(0)) await value.dispose()
  vi.unstubAllGlobals()
  await forgetConfiguration()
})
/** An editor whose append is destructive; the provider appends, then answers. */
function setup() {
  const state = editor()
  const assess = vi.fn<NonNullable<AgentSurface['assess']>>(async () => ({
    ok: true,
    value: { kind: 'delete-pages', count: 3 },
  }))
  state.surface.assess = assess
  const fetch = vi.fn(async () => response('Done'))
  fetch.mockResolvedValueOnce(response('', true))
  const agent = createAgentSession({ surface: state.surface, sessionId: 'confirm', fetch })
  sessions.push(agent)
  return { state, assess, fetch, agent }
}
/** Answer the next confirm the session shows. */
function answer(agent: AgentSession, allow: boolean) {
  const seen: unknown[] = []
  const stop = agent.subscribe((snapshot) => {
    if (!snapshot.confirm) return
    seen.push(snapshot.confirm)
    stop()
    queueMicrotask(() => agent.confirm(snapshot.confirm!.id, allow))
  })
  return seen
}

describe('dock confirm', () => {
  it('the dock asks before a destructive call and runs it only when allowed', async () => {
    await setConfiguration(config)
    const { state, assess, agent } = setup()
    const seen = answer(agent, true)
    const result = await agent.send({ text: 'Delete the pages' })
    expect(seen).toEqual([
      { id: expect.any(String), tool: 'append', notice: { kind: 'delete-pages', count: 3 } },
    ])
    expect(assess).toHaveBeenCalledWith(
      expect.objectContaining({ call: expect.objectContaining({ name: 'append' }) }),
    )
    expect(result).toMatchObject({ outcome: 'finished', changes: ['Appended text'] })
    expect(state.document()).toBe('base AI')
    expect(agent.snapshot.confirm).toBeNull()
  })

  it('a call the editor could not check fails closed: the dock asks the user', async () => {
    await setConfiguration(config)
    const { state, assess, agent } = setup()
    assess.mockResolvedValue({ ok: false, code: 'unsupported', message: 'cannot assess' })
    const seen = answer(agent, false)
    const result = await agent.send({ text: 'Append' })
    expect(seen).toEqual([{ id: expect.any(String), tool: 'append', notice: null }])
    expect(result).toMatchObject({ outcome: 'finished', changes: [] })
    expect(state.surface.execute).not.toHaveBeenCalled()
  })

  it('a denied call changes nothing and tells the model the user declined', async () => {
    await setConfiguration(config)
    const { state, fetch, agent } = setup()
    answer(agent, false)
    const result = await agent.send({ text: 'Delete the pages' })
    expect(result).toMatchObject({ outcome: 'finished', changes: [] })
    expect(state.surface.execute).not.toHaveBeenCalled()
    expect(state.document()).toBe('base')
    const [, init] = fetch.mock.calls[1] as unknown as [string, RequestInit]
    expect(String(init.body)).toContain(JSON.stringify(DECLINED_OUTPUT).slice(1, -1))
    expect(agent.snapshot.tools[0]?.execution).toMatchObject({ isError: true })
  })

  it('Allow once runs that one call: a second destructive call in the same run asks again', async () => {
    await setConfiguration(config)
    const { state, fetch, agent } = setup()
    fetch.mockResolvedValueOnce(response('', true))
    fetch.mockResolvedValueOnce(response('', true))
    const answers = [true, false, true]
    const asked: string[] = []
    agent.subscribe((snapshot) => {
      const confirm = snapshot.confirm
      if (!confirm || asked.includes(confirm.id)) return
      asked.push(confirm.id)
      const allow = answers[asked.length - 1]
      queueMicrotask(() => agent.confirm(confirm.id, allow))
    })
    const result = await agent.send({ text: 'Delete the pages three times' })
    // three destructive calls, three questions; the denied second one ran nothing
    expect(asked).toHaveLength(3)
    expect(new Set(asked).size).toBe(3)
    expect(state.surface.execute).toHaveBeenCalledTimes(2)
    expect(state.document()).toBe('base AI AI')
    expect(result).toMatchObject({ outcome: 'finished' })
    expect(agent.snapshot.tools.map((tool) => !!tool.execution?.isError)).toEqual([
      false,
      true,
      false,
    ])
  })

  it('Stop denies a waiting confirm and ends the run', async () => {
    await setConfiguration(config)
    const { state, agent } = setup()
    const shown = new Promise<void>((resolve) => {
      const stop = agent.subscribe((snapshot) => {
        if (!snapshot.confirm) return
        stop()
        resolve()
      })
    })
    const sent = agent.send({ text: 'Delete the pages' })
    await shown
    await agent.stop()
    expect(await sent).toMatchObject({ outcome: 'canceled' })
    expect(state.surface.execute).not.toHaveBeenCalled()
    expect(agent.snapshot.confirm).toBeNull()
    // an answer after the run ended is ignored
    agent.confirm('stale', true)
    expect(state.document()).toBe('base')
  })
})
