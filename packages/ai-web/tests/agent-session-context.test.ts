// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { forgetConfiguration, setConfiguration } from '../src/settings'
vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
import { config, deferred, editor, response } from './agent-session-fixtures'
const sessions: AgentSession[] = []
async function setup() {
  await setConfiguration(config)
  const source = editor()
  const fetch = vi.fn().mockResolvedValue(response('Done'))
  const session = createAgentSession({ surface: source.surface, sessionId: 'session', fetch })
  sessions.push(session)
  await session.inspect({ selectionId: 'captured' })
  return { source, fetch, session }
}
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose()
  store.get.mockReset()
  store.set.mockReset()
  await forgetConfiguration()
})
it('rejects an unknown prepared context before inspect, begin or provider calls', async () => {
  const { session, source, fetch } = await setup()
  const result = await session.send({
    text: 'Keep draft',
    selectionId: 'captured',
    contextId: 'forged',
  })
  expect(result.accepted).toBe(false)
  expect(source.surface.inspect).toHaveBeenCalledTimes(1)
  expect(source.surface.beginRun).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})
it.each([undefined, 'different'])(
  'rejects prepared context selection mismatch %s',
  async (selectionId) => {
    const { session, source, fetch } = await setup()
    const result = await session.send({ text: 'Keep draft', selectionId, contextId: 'context' })
    expect(result.accepted).toBe(false)
    expect(source.surface.beginRun).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  },
)
it('uses only the stored editor context, frozen before asynchronous preparation', async () => {
  const { session, source, fetch } = await setup()
  const gate = deferred<void>()
  vi.mocked(source.surface.setAccess).mockImplementationOnce(async () => {
    await gate.promise
    return { ok: true, value: [] }
  })
  const publicContext = session.snapshot.context!
  // Snapshots are read-only: a listener cannot rewrite the stored context.
  expect(() => {
    publicContext.manifest.systemPrompt = 'forged'
  }).toThrow(TypeError)
  const sending = session.send({ text: 'Read', selectionId: 'captured', contextId: 'context' })
  vi.mocked(source.surface.inspect).mockResolvedValueOnce({
    ok: true,
    value: { ...source.context('later'), contextId: 'later-context' },
  })
  await session.inspect({ selectionId: 'later' })
  gate.resolve()
  expect((await sending).accepted).toBe(true)
  expect(source.surface.inspect).toHaveBeenCalledTimes(2)
  expect(source.surface.beginRun).toHaveBeenCalledWith(
    expect.objectContaining({ contextId: 'context', expected: source.stamp() }),
  )
  const request = String(fetch.mock.calls[0]?.[1]?.body)
  expect(request).toContain('captured')
  expect(request).not.toContain('later-context')
  expect(request).not.toContain('forged')
})
it('does not refresh and widen a context after an editor revision changes', async () => {
  const { session, source, fetch } = await setup()
  source.editManually('Changed by user')
  const result = await session.send({
    text: 'Keep draft',
    selectionId: 'captured',
    contextId: 'context',
  })
  expect(result.accepted).toBe(false)
  expect(source.surface.inspect).toHaveBeenCalledTimes(1)
  expect(fetch).not.toHaveBeenCalled()
})
it('deactivation invalidates previously inspected prepared context', async () => {
  const { session, fetch } = await setup()
  await session.deactivate()
  expect(
    (await session.send({ text: 'Keep draft', selectionId: 'captured', contextId: 'context' }))
      .accepted,
  ).toBe(false)
  expect(fetch).not.toHaveBeenCalled()
})
it('provider generation changes invalidate previously inspected prepared context', async () => {
  const { session, fetch } = await setup()
  await setConfiguration({ ...config, model: 'new-model' })
  expect(
    (await session.send({ text: 'Keep draft', selectionId: 'captured', contextId: 'context' }))
      .accepted,
  ).toBe(false)
  expect(fetch).not.toHaveBeenCalled()
})
