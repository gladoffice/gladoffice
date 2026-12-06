// SPDX-License-Identifier: Apache-2.0
import { vi } from 'vitest'
import type { AgentContext, AgentSurface, Reply, ToolExecution } from '@gladoffice/platform'
export const config = {
  provider: 'openai' as const,
  apiKey: 'PRIVATE_KEY_SENTINEL',
  model: 'test',
  remember: false,
  verified: true,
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
/** A fake editor whose history is a stack of document texts; a run is undone from the top. */
export function editor(_sessionId?: string) {
  let document = 'base'
  const past: string[] = []
  let active: string | null = null
  const runs = new Map<string, { steps: number; top: string }>()
  const prepare = { pending: null as ReturnType<typeof deferred<void>> | null }
  const context = (selectionId?: string): AgentContext => ({
    document,
    selection: selectionId ? { id: selectionId, summary: `captured ${selectionId}` } : null,
    manifest: {
      domain: 'pdf',
      systemPrompt: 'Trusted application',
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
    beginRun: vi.fn<AgentSurface['beginRun']>(async (request) => {
      if (active) return { ok: false, code: 'busy', message: 'busy' }
      active = request.runId
      return { ok: true, value: null }
    }),
    execute: vi.fn<AgentSurface['execute']>(async (request): Promise<Reply<ToolExecution>> => {
      if (prepare.pending) await prepare.pending.promise
      if (active !== request.runId) return { ok: false, code: 'stale', message: 'stopped' }
      past.push(document)
      document += String(request.call.input.text)
      const entry = runs.get(request.runId) ?? { steps: 0, top: document }
      runs.set(request.runId, { steps: entry.steps + 1, top: document })
      return { ok: true, value: { output: 'appended', summary: 'Appended text', mutated: true } }
    }),
    endRun: vi.fn<AgentSurface['endRun']>(async (request) => {
      if (active === request.runId) active = null
      return { ok: true, value: null }
    }),
    undoRun: vi.fn<AgentSurface['undoRun']>(async (request) => {
      const entry = runs.get(request.runId)
      if (!entry) return { ok: true, value: 'gone' }
      if (document !== entry.top) return { ok: true, value: 'not-latest' }
      for (let step = 0; step < entry.steps; step++) document = past.pop()!
      runs.delete(request.runId)
      return { ok: true, value: 'undone' }
    }),
    verifyResponse: vi.fn<NonNullable<AgentSurface['verifyResponse']>>(async () => ({
      ok: true,
      value: null,
    })),
    // nothing this editor does needs the user's Allow once
    assess: vi.fn<NonNullable<AgentSurface['assess']>>(async () => ({ ok: true, value: null })),
  }
  return {
    surface,
    context,
    prepare,
    document: () => document,
    editManually(text: string) {
      past.push(document)
      document = text
    },
  }
}
