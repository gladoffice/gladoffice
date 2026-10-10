// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentContext, AgentLaunchRequest, Reply } from '@gladoffice/platform'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { createAgentPanelModel, type AgentPanelModel } from '../src/agent-panel'
import { createAgentPanelLauncher } from '../src/agent-panel-launch'
import { forgetConfiguration, setConfiguration } from '../src/settings'
vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
import { config, deferred, editor, response } from './agent-session-fixtures'
const sessions: AgentSession[] = []
const models: AgentPanelModel[] = []
const request = (extra: Partial<AgentLaunchRequest> = {}): AgentLaunchRequest => ({
  requestId: 'action-1',
  sessionId: 'session',
  intent: 'send-preset',
  selectionId: 'captured',
  presetId: 'rewrite',
  ...extra,
})
async function setup() {
  await setConfiguration(config)
  const source = editor()
  const fetch = vi.fn().mockImplementation(async () => response('Done'))
  const session = createAgentSession({ surface: source.surface, sessionId: 'session', fetch })
  sessions.push(session)
  const model = createAgentPanelModel(session)
  models.push(model)
  const onOpen = vi.fn()
  const resolvePreset = vi.fn((id: string) =>
    id === 'rewrite'
      ? {
          id,
          label: 'Rewrite',
          prompt: 'Trusted rewrite',
          requiresSelection: true,
        }
      : undefined,
  )
  const launcher = createAgentPanelLauncher({
    sessionId: 'session',
    sourceGeneration: 1,
    session,
    model,
    resolvePreset,
    onOpen,
  })
  return { source, fetch, session, model, onOpen, resolvePreset, launcher }
}
afterEach(async () => {
  for (const model of models.splice(0)) model.dispose()
  for (const session of sessions.splice(0)) await session.dispose()
  store.get.mockReset()
  store.set.mockReset()
  await forgetConfiguration()
})
it('compose captures exact selection and fills trusted preset without a provider request', async () => {
  const { launcher, model, fetch, source, onOpen } = await setup()
  expect(await launcher.launch(request({ intent: 'compose' }))).toEqual({
    ok: true,
    value: { kind: 'composed' },
  })
  expect(model.snapshot.draft).toBe('Trusted rewrite')
  expect(model.snapshot.queue).toEqual([
    expect.objectContaining({ selectionId: 'captured', summary: 'captured captured' }),
  ])
  expect(source.surface.inspect).toHaveBeenCalledWith(
    expect.objectContaining({ selectionId: 'captured' }),
  )
  expect(onOpen).toHaveBeenCalledOnce()
  expect(fetch).not.toHaveBeenCalled()
})
it('explicit preset sends exactly once without consuming unrelated drafts, attachments or queues', async () => {
  const { launcher, model, fetch, source } = await setup()
  model.setDraft('Keep my draft')
  model.enqueue({ id: 'other', selectionId: 'other-selection', summary: 'Other' })
  model.addAttachments([{ id: 'other-file', name: 'mine.txt' }])
  expect(await launcher.launch(request())).toMatchObject({
    ok: true,
    value: { kind: 'sent', run: { accepted: true } },
  })
  expect(fetch).toHaveBeenCalledOnce()
  expect(source.surface.inspect).toHaveBeenCalledOnce()
  expect(source.surface.beginRun).toHaveBeenCalledWith(
    expect.objectContaining({ attachmentIds: [] }),
  )
  expect(model.snapshot.draft).toBe('Keep my draft')
  expect(model.snapshot.queue).toHaveLength(1)
  expect(model.snapshot.attachments).toHaveLength(1)
})
it.each([
  { sessionId: 'other' },
  { requestId: '' },
  { presetId: 'unknown' },
  { selectionId: undefined },
  { presetId: undefined },
  { intent: 'invalid' },
])('invalid launch %j leaves existing draft intact and sends nothing', async (extra) => {
  const { launcher, model, fetch, source, onOpen } = await setup()
  model.setDraft('Keep')
  const result = await launcher.launch(request(extra as Partial<AgentLaunchRequest>))
  expect(result.ok).toBe(false)
  expect(model.snapshot.draft).toBe('Keep')
  expect(source.surface.inspect).not.toHaveBeenCalled()
  expect(onOpen).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})
it('identical pending and completed replay has one outcome; a new explicit action may send again', async () => {
  const { launcher, fetch, onOpen } = await setup()
  const first = launcher.launch(request())
  expect(launcher.launch(request())).toBe(first)
  expect((await first).ok).toBe(true)
  expect(launcher.launch(request())).toBe(first)
  expect((await launcher.launch(request({ requestId: 'action-2' }))).ok).toBe(true)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(onOpen).toHaveBeenCalledTimes(2)
})
it('changed payload cannot reuse an accepted identity', async () => {
  const { launcher, fetch } = await setup()
  await launcher.launch(request())
  expect(await launcher.launch(request({ selectionId: 'other' }))).toMatchObject({
    ok: false,
    code: 'invalid',
  })
  expect(fetch).toHaveBeenCalledOnce()
})
it('freezes incoming payload before asynchronous selection inspection', async () => {
  const { launcher, source, model } = await setup()
  const action = request({ intent: 'compose' })
  const pending = launcher.launch(action)
  action.selectionId = 'other'
  action.intent = 'send-preset'
  await pending
  expect(source.surface.inspect).toHaveBeenCalledWith(
    expect.objectContaining({ selectionId: 'captured' }),
  )
  expect(model.snapshot.draft).toBe('Trusted rewrite')
})
it('wrong source and expired exact selection cannot fall back to whole-document send', async () => {
  const { launcher, source, fetch } = await setup()
  vi.mocked(source.surface.inspect).mockResolvedValueOnce({
    ok: true,
    value: { ...source.context('captured'), stamp: { ...source.stamp(), sourceGeneration: 2 } },
  })
  expect(await launcher.launch(request())).toMatchObject({ ok: false, code: 'stale' })
  vi.mocked(source.surface.inspect).mockResolvedValueOnce({
    ok: false,
    code: 'expired',
    message: 'private details',
  })
  const result = await launcher.launch(request({ requestId: 'action-2' }))
  expect(result).toMatchObject({ ok: false, code: 'expired' })
  expect(JSON.stringify(result)).not.toContain('private details')
  expect(fetch).not.toHaveBeenCalled()
})
it('deactivation and reactivation cannot revive an in-flight launch', async () => {
  const { launcher, source, fetch, model } = await setup()
  const gate = deferred<Reply<AgentContext>>()
  vi.mocked(source.surface.inspect).mockReturnValueOnce(gate.promise)
  const launching = launcher.launch(request())
  await vi.waitFor(() => expect(source.surface.inspect).toHaveBeenCalledOnce())
  await launcher.deactivate()
  launcher.activate()
  gate.resolve({ ok: true, value: source.context('captured') })
  expect((await launching).ok).toBe(false)
  expect(model.snapshot.queue).toEqual([])
  expect(fetch).not.toHaveBeenCalled()
})
it('provider generation change during inspection rejects before opening or sending', async () => {
  const { launcher, source, fetch, onOpen } = await setup()
  const gate = deferred<Reply<AgentContext>>()
  vi.mocked(source.surface.inspect).mockReturnValueOnce(gate.promise)
  const launching = launcher.launch(request())
  await vi.waitFor(() => expect(source.surface.inspect).toHaveBeenCalledOnce())
  await setConfiguration({ ...config, model: 'changed' })
  gate.resolve({ ok: true, value: source.context('captured') })
  expect((await launching).ok).toBe(false)
  expect(onOpen).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})
it('reentrant close during panel open prevents Send and preserves draft', async () => {
  const { launcher, fetch, model, onOpen } = await setup()
  model.setDraft('Keep')
  onOpen.mockImplementation(() => {
    void launcher.deactivate()
  })
  expect((await launcher.launch(request())).ok).toBe(false)
  expect(model.snapshot.draft).toBe('Keep')
  expect(fetch).not.toHaveBeenCalled()
})
it('editor mutation between inspection and begin rejects without refreshing scope or consuming drafts', async () => {
  const { launcher, source, fetch, model, onOpen } = await setup()
  model.setDraft('Keep')
  onOpen.mockImplementation(() => source.editManually('User change'))
  expect((await launcher.launch(request())).ok).toBe(false)
  expect(model.snapshot.draft).toBe('Keep')
  expect(source.surface.inspect).toHaveBeenCalledOnce()
  expect(fetch).not.toHaveBeenCalled()
})
it('disposed launchers never reactivate, inspect or send', async () => {
  const { launcher, source, fetch } = await setup()
  await launcher.dispose()
  expect(launcher.activate()).toBe(false)
  expect(await launcher.launch(request())).toMatchObject({ ok: false, code: 'disposed' })
  expect(source.surface.inspect).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})
it('a draft edited during pending compose inspection is not overwritten', async () => {
  const { launcher, source, model, fetch } = await setup()
  model.setDraft('Original')
  const gate = deferred<Reply<AgentContext>>()
  vi.mocked(source.surface.inspect).mockReturnValueOnce(gate.promise)
  const launching = launcher.launch(request({ intent: 'compose' }))
  await vi.waitFor(() => expect(source.surface.inspect).toHaveBeenCalledOnce())
  model.setDraft('Newer user draft')
  gate.resolve({ ok: true, value: source.context('captured') })
  expect((await launching).ok).toBe(false)
  expect(model.snapshot.draft).toBe('Newer user draft')
  expect(model.snapshot.queue).toHaveLength(0)
  expect(fetch).not.toHaveBeenCalled()
})
it('busy session rejects launch without composer changes or an additional provider request', async () => {
  const { launcher, source, model, fetch, session } = await setup()
  const gate = deferred<Reply<AgentContext>>()
  vi.mocked(source.surface.inspect).mockReturnValueOnce(gate.promise)
  const sending = session.send({ text: 'Existing run' })
  model.setDraft('Keep')
  expect(await launcher.launch(request())).toMatchObject({ ok: false, code: 'conflict' })
  gate.resolve({ ok: true, value: source.context() })
  await sending
  expect(model.snapshot.draft).toBe('Keep')
  expect(fetch).toHaveBeenCalledOnce()
})
it('an editor error or failing view callback does not expose private details', async () => {
  const { launcher, source, model, onOpen, fetch } = await setup()
  model.setDraft('Keep')
  vi.mocked(source.surface.inspect).mockRejectedValueOnce(new Error('private inspect'))
  expect(JSON.stringify(await launcher.launch(request()))).not.toContain('private inspect')
  onOpen.mockImplementation(() => {
    throw new Error('private view')
  })
  expect(JSON.stringify(await launcher.launch(request({ requestId: 'action-2' })))).not.toContain(
    'private view',
  )
  expect(model.snapshot.draft).toBe('Keep')
  expect(fetch).not.toHaveBeenCalled()
})
it('caps new identities without evicting or changing a known exact replay', async () => {
  const { launcher, source, fetch } = await setup()
  const firstRequest = request({ presetId: 'unknown', requestId: 'known-0' })
  const first = launcher.launch(firstRequest)
  for (let i = 1; i < 256; i++)
    await launcher.launch(request({ presetId: 'unknown', requestId: `known-${i}` }))
  const next = request({ requestId: 'overflow' })
  expect(await launcher.launch(next)).toMatchObject({ ok: false, code: 'expired' })
  expect(launcher.launch(firstRequest)).toBe(first)
  expect(await first).toMatchObject({ ok: false, code: 'invalid' })
  expect(await launcher.launch({ ...firstRequest, presetId: 'rewrite' })).toMatchObject({
    ok: false,
    code: 'invalid',
  })
  expect(source.surface.inspect).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it('compose carries a typed instruction into the draft without a provider request', async () => {
  const { launcher, model, fetch, onOpen } = await setup()
  expect(
    await launcher.launch(
      request({ intent: 'compose', presetId: undefined, instruction: '  Make it formal  ' }),
    ),
  ).toEqual({ ok: true, value: { kind: 'composed' } })
  expect(model.snapshot.draft).toBe('Make it formal')
  expect(model.snapshot.queue).toEqual([expect.objectContaining({ selectionId: 'captured' })])
  expect(onOpen).toHaveBeenCalledOnce()
  expect(fetch).not.toHaveBeenCalled()
})
it('send launches the typed instruction once with the captured selection', async () => {
  const { launcher, model, fetch, source } = await setup()
  model.setDraft('Keep my draft')
  const result = await launcher.launch(
    request({ intent: 'send', presetId: undefined, instruction: 'Make it formal' }),
  )
  expect(result).toMatchObject({ ok: true, value: { kind: 'sent', run: { accepted: true } } })
  expect(fetch).toHaveBeenCalledOnce()
  expect(String(fetch.mock.calls[0][1].body)).toContain('Make it formal')
  expect(source.surface.inspect).toHaveBeenCalledWith(
    expect.objectContaining({ selectionId: 'captured' }),
  )
  expect(model.snapshot.draft).toBe('Keep my draft')
})
it.each([
  { intent: 'send', presetId: undefined },
  { intent: 'send', instruction: 'x' },
  { intent: 'compose', instruction: 'x' },
  { intent: 'send-preset', instruction: 'x' },
  { intent: 'send', presetId: undefined, instruction: '   ' },
  { intent: 'send', presetId: undefined, instruction: 'x'.repeat(4097) },
  { intent: 'send', presetId: undefined, instruction: 7 },
])(
  'instruction and preset cannot be combined and oversize instructions are refused %#',
  async (extra) => {
    const { launcher, fetch, source, onOpen } = await setup()
    const result = await launcher.launch(request(extra as Partial<AgentLaunchRequest>))
    expect(result).toMatchObject({ ok: false, code: 'invalid' })
    expect(source.surface.inspect).not.toHaveBeenCalled()
    expect(onOpen).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  },
)
it('selection-text presets substitute the captured selection after inspection', async () => {
  const { launcher, model, fetch, resolvePreset } = await setup()
  resolvePreset.mockImplementation((id: string) =>
    id === 'synonyms'
      ? {
          id,
          label: 'Synonyms',
          prompt: 'Synonyms for "{text}"?',
          requiresSelection: true,
          selectionText: true,
        }
      : undefined,
  )
  expect(await launcher.launch(request({ intent: 'compose', presetId: 'synonyms' }))).toMatchObject(
    { ok: true },
  )
  expect(model.snapshot.draft).toBe('Synonyms for "captured captured"?')
  expect(
    await launcher.launch(
      request({ requestId: 'action-2', presetId: 'synonyms', selectionId: undefined }),
    ),
  ).toMatchObject({ ok: false, code: 'invalid' })
  expect(fetch).not.toHaveBeenCalled()
})
