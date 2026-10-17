// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createAgentSession,
  type AgentSession,
  type AgentSessionOptions,
} from '../src/agent-session'
import { createAgentAttachmentRegistry } from '../src/agent-attachments'
import { forgetConfiguration, setConfiguration } from '../src/settings'
vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
import { config, deferred, editor, response } from './agent-session-fixtures'

const sessions: AgentSession[] = []
const create = (options: AgentSessionOptions) => {
  const session = createAgentSession(options)
  sessions.push(session)
  return session
}
const toolResponse = (input: Record<string, unknown>, name = 'read_attachment') =>
  new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: '',
            tool_calls: [{ id: 'read', function: { name, arguments: JSON.stringify(input) } }],
          },
          finish_reason: 'tool_calls',
        },
      ],
    }),
  )
function setup() {
  const local = new File(['PRIVATE_LOCAL_CONTENT'], 'notes.txt', { type: 'text/plain' })
  const registry = createAgentAttachmentRegistry('session')
  const refs = registry.register([local])
  const state = editor()
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(toolResponse({ index: 0 }))
    .mockResolvedValue(response('Read it'))
  const session = create({
    surface: state.surface,
    sessionId: 'session',
    attachments: registry,
    fetch,
  })
  return { local, registry, refs, state, fetch, session }
}
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose()
  store.set.mockReset()
  store.get.mockReset()
  await forgetConfiguration()
  vi.restoreAllMocks()
})

describe('shared session local attachment composition', () => {
  it('explicit Send composes local attachment reads without editor effects', async () => {
    await setConfiguration(config)
    const { refs, state, fetch, session } = setup()
    const result = await session.send({ text: 'Read my file', attachments: refs })
    expect(result).toMatchObject({ accepted: true, outcome: 'finished', changes: [] })
    expect(fetch).toHaveBeenCalledTimes(2)
    const first = JSON.parse(fetch.mock.calls[0]![1].body)
    expect(first.tools.map((tool: { function: { name: string } }) => tool.function.name)).toEqual([
      'append',
      'read_attachment',
    ])
    expect(JSON.stringify(first)).not.toContain('PRIVATE_LOCAL_CONTENT')
    expect(JSON.stringify(JSON.parse(fetch.mock.calls[1]![1].body))).toContain(
      'PRIVATE_LOCAL_CONTENT',
    )
    expect(state.surface.execute).not.toHaveBeenCalled()
    expect(state.surface.verifyResponse).toHaveBeenCalledWith(
      expect.objectContaining({ executed: [] }),
    )
    expect(session.snapshot.tools[0]?.execution).toMatchObject({ mutated: false })
    expect(state.document()).toBe('base')
  })

  it.each(['docs', 'sheets', 'pdf'] as const)(
    'attachment reads keep subsequent editor changes across domains: %s',
    async (domain) => {
      await setConfiguration(config)
      const { refs, state, fetch, session } = setup()
      const context = state.context()
      context.manifest.domain = domain
      vi.mocked(state.surface.inspect).mockResolvedValue({ ok: true, value: context })
      fetch
        .mockReset()
        .mockResolvedValueOnce(toolResponse({ index: 0 }))
        .mockResolvedValueOnce(toolResponse({ text: ' with attachment' }, 'append'))
        .mockResolvedValueOnce(response('Changed'))
      const result = await session.send({ text: 'Read and append', attachments: refs })
      expect(result).toMatchObject({ accepted: true, outcome: 'finished' })
      expect(result.changes).toHaveLength(1)
      expect(state.surface.execute).toHaveBeenCalledOnce()
      expect(state.surface.execute).toHaveBeenCalledWith(
        expect.objectContaining({ call: expect.objectContaining({ name: 'append' }) }),
        expect.objectContaining({ onProgress: expect.any(Function) }),
      )
      expect(state.surface.verifyResponse).toHaveBeenCalledWith(
        expect.objectContaining({ executed: [{ name: 'append', ok: true }] }),
      )
      expect(state.document()).toBe('base with attachment')
    },
  )

  it('Send captures trusted file references before asynchronous preparation', async () => {
    await setConfiguration(config)
    const { refs, registry, fetch, session } = setup()
    const input = { text: 'Read', attachments: refs }
    const sending = session.send(input)
    registry.remove(refs[0]!.id)
    input.attachments[0]!.name = 'SPOOFED_NAME'
    input.attachments[0]!.id = registry.register([new File(['REPLACEMENT'], 'other.txt')])[0]!.id
    expect((await sending).outcome).toBe('finished')
    const requests = JSON.stringify(fetch.mock.calls)
    expect(requests).toContain('notes.txt')
    expect(requests).toContain('PRIVATE_LOCAL_CONTENT')
    expect(requests).not.toMatch(/REPLACEMENT|SPOOFED_NAME/)
  })

  it.each(['unknown', 'removed', 'cross-session', 'missing-registry', 'duplicate'])(
    'unregistered and cross-session text attachments reject before provider requests: %s',
    async (kind) => {
      await setConfiguration(config)
      const registry = createAgentAttachmentRegistry('session')
      const refs = registry.register([new File(['secret'], 'notes.txt')])
      if (kind === 'unknown') refs[0]!.id = '/private/arbitrary-path'
      if (kind === 'removed') registry.remove(refs[0]!.id)
      if (kind === 'duplicate') refs.push(refs[0]!)
      const sessionId = kind === 'cross-session' ? 'other' : 'session'
      const state = editor(sessionId)
      const fetch = vi.fn().mockResolvedValue(response('unexpected'))
      const session = create({
        surface: state.surface,
        sessionId,
        fetch,
        ...(kind === 'missing-registry' ? {} : { attachments: registry }),
      })
      expect(await session.send({ text: 'Read', attachments: refs })).toMatchObject({
        accepted: false,
        outcome: 'error',
      })
      expect(fetch).not.toHaveBeenCalled()
      expect(state.surface.beginRun).not.toHaveBeenCalled()
    },
  )

  it.each(['stop', 'forget', 'dispose', 'deactivate'])(
    'Stop and Forget prevent pending attachment content reaching another model turn: %s',
    async (action) => {
      await setConfiguration(config)
      const { local, registry, refs, fetch, session } = setup()
      const pending = deferred<ArrayBuffer>()
      const reading = vi
        .spyOn(local, 'slice')
        .mockReturnValue({ arrayBuffer: () => pending.promise } as Blob)
      const sending = session.send({ text: 'Read', attachments: refs })
      await vi.waitFor(() => expect(reading).toHaveBeenCalledOnce())
      if (action === 'forget') await forgetConfiguration()
      else if (action === 'stop') await session.stop()
      else if (action === 'deactivate') await session.deactivate()
      else await session.dispose()
      expect((await sending).outcome).toBe('canceled')
      pending.resolve(new TextEncoder().encode('PRIVATE_LOCAL_CONTENT').buffer)
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(fetch).toHaveBeenCalledOnce()
      expect(JSON.stringify(session.snapshot)).not.toContain('PRIVATE_LOCAL_CONTENT')
      if (action === 'dispose') expect(() => registry.register([local])).toThrow('closed')
    },
  )

  it('next Send cannot read attachments from a previous allowlist', async () => {
    await setConfiguration(config)
    const { refs, registry, fetch, session } = setup()
    await session.send({ text: 'Read first', attachments: refs })
    const next = registry.register([new File(['SECOND'], 'second.txt')])
    fetch
      .mockResolvedValueOnce(toolResponse({ index: 1 }))
      .mockResolvedValueOnce(response('Unavailable'))
    await session.send({ text: 'Read second', attachments: next })
    const last = session.snapshot.tools[0]?.execution
    expect(last?.isError).toBe(true)
    expect(last?.output).not.toContain('PRIVATE_LOCAL_CONTENT')
  })

  it('an editor tool name collision cannot gain local attachment authority', async () => {
    await setConfiguration(config)
    const { refs, state, fetch, session } = setup()
    const context = state.context()
    context.manifest.tools[0]!.name = 'read_attachment'
    vi.mocked(state.surface.inspect).mockResolvedValue({ ok: true, value: context })
    expect(await session.send({ text: 'Read', attachments: refs })).toMatchObject({
      accepted: false,
      outcome: 'error',
    })
    expect(fetch).not.toHaveBeenCalled()
    expect(state.surface.execute).not.toHaveBeenCalled()
  })
})
