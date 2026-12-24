// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { EditorView } from '@codemirror/view'
import { SAVE_THROUGH_WORKSPACE } from '@gladoffice/platform/agent-surface'
import { undo as historyUndo } from '@codemirror/commands'
import type {
  AgentSurface,
  EditorContext,
  EditorHandle,
  OfficeFile,
  Reply,
  ToolExecution,
} from '@gladoffice/platform'
import { mountEditor } from '../src/index'
import { loadStrings } from '../src/strings'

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
  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  async function run(runId: string, calls: { name: string; input: Record<string, unknown> }[]) {
    value(await agent.beginRun({ runId, attachmentIds: [] }))
    const results: ToolExecution[] = []
    for (const [i, call] of calls.entries())
      results.push(value(await agent.execute({ runId, call: { id: `call${i}`, ...call } })))
    value(await agent.endRun({ runId }))
    return results
  }
  const undo = async (runId: string) => value(await agent.undoRun({ runId }))
  return { handle, view, agent, value, run, undo }
}

describe('Code & Text agent surface', () => {
  it('text surface pages reads and captures the selection', async () => {
    const lines = Array.from({ length: 450 }, (_, i) => `line ${i + 1}`)
    const { view, agent, value, run } = await open(file('long.txt', utf8(`${lines.join('\n')}\n`)))
    view.dispatch({
      selection: { anchor: view.state.doc.line(3).from, head: view.state.doc.line(4).to },
    })
    const context = value(await agent.inspect({}))
    expect(context.manifest.domain).toBe('text')
    // the editor prompt sends saving and exporting to the workspace tools
    expect(context.manifest.systemPrompt).toContain(SAVE_THROUGH_WORKSPACE)
    expect(context.manifest.systemPrompt).not.toContain('Never save, export')
    expect(context.manifest.tools.map((t) => t.name)).toEqual([
      'text_read',
      'text_apply',
      'text_diff',
      'text_list',
      'text_project_read',
      'text_project_write',
    ])
    expect(context.document).toContain('long.txt (utf-8, LF line endings, 450 lines)')
    expect(context.document).toContain('200: line 200')
    expect(context.document).not.toContain('201: line 201')
    expect(context.selection?.summary).toBe('Lines 3-4 (13 characters): line 3\nline 4')
    const results = await run('read', [
      { name: 'text_read', input: {} },
      { name: 'text_read', input: { from: 401 } },
    ])
    expect(results[0]!.output.split('\n')[0]).toBe('lines 1-400 of 450')
    expect(results[0]!.output).toContain('next: text_read {"from": 401}')
    expect(results[1]!.output).toContain('450: line 450')
  })

  it('text surface applies ops as one undoable CodeMirror transaction', async () => {
    const { handle, view, run } = await open(file('a.md', utf8('# Title\n\nold text\n')))
    const [result] = await run('edit', [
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
    expect(result!.mutated).toBe(true)
    expect(view.state.doc.toString()).toBe('# Title\n\nnew text\nappended\n')
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe(
      '# Title\n\nnew text\nappended\n',
    )
    // the editor's own undo reverts the whole batch in one step
    historyUndo(view)
    expect(view.state.doc.toString()).toBe('# Title\n\nold text\n')
  })

  // the dock shows step summaries as given: what changed and where, not op names
  it('text step summaries say which lines changed, in the interface language', async () => {
    const { handle, run } = await open(file('a.txt', utf8('one\ntwo\nthree\n')))
    const [inserted, deleted, changed] = await run('summaries', [
      { name: 'text_apply', input: { ops: [{ op: 'insert', line: 2, text: 'a\nb\nc' }] } },
      { name: 'text_apply', input: { ops: [{ op: 'replaceLines', from: 6, to: 6, text: '' }] } },
      { name: 'text_apply', input: { ops: [{ op: 'replaceText', find: 'one', replace: 'ONE' }] } },
    ])
    expect(inserted!.summary).toBe('Inserted 3 line(s) at line 2')
    expect(deleted!.summary).toBe('Deleted 1 line(s) at line 6')
    expect(changed!.summary).toBe('Changed 1 line(s) at line 1')
    handle.setLang?.('zh')
    // the dictionary is a lazy chunk; its load (the editor's own, shared) can outlast waitFor
    await loadStrings('zh')
    await vi.waitFor(async () => {
      const [read] = await run('read-zh', [{ name: 'text_read', input: {} }])
      expect(read!.summary).not.toBe('Read lines 1–5')
    })
  })

  it('text surface marks deleting a long run of lines for the dock to confirm', async () => {
    const lines = Array.from({ length: 80 }, (_, i) => `line ${i + 1}`)
    const { view, agent, value } = await open(file('long.txt', utf8(`${lines.join('\n')}\n`)))
    value(await agent.beginRun({ runId: 'assess', attachmentIds: [] }))
    const assess = async (ops: Record<string, unknown>[]) =>
      value(
        await agent.assess!({
          runId: 'assess',
          call: { id: 'a', name: 'text_apply', input: { ops } },
        }),
      )
    expect(await assess([{ op: 'replaceLines', from: 1, to: 60, text: '' }])).toEqual({
      kind: 'delete-content',
      count: 60,
      unit: 'lines',
    })
    // rewriting 60 lines removes them as surely as deleting them
    expect(await assess([{ op: 'replaceLines', from: 1, to: 60, text: 'new' }])).toEqual({
      kind: 'delete-content',
      count: 60,
      unit: 'lines',
    })
    expect(await assess([{ op: 'replaceLines', from: 1, to: 3, text: '' }])).toBeNull()
    // replaceText and applyDiff count the lines they remove from the text before and after
    const block = lines.slice(0, 60).join('\n')
    expect(await assess([{ op: 'replaceText', find: block, replace: '' }])).toEqual({
      kind: 'delete-content',
      count: 60,
      unit: 'lines',
    })
    const diff = ['@@ -1,60 +1,0 @@', ...lines.slice(0, 60).map((line) => `-${line}`)].join('\n')
    expect(await assess([{ op: 'applyDiff', diff }])).toEqual({
      kind: 'delete-content',
      count: 60,
      unit: 'lines',
    })
    expect(
      await assess([{ op: 'replaceText', find: 'line 7\n', replace: 'line seven\n' }]),
    ).toBeNull()
    expect(view.state.doc.lines).toBe(81)
    value(await agent.endRun({ runId: 'assess' }))
  })

  it('text surface does not ask about a rename that rewrites many lines but keeps them', async () => {
    const lines = Array.from(
      { length: 90 },
      (_, i) => `    total = compute_total(items, order.get("discount", ${i}))`,
    )
    const { agent, value } = await open(file('orders.py', utf8(`${lines.join('\n')}\n`)))
    value(await agent.beginRun({ runId: 'rename', attachmentIds: [] }))
    const assess = async (ops: Record<string, unknown>[]) =>
      value(
        await agent.assess!({
          runId: 'rename',
          call: { id: 'a', name: 'text_apply', input: { ops } },
        }),
      )
    // every line changed, but each is still there in its new form
    expect(
      await assess([
        { op: 'replaceText', find: 'compute_total', replace: 'calculate_total', all: true },
      ]),
    ).toBeNull()
    // the same lines replaced by other text are gone
    expect(await assess([{ op: 'replaceLines', from: 1, to: 90, text: 'pass' }])).toEqual({
      kind: 'delete-content',
      count: 90,
      unit: 'lines',
    })
    value(await agent.endRun({ runId: 'rename' }))
  })

  it('text surface rejects an invalid batch without changing the document', async () => {
    const { view, run, undo } = await open(file('a.txt', utf8('one\ntwo\n')))
    const [result] = await run('bad', [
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
    expect(result!.isError).toBe(true)
    expect(result!.output).toContain('out_of_range')
    expect(view.state.doc.toString()).toBe('one\ntwo\n')
    expect(await undo('bad')).toBe('gone')
  })

  it('text surface undoes a run only while it is the latest change', async () => {
    const { view, run, undo } = await open(file('a.txt', utf8('alpha\nbeta\ngamma\n')))
    await run('edit', [
      {
        name: 'text_apply',
        input: { ops: [{ op: 'replaceText', find: 'beta', replace: 'BETA' }] },
      },
      { name: 'text_apply', input: { ops: [{ op: 'insert', line: 4, text: 'delta' }] } },
    ])
    expect(view.state.doc.toString()).toBe('alpha\nBETA\ngamma\ndelta\n')
    // a later manual edit comes first: nothing is undone
    view.dispatch({ changes: { from: 0, to: 5, insert: 'ALPHA' } })
    expect(await undo('edit')).toBe('not-latest')
    expect(view.state.doc.toString()).toBe('ALPHA\nBETA\ngamma\ndelta\n')
    // the user undoes their own edit first; then Undo run reverts the whole run
    historyUndo(view)
    expect(await undo('edit')).toBe('undone')
    expect(view.state.doc.toString()).toBe('alpha\nbeta\ngamma\n')
    expect(await undo('edit')).toBe('gone')
  })

  it('ops by line number after the user typed are refused until the agent reads again', async () => {
    const { view, agent, value } = await open(file('list.txt', utf8('one\ntwo\nthree\n')))
    value(await agent.inspect({}))
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const call = (name: string, input: Record<string, unknown>) =>
      agent.execute({ runId: 'r', call: { id: name, name, input } })
    const typed = (insert: string) =>
      view.dispatch({ changes: { from: 0, insert }, userEvent: 'input.type' })
    const text = () => view.state.doc.toString()
    const line2 = { op: 'replaceLines', from: 2, to: 2, text: 'TWO' }
    typed('MINE\n')
    const messages: string[] = []
    for (const op of [
      line2,
      { op: 'insert', line: 2, text: 'x' },
      { op: 'replace_lines', from: 2, to: 2, text: 'TWO' },
      { op: 'applyDiff', diff: '@@ -1,0 +2 @@\n+x\n' },
    ]) {
      const refused = await call('text_apply', { ops: [op] })
      expect(refused).toMatchObject({ ok: false, code: 'stale' })
      messages.push(refused.ok ? '' : refused.message)
    }
    expect(messages[0]).toContain('text_read')
    // text found by its words is where it is; it does not count as reading
    value(
      await call('text_apply', { ops: [{ op: 'replaceText', find: 'three', replace: 'THREE' }] }),
    )
    expect(await call('text_apply', { ops: [line2] })).toMatchObject({ code: 'stale' })
    expect(text()).toBe('MINE\none\ntwo\nTHREE\n')
    // after a read, and then after the agent's own edits, line numbers count again
    value(await call('text_read', {}))
    value(await call('text_apply', { ops: [{ ...line2, from: 3, to: 3 }] }))
    value(await call('text_apply', { ops: [{ op: 'insert', line: 4, text: 'more' }] }))
    expect(text()).toBe('MINE\none\nTWO\nmore\nTHREE\n')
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

  it('a disposed editor answers disposed', async () => {
    const a = await open(file('a.txt', utf8('a\n')), 'mount-a')
    a.handle.dispose()
    expect(await a.agent.inspect({})).toMatchObject({ ok: false, code: 'disposed' })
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
