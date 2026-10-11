// SPDX-License-Identifier: Apache-2.0
// The panel releases a registered attachment once neither the composer nor "Use last
// prompt" offers it (docs/spec/ai-local-attachments.md), so a tab never fills its
// registry with files the user can no longer see or remove.
import { expect, it, vi } from 'vitest'
import { createAgentAttachmentRegistry } from '../src/agent-attachments'
import { createAgentPanelModel } from '../src/agent-panel'
import type { AgentSession, AgentSessionSnapshot } from '../src/agent-session'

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
