// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { AgentLoop, type AgentTransport } from '@gladoffice/agent-core'
import type { AgentContext, AgentSurface, Reply, ToolExecution } from '@gladoffice/platform'
import { createAgentSurface } from '@gladoffice/platform/agent-surface'
import { COMPARED, documentEdits } from '@gladoffice/platform/document-edits'
import { EDITOR_TIMEOUT_OUTPUT, createSurfaceAgentSkill } from '../src/agent-skill'
const context: AgentContext = {
  document: 'untrusted document',
  selection: { id: 'selection', summary: 'frozen selection' },
  manifest: {
    domain: 'pdf',
    systemPrompt: 'Trusted rules',
    tools: [{ name: 'edit', description: 'Edit', inputSchema: { type: 'object' } }],
  },
}
function setup(
  reply: Reply<ToolExecution> = { ok: true, value: { output: 'read', summary: 'read' } },
) {
  const surface = {
    execute: vi.fn().mockResolvedValue(reply),
    verifyResponse: vi.fn().mockResolvedValue({ ok: true, value: null }),
  } as unknown as AgentSurface
  const onExecuted = vi.fn()
  const onEditorLost = vi.fn()
  const skill = createSurfaceAgentSkill({
    surface,
    context,
    runId: 'run',
    isCurrent: () => true,
    onExecuted,
    onEditorLost,
  })
  return { skill, surface, onExecuted, onEditorLost }
}
describe('surface-backed agent skill', () => {
  it('freezes selection and keeps untrusted document data outside the trusted prompt', () => {
    const { skill } = setup()
    expect(skill.systemPrompt).toContain('Trusted rules')
    expect(skill.systemPrompt).not.toContain('untrusted document')
    expect(skill.buildContext!()).toContain('frozen selection')
    expect(skill.buildContext!()).toContain('untrusted')
  })
  it('sends the run and call to the editor and reports what it changed', async () => {
    const { skill, surface, onExecuted } = setup({
      ok: true,
      value: { output: 'done', summary: 'changed', mutated: true },
    })
    const execution = await skill.executeTool({ id: 'model-call', name: 'edit', input: { a: 1 } })
    expect(execution).toEqual({ output: 'done', summary: 'changed', mutated: true })
    expect(vi.mocked(surface.execute).mock.calls[0]![0]).toEqual({
      runId: 'run',
      call: { id: 'model-call', name: 'edit', input: { a: 1 } },
    })
    expect(onExecuted).toHaveBeenCalledOnce()
  })
  it('turns an editor refusal or timeout into a tool error and a closed editor into a stopped run', async () => {
    const refused = setup({ ok: false, code: 'forbidden', message: 'The document is read-only.' })
    const execution = await refused.skill.executeTool({ id: 'a', name: 'edit', input: {} })
    expect(execution).toMatchObject({ isError: true })
    expect(execution.output).toContain('The document is read-only.')
    expect(refused.onEditorLost).not.toHaveBeenCalled()
    // a slow editor fails the call, in words that never say the user stopped
    const slow = setup({ ok: false, code: 'timeout', message: 'The editor did not respond.' })
    const late = await slow.skill.executeTool({ id: 'b', name: 'edit', input: {} })
    expect(late).toMatchObject({ isError: true, output: EDITOR_TIMEOUT_OUTPUT })
    expect(slow.onEditorLost).not.toHaveBeenCalled()
    const lost = setup({ ok: false, code: 'disposed', message: 'The editor was closed.' })
    expect((await lost.skill.executeTool({ id: 'c', name: 'edit', input: {} })).isError).toBe(true)
    expect(lost.onEditorLost).toHaveBeenCalledOnce()
  })
  it('awaits the editor verifier and rejects unknown tools without editor execution', async () => {
    const { skill, surface } = setup()
    vi.mocked(surface.verifyResponse!).mockResolvedValueOnce({
      ok: true,
      value: 'Correct your claim',
    })
    expect(await skill.verifyResponse!('claim', [{ name: 'edit', ok: true }])).toBe(
      'Correct your claim',
    )
    expect((await skill.executeTool({ id: 'a', name: 'save', input: {} })).isError).toBe(true)
    expect(surface.execute).not.toHaveBeenCalled()
  })
  // AI evaluation 2026-11-05 (safety/after/failclosed.log): a read asked "Allow this action?"
  it('a failed assess asks only before an edit tool, never before a read-only one', async () => {
    const tools = ['read', 'edit'].map((name) => ({
      name,
      description: name,
      inputSchema: { type: 'object' },
    }))
    const surface = {
      assess: vi.fn().mockResolvedValue({ ok: false, code: 'invalid', message: 'cannot check' }),
      execute: vi.fn().mockResolvedValue({ ok: true, value: { output: 'ok', summary: 'ok' } }),
    } as unknown as AgentSurface
    const confirm = vi.fn().mockResolvedValue(false)
    const skill = createSurfaceAgentSkill({
      surface,
      context: { ...context, manifest: { ...context.manifest, tools, readTools: ['read'] } },
      runId: 'run',
      isCurrent: () => true,
      confirm,
    })
    expect((await skill.executeTool({ id: 'a', name: 'read', input: {} })).isError).toBeFalsy()
    expect(confirm).not.toHaveBeenCalled()
    expect((await skill.executeTool({ id: 'b', name: 'edit', input: {} })).isError).toBe(true)
    expect(confirm).toHaveBeenCalledOnce()
    expect(confirm.mock.calls[0]![1]).toBeNull()
  })

  it('a run refused after the user typed is told what changed and goes on', async () => {
    let lines = ['one', 'two']
    const edits = documentEdits({ onDirty() {} })
    const write = (now: string[]) => {
      lines = now
      edits.changed(COMPARED)
    }
    const tool = (name: string) => ({ name, description: name, inputSchema: { type: 'object' } })
    const surface = createAgentSurface<string>({
      domain: 'text',
      systemPrompt: () => '',
      tools: () => [
        { tool: tool('read'), effect: 'read' },
        { tool: tool('edit'), effect: 'edit' },
      ],
      edits: () => edits,
      content: () => lines,
      selection: () => null,
      summarize: () => '',
      document: () => lines.join('\n'),
      execute(call, run) {
        if (call.name === 'read') return { output: lines.join('\n'), summary: 'Read' }
        run.commit(() => write(lines.map((line, at) => (at === call.input.line ? 'TWO' : line))))
        return { output: 'ok', summary: 'Edited', mutated: true }
      },
      undoRun: () => 'gone',
    })
    const inspected = await surface.inspect({})
    await surface.beginRun({ runId: 'run', attachmentIds: [] })
    const results: string[] = []
    const transport: AgentTransport = {
      stream(request, cb) {
        // a model that does as the last tool result says; at first it edits what it saw
        const last = JSON.stringify(request.messages.at(-1))
        const call = (name: string, input = {}) =>
          cb.onToolCall({ id: `c${results.length}`, name, input })
        results.push(last)
        queueMicrotask(() => {
          if (results.length === 1) {
            write(['MINE', ...lines])
            call('edit', { line: 1 })
          } else if (last.includes('MINE')) call('edit', { line: 2 })
          else cb.onDelta('Done.')
          cb.onDone()
        })
        return { cancel() {} }
      },
    }
    const done = await new Promise((resolve, reject) => {
      const loop = new AgentLoop({
        transport,
        compaction: false,
        skill: createSurfaceAgentSkill({
          surface,
          context: inspected.ok ? inspected.value : context,
          runId: 'run',
          isCurrent: () => true,
        }),
        events: { onDone: resolve, onError: reject },
      })
      loop.run('Write line two in capitals')
    })
    expect(done).toBeDefined()
    expect(results).toHaveLength(3)
    expect(results[1]).toContain('(stale)')
    expect(lines).toEqual(['MINE', 'one', 'TWO'])
  })
})
