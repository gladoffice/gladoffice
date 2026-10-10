// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import type { AgentContext, AgentSurface, CallResult, DocumentStamp } from '@gladoffice/platform'
import { createSurfaceAgentSkill } from '../src/agent-skill'
const stamp: DocumentStamp = { sessionId: 'session', sourceGeneration: 1, revision: 'r1' }
const context: AgentContext = {
  contextId: 'context',
  stamp,
  document: 'untrusted document',
  selection: { id: 'selection', summary: 'frozen selection' },
  manifest: {
    version: 1,
    domain: 'pdf',
    catalogRevision: 'v1',
    policyRevision: 0,
    systemPrompt: 'Trusted rules',
    tools: [
      {
        tool: { name: 'edit', description: 'Edit', inputSchema: { type: 'object' } },
        effect: 'source-edit',
        undo: 'tail-only',
      },
    ],
  },
}
function setup(result?: CallResult) {
  let id = 0
  const surface = {
    execute: vi
      .fn()
      .mockResolvedValue({
        ok: true,
        value: result ?? {
          execution: { output: 'read', summary: 'read' },
          current: stamp,
          receipts: [],
        },
      }),
    verifyResponse: vi.fn().mockResolvedValue({ ok: true, value: null }),
  } as unknown as AgentSurface
  const onResult = vi.fn()
  const onIndeterminate = vi.fn()
  const bridge = createSurfaceAgentSkill({
    surface,
    context,
    runId: 'run',
    requestId: () => `request-${++id}`,
    operationId: () => `operation-${++id}`,
    isCurrent: () => true,
    onResult,
    onIndeterminate,
  })
  return { bridge, surface, onResult, onIndeterminate }
}
describe('surface-backed agent skill', () => {
  it('freezes selection and keeps untrusted document data outside the trusted prompt', () => {
    const { bridge } = setup()
    expect(bridge.skill.systemPrompt).toContain('Trusted rules')
    expect(bridge.skill.systemPrompt).not.toContain('untrusted document')
    expect(bridge.skill.buildContext!()).toContain('frozen selection')
    expect(bridge.skill.buildContext!()).toContain('untrusted')
  })
  it('mints operation IDs outside provider call IDs and advances only from source receipts', async () => {
    const after = { ...stamp, revision: 'r2' }
    const receipt = {
      id: 'receipt',
      runId: 'run',
      operationId: 'operation-1',
      summary: 'changed',
      undo: 'tail-only' as const,
      kind: 'source-edit' as const,
      before: stamp,
      after,
    }
    const { bridge, surface } = setup()
    vi.mocked(surface.execute).mockImplementation(async (request) => ({
      ok: true,
      value: {
        execution: { output: 'done', summary: 'changed', mutated: true },
        current: after,
        receipts: [{ ...receipt, operationId: request.operationId }],
      },
    }))
    await bridge.skill.executeTool({ id: 'model-controlled', name: 'edit', input: {} })
    expect(vi.mocked(surface.execute).mock.calls[0]![0]).toMatchObject({
      expected: stamp,
      runId: 'run',
    })
    expect(vi.mocked(surface.execute).mock.calls[0]![0].operationId).not.toBe('model-controlled')
    expect(bridge.current()).toEqual(after)
  })
  it('does not adopt a fresh current stamp from a read or a stale rejection', async () => {
    const { bridge, surface } = setup({
      execution: { output: 'read', summary: 'read' },
      current: { ...stamp, revision: 'manual-edit' },
      receipts: [],
    })
    await bridge.skill.executeTool({ id: 'a', name: 'edit', input: {} })
    expect(bridge.current()).toEqual(stamp)
    vi.mocked(surface.execute).mockResolvedValueOnce({
      ok: false,
      code: 'stale',
      message: 'PRIVATE_KEY_SENTINEL',
    })
    const execution = await bridge.skill.executeTool({ id: 'b', name: 'edit', input: {} })
    expect(bridge.current()).toEqual(stamp)
    expect(execution.isError).toBe(true)
    expect(execution.output).not.toContain('PRIVATE_KEY_SENTINEL')
  })
  it('preserves committed receipts even when the local signal was aborted during execution', async () => {
    const { bridge, surface, onResult } = setup()
    const controller = new AbortController()
    vi.mocked(surface.execute).mockImplementation(async () => {
      controller.abort()
      return {
        ok: true,
        value: { execution: { output: 'done', summary: 'read' }, current: stamp, receipts: [] },
      }
    })
    await bridge.skill.executeTool({ id: 'a', name: 'edit', input: {} }, controller.signal)
    expect(onResult).toHaveBeenCalledOnce()
  })
  it('requires reconciliation for a lost execute reply or missing mutation receipt', async () => {
    const { bridge, surface, onIndeterminate } = setup()
    vi.mocked(surface.execute).mockRejectedValueOnce(new Error('PRIVATE_KEY_SENTINEL'))
    expect((await bridge.skill.executeTool({ id: 'a', name: 'edit', input: {} })).isError).toBe(
      true,
    )
    expect(onIndeterminate).toHaveBeenCalledOnce()
    const missing = setup({
      execution: { output: 'done', summary: 'changed', mutated: true },
      current: stamp,
      receipts: [],
    })
    expect(
      (await missing.bridge.skill.executeTool({ id: 'b', name: 'edit', input: {} })).isError,
    ).toBe(true)
    expect(missing.onIndeterminate).toHaveBeenCalledOnce()
  })
  it('awaits the editor verifier and rejects unknown tools without editor execution', async () => {
    const { bridge, surface } = setup()
    vi.mocked(surface.verifyResponse!).mockResolvedValueOnce({
      ok: true,
      value: 'Correct your claim',
    })
    expect(await bridge.skill.verifyResponse!('claim', [{ name: 'edit', ok: true }])).toBe(
      'Correct your claim',
    )
    expect((await bridge.skill.executeTool({ id: 'a', name: 'save', input: {} })).isError).toBe(
      true,
    )
    expect(surface.execute).not.toHaveBeenCalled()
  })
})
