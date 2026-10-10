// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createAgentSession,
  type AgentSession,
  type AgentSessionOptions,
} from '../src/agent-session'
import { createAgentAttachmentRegistry } from '../src/agent-attachments'
import { forgetConfiguration, setConfiguration } from '../src/settings'
import { config, deferred, editor, response } from './agent-session-fixtures'

vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const sessions: AgentSession[] = []
const create = (options: AgentSessionOptions) => {
  const session = createAgentSession(options)
  sessions.push(session)
  return session
}
const tool = (name: string, input: Record<string, unknown>, id: string) =>
  new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: '',
            tool_calls: [{ id, function: { name, arguments: JSON.stringify(input) } }],
          },
          finish_reason: 'tool_calls',
        },
      ],
    }),
  )

afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose()
  store.set.mockReset()
  store.get.mockReset()
  await forgetConfiguration()
  vi.restoreAllMocks()
})

describe('independent attachment session lifecycle review', () => {
  it.each(['docs', 'sheets', 'pdf'] as const)(
    'read success and failure cannot mint or absorb %s editor receipts',
    async (domain) => {
      await setConfiguration(config)
      const state = editor()
      const context = state.context()
      context.manifest.domain = domain
      vi.mocked(state.surface.inspect).mockResolvedValue({ ok: true, value: context })
      const registry = createAgentAttachmentRegistry('session')
      const refs = registry.register([new File(['LOCAL FIXTURE'], 'test.txt')])
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(tool('read_attachment', { index: 0 }, 'read-good'))
        .mockResolvedValueOnce(tool('append', { text: ' A' }, 'edit-one'))
        .mockResolvedValueOnce(tool('read_attachment', { index: 0, offset: 1000 }, 'read-bad'))
        .mockResolvedValueOnce(tool('append', { text: ' B' }, 'edit-two'))
        .mockResolvedValueOnce(response('Updated'))
      const session = create({
        surface: state.surface,
        sessionId: 'session',
        attachments: registry,
        fetch,
      })
      const result = await session.send({ text: 'Read and edit twice', attachments: refs })
      expect(result).toMatchObject({ accepted: true, outcome: 'finished' })
      expect(state.document()).toBe('base A B')
      expect(result.receipts).toHaveLength(2)
      expect(new Set(result.receipts.map((receipt) => receipt.operationId)).size).toBe(2)
      expect(state.surface.execute).toHaveBeenCalledTimes(2)
      expect(state.surface.verifyResponse).toHaveBeenCalledWith(
        expect.objectContaining({
          executed: [
            { name: 'append', ok: true },
            { name: 'append', ok: true },
          ],
        }),
      )
      expect(session.snapshot.tools.map((row) => row.execution?.mutated)).toEqual([
        false,
        true,
        false,
        true,
      ])
      expect(session.snapshot.receipts.map((receipt) => receipt.id)).toEqual(
        result.receipts.map((receipt) => receipt.id),
      )
    },
  )

  it.each(['stop', 'deactivate', 'provider-replaced', 'source-replaced'] as const)(
    'late canceled File bytes cannot reach a replacement run after %s',
    async (action) => {
      await setConfiguration(config)
      const oldEditor = editor()
      const oldRegistry = createAgentAttachmentRegistry('session')
      const oldFile = new File(['OLD-DELAYED-FIXTURE'], 'old.txt')
      const pending = deferred<ArrayBuffer>()
      const slicing = vi
        .spyOn(oldFile, 'slice')
        .mockReturnValue({ arrayBuffer: () => pending.promise } as Blob)
      const refs = oldRegistry.register([oldFile])
      const fetch = vi.fn().mockResolvedValueOnce(tool('read_attachment', { index: 0 }, 'old-read'))
      let session = create({
        surface: oldEditor.surface,
        sessionId: 'session',
        attachments: oldRegistry,
        fetch,
      })
      const sending = session.send({ text: 'Read old', attachments: refs })
      await vi.waitFor(() => expect(slicing).toHaveBeenCalledOnce())
      if (action === 'stop') await session.stop()
      if (action === 'deactivate') await session.deactivate()
      if (action === 'provider-replaced')
        await setConfiguration({ ...config, apiKey: 'OTHER_TEST_SENTINEL' })
      if (action === 'source-replaced') await session.dispose()
      expect((await sending).outcome).toBe('canceled')
      expect(fetch).toHaveBeenCalledOnce()
      const nextEditor = action === 'source-replaced' ? editor('replacement') : oldEditor
      const nextRegistry =
        action === 'source-replaced' ? createAgentAttachmentRegistry('replacement') : oldRegistry
      if (action === 'source-replaced')
        session = create({
          surface: nextEditor.surface,
          sessionId: 'replacement',
          attachments: nextRegistry,
          fetch,
        })
      else oldRegistry.remove(refs[0]!.id)
      const nextRefs = nextRegistry.register([new File(['NEW-FIXTURE'], 'new.txt')])
      fetch
        .mockResolvedValueOnce(tool('read_attachment', { index: 0 }, 'new-read'))
        .mockResolvedValueOnce(tool('append', { text: ' NEW' }, 'new-edit'))
        .mockResolvedValueOnce(response('New complete'))
      const completed = await session.send({ text: 'Read new and append', attachments: nextRefs })
      expect(completed).toMatchObject({ outcome: 'finished' })
      expect(completed.receipts).toHaveLength(1)
      expect(nextEditor.document()).toBe('base NEW')
      const snapshotBefore = session.snapshot
      pending.resolve(new TextEncoder().encode('OLD-DELAYED-FIXTURE').buffer)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
      expect(session.snapshot).toEqual(snapshotBefore)
      expect(JSON.stringify(fetch.mock.calls)).not.toContain('OLD-DELAYED-FIXTURE')
      expect(JSON.stringify(fetch.mock.calls)).toContain('NEW-FIXTURE')
      expect(fetch).toHaveBeenCalledTimes(4)
    },
  )

  it('a same-label replacement registry cannot confer authority for older opaque IDs', async () => {
    await setConfiguration(config)
    const oldRegistry = createAgentAttachmentRegistry('session')
    const oldRefs = oldRegistry.register([new File(['OLD'], 'same.txt')])
    oldRegistry.dispose()
    const registry = createAgentAttachmentRegistry('session')
    registry.register([new File(['NEW'], 'same.txt')])
    const state = editor()
    const fetch = vi.fn()
    const session = create({
      surface: state.surface,
      sessionId: 'session',
      attachments: registry,
      fetch,
    })
    expect(await session.send({ text: 'Read stale', attachments: oldRefs })).toMatchObject({
      accepted: false,
      outcome: 'error',
    })
    expect(state.surface.beginRun).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })
})
