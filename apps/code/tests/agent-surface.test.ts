// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { EditorView } from '@codemirror/view'
import { undo as historyUndo } from '@codemirror/commands'
import type {
  AgentSurface,
  DocumentStamp,
  EditorContext,
  EditorHandle,
  OfficeFile,
  Reply,
} from '@gladoffice/platform'
import { mountEditor } from '../src/index'

const file = (name: string, bytes: Uint8Array): OfficeFile => ({
  id: 'f1',
  name,
  bytes,
  mimeType: 'text/plain',
  lastModified: 1,
})
const utf8 = (text: string) => new TextEncoder().encode(text)

afterEach(() => document.body.replaceChildren())
// jsdom has no layout; CodeMirror measures selected ranges after a selection change.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect ??= () => new DOMRect()

async function open(original: OfficeFile, sessionId = 'code-mount-1') {
  const context: EditorContext = {
    file: original,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    agentSessionId: sessionId,
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
  const host = document.body.appendChild(document.createElement('div'))
  const handle: EditorHandle = await mountEditor(host, context)
  const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
  const agent = handle.agent as AgentSurface
  let n = 0
  const request = () => ({ requestId: `r${++n}`, sessionId })
  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  let generation = 100
  async function run(runId: string, calls: { name: string; input: Record<string, unknown> }[]) {
    value(await agent.setAccess({ generation: ++generation, available: true }))
    const context = value(await agent.inspect(request()))
    value(
      await agent.beginRun({
        ...request(),
        runId,
        contextId: context.contextId,
        expected: context.stamp,
        policyRevision: context.manifest.policyRevision,
        accessGeneration: generation,
        attachmentIds: [],
      }),
    )
    let expected: DocumentStamp = context.stamp
    const results = []
    for (const [i, call] of calls.entries()) {
      const reply = await agent.execute({
        ...request(),
        runId,
        operationId: `${runId}-op${i}`,
        expected,
        call: { id: `call${i}`, ...call },
      })
      results.push(reply)
      if (reply.ok) expected = reply.value.current
    }
    value(await agent.endRun({ ...request(), runId, outcome: 'finished' }))
    return { context, results }
  }
  async function undo(target: { runId: string } | { receiptId: string }) {
    const now = value(await agent.inspect(request())).stamp
    return value(await agent.undo({ ...request(), target, expected: now }))
  }
  return { handle, view, agent, request, value, run, undo }
}

describe('Code & Text agent surface', () => {
  it('text surface pages reads and captures the selection', async () => {
    const lines = Array.from({ length: 450 }, (_, i) => `line ${i + 1}`)
    const { view, agent, request, value, run } = await open(
      file('long.txt', utf8(`${lines.join('\n')}\n`)),
    )
    view.dispatch({
      selection: { anchor: view.state.doc.line(3).from, head: view.state.doc.line(4).to },
    })
    value(await agent.setAccess({ generation: 100, available: true }))
    const context = value(await agent.inspect(request()))
    expect(context.manifest.domain).toBe('text')
    expect(context.manifest.tools.map((t) => t.tool.name)).toEqual(['text_read', 'text_apply'])
    expect(context.document).toContain('long.txt (utf-8, LF line endings, 450 lines)')
    expect(context.document).toContain('200: line 200')
    expect(context.document).not.toContain('201: line 201')
    expect(context.selection?.summary).toBe('Lines 3-4 (13 characters): line 3\nline 4')
    const { results } = await run('read', [
      { name: 'text_read', input: {} },
      { name: 'text_read', input: { from: 401 } },
    ])
    const first = value(results[0]!).execution.output
    expect(first.split('\n')[0]).toBe('lines 1-400 of 450')
    expect(first).toContain('next: text_read {"from": 401}')
    expect(value(results[1]!).execution.output).toContain('450: line 450')
  })

  it('text surface applies ops as one undoable CodeMirror transaction', async () => {
    const { handle, view, run } = await open(file('a.md', utf8('# Title\n\nold text\n')))
    const { results } = await run('edit', [
      {
        name: 'text_apply',
        input: {
          ops: [
            { op: 'replaceText', find: 'old text', replace: 'new text' },
            { op: 'insert', line: 4, text: 'appended' },
          ],
        },
      },
    ])
    const result = results[0]!
    expect(result.ok && result.value.execution.mutated).toBe(true)
    expect(result.ok && result.value.receipts).toHaveLength(1)
    expect(view.state.doc.toString()).toBe('# Title\n\nnew text\nappended\n')
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe(
      '# Title\n\nnew text\nappended\n',
    )
    // the editor's own undo reverts the whole batch in one step
    historyUndo(view)
    expect(view.state.doc.toString()).toBe('# Title\n\nold text\n')
  })

  it('text surface rejects an invalid batch without changing the document', async () => {
    const { view, run } = await open(file('a.txt', utf8('one\ntwo\n')))
    const { results } = await run('bad', [
      {
        name: 'text_apply',
        input: {
          ops: [
            { op: 'insert', line: 1, text: 'zero' },
            { op: 'replaceLines', from: 9, to: 9, text: 'x' },
          ],
        },
      },
    ])
    const result = results[0]!
    expect(result.ok && result.value.execution.isError).toBe(true)
    expect(result.ok && result.value.execution.output).toContain('out_of_range')
    expect(result.ok && result.value.receipts).toHaveLength(0)
    expect(view.state.doc.toString()).toBe('one\ntwo\n')
  })

  it('text surface undo keeps later manual edits and conflicts on overlap', async () => {
    const { view, run, undo } = await open(file('a.txt', utf8('alpha\nbeta\ngamma\n')))
    const { results } = await run('edit', [
      {
        name: 'text_apply',
        input: { ops: [{ op: 'replaceText', find: 'beta', replace: 'BETA' }] },
      },
      { name: 'text_apply', input: { ops: [{ op: 'insert', line: 4, text: 'delta' }] } },
    ])
    expect(view.state.doc.toString()).toBe('alpha\nBETA\ngamma\ndelta\n')
    // a manual edit elsewhere survives the whole-run undo
    view.dispatch({ changes: { from: 0, to: 5, insert: 'ALPHA' } })
    const undone = await undo({ runId: 'edit' })
    expect(undone.status).toBe('undone')
    expect(view.state.doc.toString()).toBe('ALPHA\nbeta\ngamma\n')

    // a manual edit inside the agent's text makes undo conflict and change nothing
    const second = await run('again', [
      {
        name: 'text_apply',
        input: { ops: [{ op: 'replaceText', find: 'gamma', replace: 'GAMMA' }] },
      },
    ])
    const receipt = second.results[0]!.ok ? second.results[0]!.value.receipts[0]! : null
    const at = view.state.doc.toString().indexOf('GAMMA')
    view.dispatch({ changes: { from: at + 1, to: at + 2, insert: 'x' } })
    const before = view.state.doc.toString()
    const conflict = await undo({ receiptId: receipt!.id })
    expect(conflict.status).toBe('conflict')
    expect(view.state.doc.toString()).toBe(before)
    expect(results).toHaveLength(2)
  })

  it('text surface keeps UTF-16 encoding through an agent edit', async () => {
    const bytes = new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00, 0x0d, 0x00, 0x0a, 0x00])
    const { handle, run } = await open(file('utf16.txt', bytes))
    await run('edit', [
      { name: 'text_apply', input: { ops: [{ op: 'insert', line: 2, text: 'Yo' }] } },
    ])
    flushSync()
    const saved = (await handle.save()).bytes
    expect([...saved.slice(0, 2)]).toEqual([0xff, 0xfe])
    expect(new TextDecoder('utf-16le').decode(saved.slice(2))).toBe('Hi\r\nYo\r\n')
  })

  it('agent surfaces keep sessions apart and reject stale generations', async () => {
    const a = await open(file('a.txt', utf8('a\n')), 'mount-a')
    const b = await open(file('b.txt', utf8('b\n')), 'mount-b')
    expect(await b.agent.inspect({ requestId: 'x', sessionId: 'mount-a' })).toMatchObject({
      ok: false,
      code: 'invalid',
    })
    const context = a.value(await a.agent.inspect(a.request()))
    a.value(await a.agent.setAccess({ generation: 3, available: true }))
    // an older provider generation cannot begin a run
    const begin = await a.agent.beginRun({
      ...a.request(),
      runId: 'old',
      contextId: context.contextId,
      expected: context.stamp,
      policyRevision: context.manifest.policyRevision,
      accessGeneration: 2,
      attachmentIds: [],
    })
    expect(begin).toMatchObject({ ok: false, code: 'forbidden' })
    a.handle.dispose()
    expect(await a.agent.inspect(a.request())).toMatchObject({ ok: false, code: 'disposed' })
    b.handle.dispose()
  })

  it('has no agent without a shell session', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, {
      lang: 'en',
      platform: {} as EditorContext['platform'],
      onDirty: vi.fn(),
      onTitle: vi.fn(),
      exportFile: vi.fn(async () => true),
    })
    expect(handle.agent).toBeUndefined()
    handle.dispose()
  })
})
