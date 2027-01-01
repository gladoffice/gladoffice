// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { AgentSurfaceError, createAgentSurface, SAVE_THROUGH_WORKSPACE } from '../src/agent-surface'
import type { AgentToolCapability, UndoStatus } from '../src/agent'
import { COMPARED, documentEdits } from '../src/document-edits'

/** A tiny editor: a list of lines with an undo stack of whole states. */
function editor() {
  const edits = documentEdits({ onDirty() {} })
  let lines = ['a', 'b']
  const doc = {
    get lines() {
      return lines
    },
    set lines(now) {
      lines = now
      edits.changed(COMPARED)
    },
    selected: null as string | null,
    readOnly: false,
  }
  const past: string[][] = []
  const runs = new Map<string, { steps: number; top: string[] }>()
  const tools: AgentToolCapability[] = [
    { tool: { name: 'read', description: 'read', inputSchema: {} }, effect: 'read' },
    {
      tool: { name: 'append', description: 'append', inputSchema: {} },
      effect: 'edit',
      // appending many lines at once asks first
      destructive: (input) => {
        if (input.unreadable) throw new Error('cannot judge')
        return Array.isArray(input.many)
          ? { kind: 'delete-content', count: input.many.length }
          : null
      },
    },
    { tool: { name: 'explode', description: 'explode', inputSchema: {} }, effect: 'edit' },
    { tool: { name: 'refuse', description: 'refuse', inputSchema: {} }, effect: 'edit' },
    { tool: { name: 'render', description: 'render', inputSchema: {} }, effect: 'read' },
  ]
  const surface = createAgentSurface<string>({
    domain: 'text',
    systemPrompt: () => 'Edit lines.',
    // A selection run gets no 'explode' tool.
    tools: (selection) => (selection ? tools.filter((t) => t.tool.name !== 'explode') : tools),
    editable: () => !doc.readOnly,
    edits: () => edits,
    content: () => doc.lines,
    selection: () => doc.selected,
    summarize: (selection) => `Selected ${selection}`,
    document: () => doc.lines.join('\n'),
    execute(call, run) {
      if (call.name === 'read') {
        run.progress({ done: 1, total: 2 })
        run.progress({ done: 2, total: 2 })
        return { output: doc.lines.join('\n'), summary: 'Read' }
      }
      if (call.name === 'render')
        return {
          output: 'Rendered',
          summary: 'Rendered',
          images: [
            { base64: 'QUJD', mime: 'image/png' },
            { base64: 'QUJD', mime: 'text/html' },
          ],
        }
      if (call.name === 'explode') throw new Error('internal detail')
      if (call.name === 'refuse') throw new AgentSurfaceError('invalid', 'Line 9 does not exist.')
      past.push(doc.lines)
      run.commit(() => (doc.lines = [...doc.lines, String(call.input.text)]))
      const entry = runs.get(run.id) ?? { steps: 0, top: doc.lines }
      runs.set(run.id, { steps: entry.steps + 1, top: doc.lines })
      return { output: 'ok', mutated: true, summary: `Appended (${run.selection ?? 'none'})` }
    },
    undoRun(runId): UndoStatus {
      const entry = runs.get(runId)
      if (!entry) return 'gone'
      if (doc.lines !== entry.top) return 'not-latest'
      for (let step = 0; step < entry.steps; step++) doc.lines = past.pop()!
      runs.delete(runId)
      return 'undone'
    },
  })
  return { doc, surface }
}
const call = (name: string, input: Record<string, unknown> = {}) => ({ id: name, name, input })

describe('agent surface helper', () => {
  it('the host hears which run ends and answers listen only between runs', async () => {
    const ended: unknown[] = []
    const edits = documentEdits({ onDirty() {} })
    const surface = createAgentSurface<string>({
      domain: 'audio',
      systemPrompt: () => '',
      tools: () => [],
      selection: () => null,
      summarize: String,
      document: () => '',
      edits: () => edits,
      execute: () => ({ output: '', summary: '' }),
      endRun: (runId, { outside, continues }) => void ended.push([runId, outside, continues]),
      undoRun: () => 'gone',
      listen: ({ show }) => ({ runId: 'r2', shown: show ?? 'after' }),
    })
    await surface.beginRun({ runId: 'r1', attachmentIds: [], outside: true })
    await surface.endRun({ runId: 'r1' })
    await surface.beginRun({ runId: 'r2', attachmentIds: [], continues: 'r1' })
    expect(await surface.listen!({})).toMatchObject({ ok: false, code: 'busy' })
    await surface.endRun({ runId: 'r2' })
    expect(ended).toEqual([
      ['r1', true, undefined],
      ['r2', false, 'r1'],
    ])
    expect(await surface.listen!({ show: 'before' })).toEqual({
      ok: true,
      value: { runId: 'r2', shown: 'before' },
    })
    // an editor that offers no choice has nothing to say
    expect(await editor().surface.listen!({})).toEqual({ ok: true, value: null })
  })

  it('agent surface keeps a captured selection after focus moves', async () => {
    const { doc, surface } = editor()
    doc.selected = 'b'
    const context = await surface.inspect({})
    expect(context.ok && context.value.selection?.summary).toBe('Selected b')
    const id = context.ok ? context.value.selection!.id : ''
    doc.selected = null
    const again = await surface.inspect({ selectionId: id })
    expect(again.ok && again.value.selection).toEqual({ id, summary: 'Selected b' })
    await surface.beginRun({ runId: 'r1', selectionId: id, attachmentIds: [] })
    const result = await surface.execute({ runId: 'r1', call: call('append', { text: 'c' }) })
    expect(result.ok && result.value.summary).toBe('Appended (b)')
    surface.releaseSelection(id)
    expect(await surface.inspect({ selectionId: id })).toMatchObject({ ok: false, code: 'stale' })
  })

  it('agent surface refuses a second run and tools outside the catalog', async () => {
    const { doc, surface } = editor()
    expect((await surface.beginRun({ runId: 'r1', attachmentIds: [] })).ok).toBe(true)
    expect(await surface.beginRun({ runId: 'r2', attachmentIds: [] })).toMatchObject({
      ok: false,
      code: 'busy',
    })
    expect(await surface.execute({ runId: 'r1', call: call('save') })).toMatchObject({
      ok: false,
      code: 'unsupported',
    })
    expect(await surface.execute({ runId: 'r2', call: call('read') })).toMatchObject({
      ok: false,
      code: 'stale',
    })
    doc.readOnly = true
    expect(await surface.execute({ runId: 'r1', call: call('append') })).toMatchObject({
      ok: false,
      code: 'forbidden',
    })
    const context = await surface.inspect({})
    expect(context.ok && context.value.manifest.tools.map((tool) => tool.name)).toEqual([
      'read',
      'render',
    ])
    // the dock asks before an unchecked edit only: the manifest names the read tools
    expect(context.ok && context.value.manifest.readTools).toEqual(['read', 'render'])
    await surface.endRun({ runId: 'r1' })
    expect(await surface.execute({ runId: 'r1', call: call('read') })).toMatchObject({
      ok: false,
      code: 'stale',
    })
  })

  it('a tool that ignores Stop leaves the editor free for the next run, and edits nothing later', async () => {
    vi.useFakeTimers()
    try {
      const edits = documentEdits({ onDirty() {} })
      let text = 'a'
      let late!: () => void
      const outcome: unknown[] = []
      // what an editor shows over the document while a batch runs
      let veiled = false
      const surface = createAgentSurface<string>({
        async batch(work) {
          veiled = true
          try {
            return await work()
          } finally {
            veiled = false
          }
        },
        domain: 'text',
        systemPrompt: () => '',
        tools: () => [
          { tool: { name: 'wait', description: '', inputSchema: {} }, effect: 'edit' },
          { tool: { name: 'read', description: '', inputSchema: {} }, effect: 'read' },
        ],
        edits: () => edits,
        selection: () => null,
        summarize: String,
        document: () => text,
        async execute({ name }, run) {
          if (name === 'read') return { output: text, summary: '' }
          await new Promise<void>((resolve) => (late = resolve))
          try {
            run.commit(() => ((text = 'late'), edits.changed('text')))
          } catch (error) {
            outcome.push((error as Error).message)
          }
          return { output: '', summary: '' }
        },
        undoRun: () => 'gone',
      })
      await surface.inspect({})
      await surface.beginRun({ runId: 'r1', attachmentIds: [] })
      const waiting = surface.execute({ runId: 'r1', call: call('wait') })
      await vi.advanceTimersByTimeAsync(60_000)
      const ended = surface.endRun({ runId: 'r1' })
      // a tool that hears Stop has a moment to end by itself
      await vi.advanceTimersByTimeAsync(1000)
      expect(await surface.beginRun({ runId: 'r2', attachmentIds: [] })).toMatchObject({
        code: 'busy',
      })
      expect(veiled).toBe(true)
      await vi.advanceTimersByTimeAsync(5000)
      expect(await waiting).toMatchObject({ ok: false, code: 'stale' })
      expect(veiled).toBe(false)
      expect(await ended).toEqual({ ok: true, value: null })
      expect((await surface.beginRun({ runId: 'r2', attachmentIds: [] })).ok).toBe(true)
      late()
      await vi.advanceTimersByTimeAsync(0)
      expect(outcome).toEqual(['The run was stopped.'])
      expect(await surface.execute({ runId: 'r2', call: call('read') })).toMatchObject({
        value: { output: 'a' },
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('agent surface bounds the images a tool returns', async () => {
    const { surface } = editor()
    await surface.beginRun({ runId: 'r1', attachmentIds: [] })
    // a read tool stays available on a read-only document
    const result = await surface.execute({ runId: 'r1', call: call('render') })
    expect(result).toEqual({
      ok: true,
      value: {
        output:
          'Rendered\n[1 image(s) left out: not PNG, JPEG or WebP, or over the size or count limit]',
        summary: 'Rendered',
        images: [{ base64: 'QUJD', mime: 'image/png' }],
      },
    })
  })

  it('agent surface keeps editor error messages and hides thrown ones', async () => {
    const { surface } = editor()
    await surface.inspect({})
    await surface.beginRun({ runId: 'r1', attachmentIds: [] })
    expect(await surface.execute({ runId: 'r1', call: call('refuse') })).toEqual({
      ok: false,
      code: 'invalid',
      message: 'Line 9 does not exist.',
    })
    expect(await surface.execute({ runId: 'r1', call: call('explode') })).toEqual({
      ok: false,
      code: 'invalid',
      message: 'The editor could not run this tool.',
    })
  })

  it('agent surface undoes a run only while it is the latest change', async () => {
    const { doc, surface } = editor()
    await surface.inspect({})
    await surface.beginRun({ runId: 'r1', attachmentIds: [] })
    await surface.execute({ runId: 'r1', call: call('append', { text: 'c' }) })
    await surface.execute({ runId: 'r1', call: call('append', { text: 'd' }) })
    expect(await surface.undoRun({ runId: 'r1' })).toMatchObject({ ok: false, code: 'busy' })
    await surface.endRun({ runId: 'r1' })
    const afterRun = doc.lines
    doc.lines = [...doc.lines, 'manual']
    expect(await surface.undoRun({ runId: 'r1' })).toEqual({ ok: true, value: 'not-latest' })
    doc.lines = afterRun
    expect(await surface.undoRun({ runId: 'r1' })).toEqual({ ok: true, value: 'undone' })
    expect(doc.lines).toEqual(['a', 'b'])
    expect(await surface.undoRun({ runId: 'r1' })).toEqual({ ok: true, value: 'gone' })
  })

  it("agent surface offers the host's catalog for the captured selection", async () => {
    const { doc, surface } = editor()
    const names = (reply: Awaited<ReturnType<typeof surface.inspect>>) =>
      reply.ok ? reply.value.manifest.tools.map((tool) => tool.name) : []
    expect(names(await surface.inspect({}))).toContain('explode')
    doc.selected = 'b'
    const context = await surface.inspect({})
    expect(names(context)).not.toContain('explode')
    const id = context.ok ? context.value.selection!.id : ''
    await surface.beginRun({ runId: 'r1', selectionId: id, attachmentIds: [] })
    expect(await surface.execute({ runId: 'r1', call: call('explode') })).toMatchObject({
      ok: false,
      code: 'unsupported',
    })
  })

  it("agent surface hands a tool's progress to its own call only", async () => {
    const { surface } = editor()
    await surface.beginRun({ runId: 'r1', attachmentIds: [] })
    const seen: unknown[] = []
    const read = await surface.execute(
      { runId: 'r1', call: call('read') },
      { onProgress: (progress) => seen.push(progress) },
    )
    expect(read.ok).toBe(true)
    expect(seen).toEqual([
      { done: 1, total: 2 },
      { done: 2, total: 2 },
    ])
    // a call without a listener, and a listener that throws, change nothing
    expect((await surface.execute({ runId: 'r1', call: call('read') })).ok).toBe(true)
    const throwing = await surface.execute(
      { runId: 'r1', call: call('read') },
      {
        onProgress: () => {
          throw new Error('panel gone')
        },
      },
    )
    expect(throwing.ok).toBe(true)
    expect(seen).toHaveLength(2)
  })

  it('agent surface assesses a destructive call without running it', async () => {
    const { doc, surface } = editor()
    await surface.inspect({})
    await surface.beginRun({ runId: 'r1', attachmentIds: [] })
    const many = await surface.assess!({ runId: 'r1', call: call('append', { many: [1, 2, 3] }) })
    expect(many).toEqual({ ok: true, value: { kind: 'delete-content', count: 3 } })
    expect(doc.lines).toEqual(['a', 'b'])
    // a harmless input, a tool without a predicate and an unknown tool are not destructive
    expect(await surface.assess!({ runId: 'r1', call: call('append', { text: 'c' }) })).toEqual({
      ok: true,
      value: null,
    })
    expect(await surface.assess!({ runId: 'r1', call: call('read') })).toEqual({
      ok: true,
      value: null,
    })
    expect(await surface.assess!({ runId: 'r1', call: call('nope') })).toEqual({
      ok: true,
      value: null,
    })
    // an edit the predicate cannot judge fails closed: the dock asks the user
    expect(
      await surface.assess!({ runId: 'r1', call: call('append', { unreadable: true }) }),
    ).toMatchObject({ ok: false, code: 'invalid' })
    // a read-only document refuses the edit itself, so there is nothing to confirm
    doc.readOnly = true
    expect(await surface.assess!({ runId: 'r1', call: call('append', { many: [1] }) })).toEqual({
      ok: true,
      value: null,
    })
  })
})

describe('SAVE_THROUGH_WORKSPACE', () => {
  it('the editor prompt sends saving and exporting to the workspace tools', () => {
    // docs/spec/ai.md: editor tools never save; the workspace tools save and export
    for (const tool of ['document_save', 'document_save_as', 'document_export']) {
      expect(SAVE_THROUGH_WORKSPACE).toContain(tool)
    }
    expect(SAVE_THROUGH_WORKSPACE).not.toContain('Never save, export')
  })
})
