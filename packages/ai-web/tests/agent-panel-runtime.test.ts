// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import type { AgentContext, AgentSurface } from '@gladoffice/platform'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { createAgentPanelModel, type AgentPanelModel } from '../src/agent-panel'
import { agentPanelEnglish } from '../src/agent-panel-strings'
import { agentPanelQueueEnglish } from '../src/agent-panel-queue-strings'
import { forgetConfiguration, setConfiguration } from '../src/settings'
import PanelHost from './agent-panel-host/PanelHost.svelte'

vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const config = {
  provider: 'openai' as const,
  apiKey: 'PRIVATE_PANEL_KEY_SENTINEL',
  model: 'test',
  remember: false,
}
const mounted: ReturnType<typeof mount>[] = []
const sessions: AgentSession[] = []
const models: AgentPanelModel[] = []
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component)
  for (const model of models.splice(0)) model.dispose()
  for (const session of sessions.splice(0)) await session.dispose()
  await forgetConfiguration()
  store.get.mockReset()
  store.set.mockReset()
  document.body.replaceChildren()
})
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
function response(text: string, toolCount = 0) {
  return new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: text,
            ...(toolCount
              ? {
                  tool_calls: Array.from({ length: toolCount }, (_, i) => ({
                    id: `call-${i}`,
                    function: {
                      name: 'append',
                      arguments: JSON.stringify({ text: ` edit-${i + 1}` }),
                    },
                  })),
                }
              : {}),
          },
          finish_reason: toolCount ? 'tool_calls' : 'stop',
        },
      ],
    }),
  )
}
/** Contract fixture, not a production editor or evidence of real editor undo parity. */
function editor() {
  let edits: string[] = []
  const runs = new Map<string, number>()
  let latest: string | null = null
  const held = { end: null as ReturnType<typeof deferred<void>> | null }
  const context = (selectionId?: string): AgentContext => ({
    document: 'Document content',
    selection: selectionId ? { id: selectionId, summary: 'Captured selection' } : null,
    manifest: {
      domain: 'pdf',
      systemPrompt: 'Trusted editor prompt',
      tools: [
        {
          name: 'append',
          description: 'Append text',
          inputSchema: {
            type: 'object',
            required: ['text'],
            properties: { text: { type: 'string' } },
          },
        },
      ],
    },
  })
  const surface: AgentSurface = {
    inspect: vi.fn<AgentSurface['inspect']>(async (request) => ({
      ok: true,
      value: context(request.selectionId),
    })),
    beginRun: vi.fn<AgentSurface['beginRun']>(async () => ({ ok: true, value: null })),
    execute: vi.fn<AgentSurface['execute']>(async (request) => {
      edits = [...edits, String(request.call.input.text)]
      runs.set(request.runId, (runs.get(request.runId) ?? 0) + 1)
      latest = request.runId
      return {
        ok: true,
        value: {
          output: 'Applied successfully',
          summary: `Applied${request.call.input.text}`,
          mutated: true,
        },
      }
    }),
    endRun: vi.fn<AgentSurface['endRun']>(async () => {
      if (held.end) await held.end.promise
      return { ok: true, value: null }
    }),
    undoRun: vi.fn<AgentSurface['undoRun']>(async (request) => {
      const count = runs.get(request.runId)
      if (!count) return { ok: true, value: 'gone' }
      if (latest !== request.runId) return { ok: true, value: 'not-latest' }
      edits = edits.slice(0, -count)
      runs.delete(request.runId)
      latest = null
      return { ok: true, value: 'undone' }
    }),
  }
  return { surface, held, content: () => `base${edits.join('')}` }
}
function setup(
  fetch: typeof globalThis.fetch,
  surface: AgentSurface,
  options: Parameters<typeof createAgentPanelModel>[1] = {},
) {
  const session = createAgentSession({ surface, sessionId: 'panel-session', fetch })
  sessions.push(session)
  const model = createAgentPanelModel(session, options)
  models.push(model)
  const target = document.createElement('div')
  document.body.append(target)
  const component = mount(PanelHost, {
    target,
    props: {
      initial: {
        model,
        lang: 'en',
        theme: 'light',
        strings: agentPanelEnglish,
        queueStrings: agentPanelQueueEnglish,
      },
    },
  })
  mounted.push(component)
  flushSync()
  return { session, model, component, ui: within(target), target }
}
async function until(assertion: () => void) {
  await vi.waitFor(() => {
    flushSync()
    assertion()
  })
}

it('real mocked AgentSession sends only after explicit UI submission', async () => {
  const fetch = vi.fn().mockResolvedValue(response('Finished'))
  const { surface } = editor()
  const { session, model, component, ui, target } = setup(fetch, surface)
  expect(target.querySelector('button')).toBeNull()
  await session.inspect({ selectionId: 'selection-original' })
  await setConfiguration(config)
  model.enqueue({
    id: 'queue-1',
    selectionId: 'selection-original',
    summary: 'Original target',
    prompt: 'Summarize selection',
  })
  model.selectQueued('queue-1')
  model.addAttachments([
    { id: 'image-1', name: 'diagram.png', image: { mime: 'image/png', base64: 'AA==' } },
  ])
  component.update({ lang: 'ar', theme: 'dark' })
  flushSync()
  expect(fetch).not.toHaveBeenCalled()
  fireEvent.click(ui.getByRole('button', { name: 'Send' }))
  await until(() => expect(ui.getByText('Finished')).toBeTruthy())
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(surface.beginRun).toHaveBeenCalledWith(
    expect.objectContaining({ attachmentIds: ['image-1'] }),
  )
  expect(session.snapshot.context?.selection?.id).toBe('selection-original')
  expect(JSON.parse(fetch.mock.calls[0][1].body).messages).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        role: 'user',
        content: expect.arrayContaining([expect.objectContaining({ type: 'image_url' })]),
      }),
    ]),
  )
  expect(target.textContent).not.toContain(config.apiKey)
  expect(JSON.stringify(session.snapshot)).not.toContain(config.apiKey)
})

it('real mocked runtime forwards Undo run without provider traffic', async () => {
  await setConfiguration(config)
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response('', 2))
    .mockResolvedValueOnce(response('Updated'))
  const fixture = editor()
  const { model, ui, session } = setup(fetch, fixture.surface)
  model.setDraft('Apply two changes')
  flushSync()
  fireEvent.click(ui.getByRole('button', { name: 'Send' }))
  await until(() => expect(ui.getByRole('button', { name: 'Undo run' })).toBeTruthy())
  await until(() => expect(session.snapshot.status).toBe('idle'))
  expect(fixture.content()).toBe('base edit-1 edit-2')
  expect(ui.getAllByText('Applied edit-1').length).toBeGreaterThan(0)
  expect(ui.getAllByText('Applied edit-2').length).toBeGreaterThan(0)
  await forgetConfiguration()
  flushSync()
  expect(ui.queryByRole('button', { name: 'Send' })).toBeNull()
  fireEvent.click(ui.getByRole('button', { name: 'Undo run' }))
  await until(() => expect(fixture.content()).toBe('base'))
  await until(() => expect(ui.getAllByText(agentPanelEnglish.undone).length).toBeGreaterThan(0))
  expect(fixture.surface.undoRun).toHaveBeenCalledOnce()
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('real runtime Stop keeps a committed change while the editor ends the run', async () => {
  await setConfiguration(config)
  const next = deferred<Response>()
  const fetch = vi.fn().mockResolvedValueOnce(response('', 1)).mockReturnValueOnce(next.promise)
  const fixture = editor()
  fixture.held.end = deferred<void>()
  const { model, ui, session } = setup(fetch, fixture.surface)
  model.setDraft('Apply a change')
  flushSync()
  fireEvent.click(ui.getByRole('button', { name: 'Send' }))
  await until(() => expect(fixture.content()).toBe('base edit-1'))
  fireEvent.click(ui.getByRole('button', { name: 'Stop' }))
  flushSync()
  expect(session.snapshot.status).toBe('stopping')
  expect(ui.getByRole('status').textContent).toContain('checking completed changes')
  fixture.held.end.resolve()
  await until(() => expect(session.snapshot.status).toBe('idle'))
  expect(ui.getByRole('button', { name: 'Undo run' })).toBeTruthy()
  expect(fixture.content()).toBe('base edit-1')
  next.resolve(response('Late response'))
  await Promise.resolve()
  expect(ui.queryByText('Late response')).toBeNull()
})

it('one batch UI Send preserves queue-order echo and bottom-up model instruction', async () => {
  await setConfiguration(config)
  const fetch = vi.fn().mockResolvedValue(response('Batch completed'))
  const fixture = editor()
  const listeners = new Set<(value: any) => void>()
  const port = {
    snapshot: {
      items: [
        { id: 'top', summary: 'Top passage', instruction: 'Edit top', live: true },
        { id: 'bottom', summary: 'Bottom passage', instruction: 'Edit bottom', live: true },
        { id: 'orphan', summary: 'Gone passage', instruction: 'Edit missing', live: false },
      ],
      maxItems: 20,
      maxInstructionLength: 500,
    },
    subscribe(listener: (value: any) => void) {
      listeners.add(listener)
      listener(this.snapshot)
      return () => {
        listeners.delete(listener)
      }
    },
    locate: vi.fn(),
    editInstruction: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
    prepareBatch: vi.fn(async () => ({
      id: 'batch',
      selectionId: 'captured-multi-range',
      instruction: 'BOTTOM FIRST\nTOP SECOND',
      displayText: 'TOP DISPLAY\nBOTTOM DISPLAY',
      itemIds: ['top', 'bottom', 'orphan'],
    })),
    consume: vi.fn(() => {
      port.snapshot = { ...port.snapshot, items: [] }
      for (const listener of listeners) listener(port.snapshot)
    }),
    releaseBatch: vi.fn(),
  }
  const { ui, model, session, target } = setup(fetch, fixture.surface, {
    editQueue: { port, confirmClear: async () => false },
  })
  model.setDraft('Unrelated composer draft')
  flushSync()
  expect(fetch).not.toHaveBeenCalled()
  fireEvent.click(ui.getByRole('button', { name: 'Send queued edits' }))
  await until(() => expect(ui.getByText('Batch completed')).toBeTruthy())
  await until(() => expect(port.releaseBatch).toHaveBeenCalledWith('batch'))
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fixture.surface.inspect).toHaveBeenCalledWith(
    expect.objectContaining({ selectionId: 'captured-multi-range' }),
  )
  expect(port.consume).toHaveBeenCalledExactlyOnceWith('batch')
  expect(target.textContent).toContain('TOP DISPLAY\nBOTTOM DISPLAY')
  expect(target.textContent).not.toContain('BOTTOM FIRST')
  expect(target.textContent).not.toContain('Untrusted document context')
  expect(JSON.stringify(session.snapshot.messages)).toContain('BOTTOM FIRST')
  expect(fetch.mock.calls[0][1].body).toContain('BOTTOM FIRST')
  expect((ui.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Unrelated composer draft')
})
