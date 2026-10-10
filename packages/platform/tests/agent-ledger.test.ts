// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { AgentLedgerError, createAgentLedger, type AgentLedgerHost } from '../src/agent-ledger'
import type { DocumentStamp, Reply } from '../src/agent'

/** A list of words edited by an `append` tool; undo pops while the tail matches. */
function fixture(sessionId = 'mount-a') {
  const state = { words: ['one'], revision: 0, edit: true, generation: 1 }
  const host: AgentLedgerHost<string, string> = {
    domain: 'text',
    systemPrompt: 'Edit the words.',
    catalogRevision: 'test-1',
    current: () => ({
      sessionId,
      sourceGeneration: state.generation,
      revision: String(state.revision),
    }),
    permissions: () => ({ read: true, edit: state.edit }),
    selection: () => state.words.at(-1) ?? null,
    summarize: (word) => `word ${word}`,
    document: () => state.words.join(' '),
    tools: (allowed) => [
      {
        tool: { name: 'read', description: 'Read', inputSchema: { type: 'object' } },
        effect: 'read',
        undo: 'none',
      },
      ...(allowed.edit
        ? [
            {
              tool: { name: 'append', description: 'Append', inputSchema: { type: 'object' } },
              effect: 'source-edit' as const,
              undo: 'tail-only' as const,
            },
          ]
        : []),
    ],
    execute(call, { guard, commit, selection }) {
      if (call.name === 'read')
        return { output: `${state.words.join(' ')} (${selection})`, summary: 'Read' }
      const word = String(call.input.word)
      if (!word) return { output: 'empty', isError: true, summary: 'Rejected' }
      guard()
      state.words.push(word)
      state.revision++
      commit({ summary: `Append ${word}`, inverse: word, undo: 'tail-only' })
      return { output: 'ok', summary: `Append ${word}` }
    },
    undo(inverses, guard) {
      guard()
      if (inverses.some((word, i) => state.words.at(-1 - i) !== word))
        throw new AgentLedgerError('conflict', 'later edits')
      state.words.splice(state.words.length - inverses.length)
      state.revision++
    },
  }
  const surface = createAgentLedger({ sessionId, host })
  let n = 0
  const request = () => ({ requestId: `req-${++n}`, sessionId })
  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  async function begin(runId = 'run-1') {
    value(await surface.setAccess({ generation: 1, available: true }))
    const context = value(await surface.inspect(request()))
    value(
      await surface.beginRun({
        ...request(),
        runId,
        contextId: context.contextId,
        expected: context.stamp,
        policyRevision: context.manifest.policyRevision,
        accessGeneration: 1,
        attachmentIds: [],
      }),
    )
    return context
  }
  const call = (runId: string, operationId: string, expected: DocumentStamp, word: string) =>
    surface.execute({
      ...request(),
      runId,
      operationId,
      expected,
      call: { id: operationId, name: 'append', input: { word } },
    })
  return { state, surface, request, value, begin, call }
}

describe('agent ledger', () => {
  it('records receipts, replays an operation once and undoes the whole run', async () => {
    const { state, surface, request, value, begin, call } = fixture()
    const context = await begin()
    expect(context.manifest.tools.map((t) => t.tool.name)).toEqual(['read', 'append'])
    expect(context.selection?.summary).toBe('word one')
    const first = value(await call('run-1', 'op-1', context.stamp, 'two'))
    expect(first.execution.mutated).toBe(true)
    expect(first.receipts).toHaveLength(1)
    // the same operation ID returns the same receipt without another edit
    const replay = value(await call('run-1', 'op-1', context.stamp, 'two'))
    expect(replay.receipts[0]!.id).toBe(first.receipts[0]!.id)
    expect(state.words).toEqual(['one', 'two'])
    // changed arguments under the same operation ID are rejected
    const changed = await call('run-1', 'op-1', context.stamp, 'other')
    expect(changed.ok).toBe(false)
    // a stale expected stamp is rejected without an edit
    const stale = await call('run-1', 'op-2', context.stamp, 'three')
    expect(stale).toMatchObject({ ok: false, code: 'stale' })
    value(await call('run-1', 'op-3', first.current, 'three'))
    const ended = value(await surface.endRun({ ...request(), runId: 'run-1', outcome: 'finished' }))
    expect(ended.receipts).toHaveLength(2)
    const now = value(await surface.inspect(request())).stamp
    const undone = value(
      await surface.undo({ ...request(), target: { runId: 'run-1' }, expected: now }),
    )
    expect(undone.status).toBe('undone')
    expect(undone.undoneReceiptIds).toHaveLength(2)
    expect(state.words).toEqual(['one'])
    const again = value(
      await surface.undo({ ...request(), target: { runId: 'run-1' }, expected: undone.current! }),
    )
    expect(again.status).toBe('already-undone')
  })

  it('reports a host conflict without undoing anything', async () => {
    const { state, surface, request, value, begin, call } = fixture()
    const context = await begin()
    value(await call('run-1', 'op-1', context.stamp, 'two'))
    value(await surface.endRun({ ...request(), runId: 'run-1', outcome: 'finished' }))
    state.words.push('manual')
    state.revision++
    const now = value(await surface.inspect(request())).stamp
    const result = value(
      await surface.undo({ ...request(), target: { runId: 'run-1' }, expected: now }),
    )
    expect(result.status).toBe('conflict')
    expect(state.words).toEqual(['one', 'two', 'manual'])
  })

  it('cancels runs on access revocation and keeps committed receipts', async () => {
    const { surface, value, begin, call } = fixture()
    const context = await begin()
    value(await call('run-1', 'op-1', context.stamp, 'two'))
    const runs = value(await surface.setAccess({ generation: 2, available: false }))
    expect(runs[0]).toMatchObject({ status: 'canceled' })
    expect(runs[0]!.receipts).toHaveLength(1)
    const late = await call('run-1', 'op-2', runs[0]!.current!, 'late')
    expect(late).toMatchObject({ ok: false, code: 'aborted' })
    // a stale or same-generation restoration cannot authorize again
    expect(await surface.setAccess({ generation: 2, available: true })).toMatchObject({
      ok: false,
      code: 'stale',
    })
    expect(await surface.setAccess({ generation: 1, available: true })).toMatchObject({
      ok: false,
    })
  })

  it('refuses edits after permissions change and hides edit tools', async () => {
    const { state, surface, request, begin, call } = fixture()
    const context = await begin()
    state.edit = false
    expect(await call('run-1', 'op-1', context.stamp, 'two')).toMatchObject({
      ok: false,
      code: 'forbidden',
    })
    const read = await surface.inspect(request())
    expect(read.ok && read.value.manifest.tools.map((t) => t.tool.name)).toEqual(['read'])
  })

  it('isolates sessions and rejects foreign, captured-stale and disposed requests', async () => {
    const a = fixture('mount-a')
    const b = fixture('mount-b')
    await a.begin()
    expect(await b.surface.inspect({ requestId: 'x', sessionId: 'mount-a' })).toMatchObject({
      ok: false,
      code: 'invalid',
    })
    const captured = a.value(a.surface.captureSelection())
    a.state.revision++
    expect(
      await a.surface.inspect({ ...a.request(), selectionId: captured.selectionId }),
    ).toMatchObject({ ok: false, code: 'stale' })
    a.surface.dispose()
    expect(await a.surface.inspect(a.request())).toMatchObject({ ok: false, code: 'disposed' })
    expect(a.surface.disposed).toBe(true)
  })

  it('expires receipts once the source is replaced', async () => {
    const { state, surface, request, value, begin, call } = fixture()
    const context = await begin()
    value(await call('run-1', 'op-1', context.stamp, 'two'))
    value(await surface.endRun({ ...request(), runId: 'run-1', outcome: 'finished' }))
    state.generation = 2
    expect(value(await surface.queryRun({ ...request(), runId: 'run-1' })).current).toBeNull()
    const now = value(await surface.inspect(request())).stamp
    const result = value(
      await surface.undo({ ...request(), target: { runId: 'run-1' }, expected: now }),
    )
    expect(result.status).toBe('expired')
    expect(state.words).toEqual(['one', 'two'])
  })
})
