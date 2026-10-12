// SPDX-License-Identifier: Apache-2.0
// Attachments stay registered for pending sends, the composer and "Use last prompt"
// (docs/spec/ai-local-attachments.md), then release their registry budget.
import { afterEach, expect, it, vi } from 'vitest'
import { createAgentAttachmentRegistry } from '../src/agent-attachments'
import { createAgentPanelModel } from '../src/agent-panel'
import {
  createAgentSession,
  type AgentSession,
  type AgentSessionSnapshot,
} from '../src/agent-session'
import type { AgentPanelEditQueuePort, AgentPanelPreparedBatch } from '../src/agent-panel-queue'
import { forgetConfiguration, setConfiguration } from '../src/settings'
import { config, deferred, editor, response } from './agent-session-fixtures'

vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
vi.mock('@gladoffice/platform', () => ({
  platform: { settings: { get: vi.fn(), set: vi.fn() } },
}))

const sessions: AgentSession[] = []
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose()
  await forgetConfiguration()
})

function fakeSession() {
  let snapshot: AgentSessionSnapshot = {
    status: 'idle',
    access: { available: true, generation: 1 },
    context: null,
    messages: [],
    runs: [],
    runId: null,
    text: '',
    error: null,
    tools: [],
  }
  const listeners = new Set<(value: AgentSessionSnapshot) => void>()
  let runs = 0
  return {
    get snapshot() {
      return snapshot
    },
    subscribe(listener: (value: AgentSessionSnapshot) => void) {
      listeners.add(listener)
      listener(snapshot)
      return () => listeners.delete(listener)
    },
    send: vi.fn(async () => {
      const runId = `run-${++runs}`
      snapshot = { ...snapshot, runId }
      return { accepted: true, runId, outcome: 'finished', text: '', changes: [], error: null }
    }),
    stop: vi.fn(async () => {}),
    clear: vi.fn(async () => true),
    deactivate: vi.fn(async () => {}),
  }
}

const pdf = (name: string) =>
  new File([new Uint8Array(6 * 1024 * 1024)], name, { type: 'application/pdf' })

function setup() {
  const registry = createAgentAttachmentRegistry('s1')
  const released: string[] = []
  const session = fakeSession()
  const model = createAgentPanelModel(session as unknown as AgentSession, {
    prepareAttachments: async (files) =>
      registry.register(files).map(({ id, name }) => ({ id, name })),
    releaseAttachment: (id) => {
      released.push(id)
      registry.remove(id)
    },
  })
  return { registry, released, session, model }
}

it('removing a chip frees its registry budget unless Use last prompt still offers it', async () => {
  const { model, released } = setup()
  for (const name of ['one.pdf', 'two.pdf', 'three.pdf', 'four.pdf']) {
    await model.prepareAttachments([pdf(name)])
    expect(model.snapshot.attachmentError).toBeNull()
    model.removeAttachment(model.snapshot.attachments[0]!.id)
  }
  expect(released).toHaveLength(4)

  // A sent attachment stays registered while "Use last prompt" can restore it.
  await model.prepareAttachments([pdf('sent.pdf')])
  const sent = model.snapshot.attachments[0]!.id
  model.setDraft('Summarize')
  await model.send()
  expect(model.snapshot.attachments).toEqual([])
  expect(released).not.toContain(sent)
  model.restoreLastRequest()
  model.removeAttachment(sent)
  expect(released).not.toContain(sent)
})

it('a newer Send and New chat release the attachments nothing offers any more', async () => {
  const { model, released } = setup()
  await model.prepareAttachments([pdf('first.pdf')])
  const first = model.snapshot.attachments[0]!.id
  model.setDraft('First')
  await model.send()
  await model.prepareAttachments([pdf('second.pdf')])
  const second = model.snapshot.attachments[0]!.id
  model.setDraft('Second')
  await model.send()
  // The last request is now the second one: the first file is offered nowhere.
  expect(released).toEqual([first])
  // New chat forgets the last request; a draft attachment stays.
  await model.prepareAttachments([pdf('draft.pdf')])
  expect(await model.newChat()).toBe(true)
  expect(released).toEqual([first, second])
  expect(model.snapshot.attachments).toHaveLength(1)
})

async function preparingSession(queue?: AgentPanelEditQueuePort) {
  await setConfiguration(config)
  const registry = createAgentAttachmentRegistry('session')
  const state = editor()
  let requests = 0
  const fetch = vi.fn(async () => {
    requests++
    if (requests % 2 === 0) return response('Read note.txt')
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: '',
              tool_calls: [
                {
                  id: `read-${requests}`,
                  function: { name: 'read_attachment', arguments: '{"index":0}' },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      }),
    )
  })
  const session = createAgentSession({
    surface: state.surface,
    sessionId: 'session',
    attachments: registry,
    fetch,
  })
  sessions.push(session)
  const model = createAgentPanelModel(session, {
    prepareAttachments: async (files) => registry.register(files),
    releaseAttachment: (id) => registry.remove(id),
    ...(queue ? { editQueue: { port: queue } } : {}),
  })
  await model.prepareAttachments([new File(['LOCAL_RETAINED_CONTENT'], 'note.txt')])
  const attachment = model.snapshot.attachments[0]!
  return { registry, state, fetch, session, model, attachment }
}

it('removing an attachment during Send preparation keeps Use last prompt readable', async () => {
  const { state, fetch, model, session, attachment, registry } = await preparingSession()
  const inspection = deferred<void>()
  vi.mocked(state.surface.inspect).mockImplementationOnce(async (input) => {
    await inspection.promise
    return { ok: true, value: state.context(input.selectionId) }
  })
  model.setDraft('Read my file')
  const sending = model.send()
  await vi.waitFor(() => expect(state.surface.inspect).toHaveBeenCalledOnce())
  model.removeAttachment(attachment.id)
  inspection.resolve()
  await sending
  expect(session.snapshot.text).toBe('Read note.txt')

  model.restoreLastRequest()
  expect(model.snapshot.attachments).toEqual([attachment])
  await model.send()
  expect(model.snapshot.notice).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(JSON.stringify(fetch.mock.calls[3])).toContain('LOCAL_RETAINED_CONTENT')
  expect(session.snapshot.text).toBe('Read note.txt')

  await model.newChat()
  expect(() => registry.capture('session', [attachment.id])).toThrow()
  model.dispose()
})

it('removing an attachment during queued preparation keeps the submitted file readable', async () => {
  const preparation = deferred<AgentPanelPreparedBatch | null>()
  const queue: AgentPanelEditQueuePort = {
    snapshot: {
      items: [{ id: 'edit', summary: 'Passage', instruction: 'Use my file', live: true }],
      maxItems: 20,
      maxInstructionLength: 500,
    },
    subscribe: () => () => {},
    locate: vi.fn(),
    editInstruction: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
    prepareBatch: () => preparation.promise,
    consume: vi.fn(),
    releaseBatch: vi.fn(),
  }
  const { fetch, model, session, attachment, registry } = await preparingSession(queue)
  const sending = model.sendEditQueue()
  expect(model.snapshot.queuePreparing).toBe(true)
  model.removeAttachment(attachment.id)
  preparation.resolve({
    id: 'batch',
    selectionId: 'passage',
    instruction: 'Use my file',
    displayText: 'Passage: Use my file',
    itemIds: ['edit'],
  })
  await sending

  expect(model.snapshot.queueError).toBe(false)
  expect(session.snapshot.text).toBe('Read note.txt')
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(fetch.mock.calls[1])).toContain('LOCAL_RETAINED_CONTENT')
  expect(queue.consume).toHaveBeenCalledExactlyOnceWith('batch')
  expect(() => registry.capture('session', [attachment.id])).toThrow()
  model.dispose()
})
