// SPDX-License-Identifier: Apache-2.0
import { expect, expectTypeOf, it } from 'vitest'
import type {
  AgentToolDef,
  AgentToolCall,
  ToolExecution,
  ExecutedToolCall,
} from '@gladoffice/agent-core'
import type {
  AgentAccess,
  AgentContext,
  AgentManifest,
  AgentReceipt,
  AgentSurface,
  CallResult,
  DocumentStamp,
  Reply,
  RunState,
} from '../src/agent'
import type { EditorHandle } from '../src/types'

const stamp: DocumentStamp = { sessionId: 'tab-mount-a', sourceGeneration: 1, revision: 'r2' }
const receipt: AgentReceipt = {
  id: 'receipt-a',
  runId: 'run-a',
  operationId: 'operation-a',
  summary: 'Rotate page',
  undo: 'tail-only',
  kind: 'source-edit',
  before: stamp,
  after: { ...stamp, revision: 'r3' },
}

it('shared agent contract preserves agent-core tool and execution shapes', () => {
  expectTypeOf<AgentManifest['tools'][number]['tool']>().toEqualTypeOf<AgentToolDef>()
  expectTypeOf<Parameters<AgentSurface['execute']>[0]['call']>().toEqualTypeOf<AgentToolCall>()
  expectTypeOf<CallResult['execution']>().toEqualTypeOf<ToolExecution>()
  expectTypeOf<
    Parameters<NonNullable<AgentSurface['verifyResponse']>>[0]['executed']
  >().toEqualTypeOf<ExecutedToolCall[]>()
  expectTypeOf<EditorHandle['agent']>().toEqualTypeOf<AgentSurface | undefined>()
  expectTypeOf<ReturnType<AgentSurface['setAccess']>>().toEqualTypeOf<Promise<Reply<RunState[]>>>()
})

it('shared agent data roundtrips without executable values or provider keys', () => {
  const access: AgentAccess = { available: true, generation: 3 }
  const context: AgentContext = {
    contextId: 'context-a',
    stamp,
    manifest: {
      version: 1,
      domain: 'pdf',
      catalogRevision: 'catalog-v1',
      policyRevision: 1,
      tools: [],
      systemPrompt: 'Use the validated PDF tools.',
    },
    document: 'Two pages',
    selection: { id: 'selection-a', summary: 'Page 1' },
  }
  const data = { context, access, receipt }
  expect(structuredClone(data)).toEqual(data)
  expect(JSON.parse(JSON.stringify(data))).toEqual(data)
  expect(Object.keys(access)).toEqual(['available', 'generation'])
})

it('shared agent receipts distinguish source changes from new unsaved documents', () => {
  const output: AgentReceipt = {
    id: 'receipt-output',
    runId: 'run-a',
    operationId: 'operation-b',
    summary: 'New grid document',
    undo: 'tail-only',
    kind: 'new-document',
    source: stamp,
    output: { sessionId: 'new-tab-mount', sourceGeneration: 1, revision: 'r1' },
  }
  expect(output.source).toEqual(stamp)
  expect(output.output.sessionId).not.toBe(stamp.sessionId)
  expect(receipt.kind).toBe('source-edit')
})
