// SPDX-License-Identifier: Apache-2.0
import { expect, expectTypeOf, it } from 'vitest'
import type {
  AgentToolDef,
  AgentToolCall,
  ToolExecution,
  ExecutedToolCall,
} from '@gladoffice/agent-core'
import type { AgentContext, AgentSurface, Reply, UndoStatus } from '../src/agent'
import type { EditorHandle } from '../src/types'

it('shared agent contract preserves agent-core tool and execution shapes', () => {
  expectTypeOf<AgentContext['manifest']['tools'][number]>().toEqualTypeOf<AgentToolDef>()
  expectTypeOf<Parameters<AgentSurface['execute']>[0]['call']>().toEqualTypeOf<AgentToolCall>()
  expectTypeOf<ReturnType<AgentSurface['execute']>>().toEqualTypeOf<Promise<Reply<ToolExecution>>>()
  expectTypeOf<
    Parameters<NonNullable<AgentSurface['verifyResponse']>>[0]['executed']
  >().toEqualTypeOf<ExecutedToolCall[]>()
  expectTypeOf<EditorHandle['agent']>().toEqualTypeOf<AgentSurface | undefined>()
  expectTypeOf<ReturnType<AgentSurface['undoRun']>>().toEqualTypeOf<Promise<Reply<UndoStatus>>>()
})

it('shared agent data roundtrips without executable values or provider keys', () => {
  const context: AgentContext = {
    manifest: { domain: 'pdf', tools: [], systemPrompt: 'Use the validated PDF tools.' },
    document: 'Two pages',
    selection: { id: 'selection-a', summary: 'Page 1' },
  }
  const copy = structuredClone(context)
  expect(copy).toEqual(context)
  expect(JSON.stringify(copy)).not.toMatch(/apiKey|sk-/)
})
