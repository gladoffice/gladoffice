// SPDX-License-Identifier: Apache-2.0
import { vi } from 'vitest'
import type {
  AgentContext,
  AgentReceipt,
  AgentSurface,
  CallRequest,
  CallResult,
  DocumentStamp,
  Reply,
  RunState,
} from '@gladoffice/platform'
export const config = {
  provider: 'openai' as const,
  apiKey: 'PRIVATE_KEY_SENTINEL',
  model: 'test',
  remember: false,
}
export function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
export function response(text: string, tool = false) {
  return new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: text,
            ...(tool
              ? {
                  tool_calls: [
                    {
                      id: 'provider-call',
                      function: { name: 'append', arguments: '{"text":" AI"}' },
                    },
                  ],
                }
              : {}),
          },
          finish_reason: tool ? 'tool_calls' : 'stop',
        },
      ],
    }),
  )
}
export function editor(sessionId = 'session') {
  let revision = 1
  let document = 'base'
  let currentRun: RunState | undefined
  let canceled = false
  let access = { generation: 0, available: false }
  let running: Promise<Reply<CallResult>> | null = null
  const prepare = { pending: null as ReturnType<typeof deferred<void>> | null }
  const acknowledgement = { pending: null as ReturnType<typeof deferred<void>> | null }
  const stamp = (): DocumentStamp => ({ sessionId, sourceGeneration: 1, revision: `r${revision}` })
  const context = (selectionId?: string): AgentContext => ({
    contextId: 'context',
    stamp: stamp(),
    document,
    selection: selectionId ? { id: selectionId, summary: `captured ${selectionId}` } : null,
    manifest: {
      version: 1,
      domain: 'pdf',
      catalogRevision: 'v1',
      policyRevision: 1,
      systemPrompt: 'Trusted application',
      tools: [
        {
          tool: {
            name: 'append',
            description: 'Append text',
            inputSchema: {
              type: 'object',
              required: ['text'],
              properties: { text: { type: 'string' } },
            },
          },
          effect: 'source-edit',
          undo: 'tail-only',
        },
      ],
    },
  })
  const surface: AgentSurface = {
    inspect: vi.fn<AgentSurface['inspect']>(async (request) => ({
      ok: true,
      value: context(request.selectionId),
    })),
    setAccess: vi.fn<AgentSurface['setAccess']>(async (next) => {
      if (
        next.generation < access.generation ||
        (next.generation === access.generation && next.available && !access.available)
      )
        return {
          ok: false,
          code: 'stale',
          message: 'Access activation requires a fresh generation.',
        }
      if (next.generation !== access.generation || !next.available) canceled = true
      access = next
      if (running) await running.catch(() => undefined)
      return { ok: true, value: currentRun ? [structuredClone(currentRun)] : [] }
    }),
    beginRun: vi.fn<AgentSurface['beginRun']>(async (request) => {
      if (
        !access.available ||
        access.generation !== request.accessGeneration ||
        request.expected.revision !== stamp().revision
      )
        return { ok: false, code: 'stale', message: 'stale' }
      canceled = false
      currentRun = { runId: request.runId, status: 'active', current: stamp(), receipts: [] }
      return { ok: true, value: structuredClone(currentRun) }
    }),
    execute: vi.fn<AgentSurface['execute']>((request: CallRequest) => {
      running = (async (): Promise<Reply<CallResult>> => {
        if (prepare.pending) await prepare.pending.promise
        if (canceled || request.expected.revision !== stamp().revision)
          return { ok: false, code: 'aborted', message: 'stopped' }
        const before = stamp()
        document += String(request.call.input.text)
        revision++
        const receipt: AgentReceipt = {
          id: `receipt-${revision}`,
          runId: request.runId,
          operationId: request.operationId,
          summary: 'Appended text',
          undo: 'tail-only',
          kind: 'source-edit',
          before,
          after: stamp(),
        }
        currentRun!.current = stamp()
        currentRun!.receipts.push(receipt)
        if (acknowledgement.pending) await acknowledgement.pending.promise
        return {
          ok: true,
          value: {
            execution: { output: 'appended', summary: 'Appended text', mutated: true },
            current: stamp(),
            receipts: [receipt],
          },
        }
      })()
      return running
    }),
    endRun: vi.fn<AgentSurface['endRun']>(async (request) => {
      if (request.outcome === 'canceled') canceled = true
      if (running) await running.catch(() => undefined)
      currentRun!.status = request.outcome
      return { ok: true, value: structuredClone(currentRun!) }
    }),
    queryRun: vi.fn<AgentSurface['queryRun']>(async () => ({
      ok: true,
      value: structuredClone(currentRun!),
    })),
    undo: vi.fn<AgentSurface['undo']>(async () => {
      document = 'base'
      revision++
      return {
        ok: true,
        value: {
          status: 'undone',
          undoneReceiptIds: currentRun!.receipts.map((r) => r.id),
          current: stamp(),
        },
      }
    }),
    verifyResponse: vi.fn<NonNullable<AgentSurface['verifyResponse']>>(async () => ({
      ok: true,
      value: null,
    })),
  }
  return {
    surface,
    stamp,
    context,
    prepare,
    acknowledgement,
    document: () => document,
    editManually(text: string) {
      document = text
      revision++
    },
  }
}
