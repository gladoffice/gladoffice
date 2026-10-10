// SPDX-License-Identifier: Apache-2.0
// Mock-provider shared runtime over a real MessageChannel, real Univer and the real strong host.
import { MessageChannel } from 'node:worker_threads'
import { afterEach, expect, it, vi } from 'vitest'
import { createAgentSession } from '@gladoffice/ai-web/agent-session'
import { forgetConfiguration, getAgentAccess, setConfiguration } from '@gladoffice/ai-web/settings'
import { createAgentRpcClient, createAgentRpcServer } from '@gladoffice/platform'
import { mixedFixture, mixedFixtures, text } from './shared-agent-mixed-fixture'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  platform: { settings: store },
}))
afterEach(async () => {
  mixedFixtures.splice(0).forEach((fixture) => fixture.dispose())
  await forgetConfiguration()
  store.get.mockReset()
  store.set.mockReset()
})
const reply = (message: Record<string, unknown>, finish: string) =>
  new Response(JSON.stringify({ choices: [{ message, finish_reason: finish }] }))

it('shared runtime sends a mixed Sheets run and reconciles its whole-run undo after a lost output acknowledgement', async () => {
  const m = mixedFixture({ access: getAgentAccess })
  let lose = true
  m.hooks.undoOutputs = async (request, next) => {
    const result = await next(request)
    if (lose) {
      lose = false
      throw new Error('Inner host reply was lost after actual removal')
    }
    return result
  }
  const { port1, port2 } = new MessageChannel()
  const server = createAgentRpcServer({
    sessionId: 'tab',
    surface: () => m.source,
    send: (message) => port2.postMessage(message),
  })
  const client = createAgentRpcClient({
    sessionId: 'tab',
    send: (message) => port1.postMessage(message),
    timeoutMs: 5000,
  })
  port1.on('message', (message) => client.receive(message))
  port2.on('message', (message) => server.receive(message))
  let calls = 0
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    ++calls === 1
      ? reply(
          {
            content: '',
            tool_calls: [
              {
                id: 'edit',
                function: {
                  name: 'propose_operations',
                  arguments: JSON.stringify({
                    summary: 'Update input',
                    operations: [{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }],
                  }),
                },
              },
              {
                id: 'export',
                function: {
                  name: 'create_document',
                  arguments: JSON.stringify({ type: 'csv', sheetId: 'data', title: 'Inputs' }),
                },
              },
            ],
          },
          'tool_calls',
        )
      : reply({ content: 'Updated the input and created an unsaved CSV.' }, 'stop'),
  )
  const agent = createAgentSession({ sessionId: 'tab', surface: client.surface, fetch })
  try {
    await setConfiguration({
      provider: 'openai',
      model: 'mock',
      apiKey: 'KEY_SENTINEL',
      remember: false,
    })
    const result = await agent.send({ text: 'Set the input to 7 and export the sheet.' })
    expect(result.outcome, JSON.stringify(result)).toBe('finished')
    expect(result.receipts.map((receipt) => receipt.kind).sort()).toEqual([
      'new-document',
      'source-edit',
    ])
    expect(m.targets).toHaveLength(1)
    expect(text(m.targets[0]!.file)).toContain('7')
    m.cell('data', 'E5').setValue('Manual later')
    // Undo is local: it needs no provider.
    await forgetConfiguration()
    expect(await agent.undo({ runId: result.runId })).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    expect(m.targets[0]!.closed).toBe(true)
    expect(m.cell('data', 'A1').getValue()).toBe(2)
    expect(m.barrier()).toBe(1)
    expect(m.sourceSaveAllowed()).toBe(false)
    await agent.reconcile()
    expect(agent.snapshot.status).toBe('idle')
    expect([...agent.snapshot.undoneReceiptIds].sort()).toEqual(
      result.receipts.map((receipt) => receipt.id).sort(),
    )
    expect(m.calls.reserve).toHaveLength(1)
    expect(m.calls.undo).toHaveLength(2)
    expect(m.calls.undo[0]).toEqual(m.calls.undo[1])
    expect(m.cell('data', 'A1').getValue()).toBe(2)
    expect(m.cell('data', 'E5').getValue()).toBe('Manual later')
    expect(m.barrier()).toBe(0)
    expect(m.sourceSaveAllowed()).toBe(true)
    expect(JSON.stringify(agent.snapshot)).not.toContain('KEY_SENTINEL')
    expect(fetch).toHaveBeenCalledTimes(2)
  } finally {
    await agent.dispose()
    server.dispose()
    client.dispose()
    port1.close()
    port2.close()
  }
})
