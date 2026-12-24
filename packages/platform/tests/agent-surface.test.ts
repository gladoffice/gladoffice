// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { AgentSurfaceError, createAgentSurface, SAVE_THROUGH_WORKSPACE } from '../src/agent-surface'
import type { AgentToolCapability, UndoStatus } from '../src/agent'

/** A tiny editor: a list of lines with an undo stack of whole states. */
function editor() {
  const doc = { lines: ['a', 'b'], selected: null as string | null, readOnly: false }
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
      doc.lines = [...doc.lines, String(call.input.text)]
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
    const surface = createAgentSurface<string>({
      domain: 'audio',
      systemPrompt: () => '',
      tools: () => [],
      selection: () => null,
      summarize: String,
      document: () => '',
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

describe('places', () => {
  it('an edit by a place the person moved is refused until the model reads, also after a wait', async () => {
    let lines = ['a', 'b']
    let loaded: (() => void) | undefined
    const tool = (name: string, effect: 'read' | 'edit'): AgentToolCapability => ({
      tool: { name, description: name, inputSchema: {} },
      effect,
      destructive: () => ({ kind: 'delete-content', count: 1 }),
    })
    const surface = createAgentSurface<string>({
      domain: 'text',
      systemPrompt: () => '',
      tools: () => [tool('read', 'read'), tool('guide', 'read'), tool('set', 'edit')],
      places: {
        now: () => lines,
        used: (call) => call.input.line !== undefined,
        shown: /^read$/,
        words: 'line numbers',
        read: 'read',
      },
      selection: () => 'b',
      summarize: (s) => s,
      document: () => lines.join('\n'),
      async execute({ name, input }, run) {
        if (name !== 'set') return { output: '', summary: '' }
        if (input.slow) await new Promise<void>((resolve) => (loaded = resolve))
        run.assertPlaces()
        lines = [...lines, 'mine']
        return { output: '', summary: '', mutated: true }
      },
      undoRun() {
        lines = lines.slice(0, -1)
        return 'undone'
      },
    })
    const context = await surface.inspect({})
    const selectionId = context.ok ? context.value.selection!.id : ''
    await surface.beginRun({ runId: 'r', selectionId, attachmentIds: [] })
    const run = (name: string, input = {}) =>
      surface.execute({ runId: 'r', call: call(name, input) })
    const assess = () => surface.assess!({ runId: 'r', call: call('set', { line: 1 }) })
    const typed = () => (lines = ['typed', ...lines])
    expect(await run('set', { line: 1 })).toMatchObject({ ok: true })
    expect(await run('set', { line: 1 })).toMatchObject({ ok: true })
    expect(await assess()).toMatchObject({ value: { kind: 'delete-content' } })

    typed()
    const refused = await run('set', { line: 1 })
    expect(refused).toMatchObject({ ok: false, code: 'stale' })
    expect(!refused.ok && refused.message).toContain('selection of the request may have moved')
    // execute refuses it: the dock has nothing to ask
    expect(await assess()).toEqual({ ok: true, value: null })
    // a guide, the dock looking for itself and an edit without a place show the model nothing
    await run('guide')
    await surface.inspect({})
    expect(await run('set')).toMatchObject({ ok: true })
    expect(await run('set', { line: 1 })).toMatchObject({ ok: false, code: 'stale' })
    await run('read')
    expect(await run('set', { line: 1 })).toMatchObject({ ok: true })

    // the person types while the call waits for a picture
    const slow = run('set', { line: 1, slow: true })
    await vi.waitFor(() => expect(loaded).toBeDefined())
    typed()
    const now = lines
    loaded!()
    expect(await slow).toMatchObject({ ok: false, code: 'stale' })
    expect(lines).toBe(now)

    // the run's own undo is no edit of the person's, and shows none
    const again = async (runId: string) => {
      await surface.endRun({ runId: 'r' })
      expect(await surface.undoRun({ runId: 'r' })).toEqual({ ok: true, value: 'undone' })
      await surface.beginRun({ runId, attachmentIds: [] })
      const reply = await surface.execute({ runId, call: call('set', { line: 1 }) })
      await surface.endRun({ runId })
      await surface.beginRun({ runId: 'r', attachmentIds: [] })
      return reply
    }
    expect(await again('typed')).toMatchObject({ ok: false, code: 'stale' })
    await run('read')
    expect(await again('undone')).toMatchObject({ ok: true })

    // the third refusal of a run: a person who keeps typing must not keep the model going
    const messages: string[] = []
    for (let i = 0; i < 3; i++) {
      typed()
      const reply = await run('set', { line: 1 })
      messages.push(reply.ok ? '' : reply.message)
      await run('read')
    }
    expect(messages.map((text) => /read it again/.test(text))).toEqual([true, true, false])
    expect(messages[2]).toMatch(/still editing.*Stop here/)

    // a call that waited after its run ended commits nothing
    loaded = undefined as typeof loaded
    const late = run('set', { slow: true })
    await vi.waitFor(() => expect(loaded).toBeDefined())
    const ended = surface.endRun({ runId: 'r' })
    const kept = lines
    loaded!()
    expect(await late).toMatchObject({ ok: false, code: 'stale' })
    await ended
    expect(lines).toBe(kept)

    // what the app's own assistant sees and edits is not seen by an outside agent, nor the reverse
    const outside = async (runId: string) => {
      await surface.beginRun({ runId, attachmentIds: [], outside: true })
      const reply = await surface.execute({ runId, call: call('set', { line: 1 }) })
      await surface.endRun({ runId })
      return reply
    }
    await surface.inspect({ outside: true })
    expect(await outside('o1')).toMatchObject({ ok: true })
    await surface.inspect({})
    await surface.beginRun({ runId: 'own', attachmentIds: [] })
    await surface.execute({ runId: 'own', call: call('set', { line: 1 }) })
    await surface.endRun({ runId: 'own' })
    expect(await outside('o2')).toMatchObject({ ok: false, code: 'stale' })
    await surface.inspect({ outside: true })
    expect(await outside('o3')).toMatchObject({ ok: true })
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
