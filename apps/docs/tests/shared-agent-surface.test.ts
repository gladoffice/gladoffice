// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import type { AgentContext, Reply } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { AGENT_TOOLS } from '@gladoffice/docs-core/ai/tools'
import { createDocsAgentSurface, type DocsAgentOptions } from '../src/renderer/ai/agent-surface'
import { addQueueAnchor, queueAnchorRange } from '@gladoffice/docs-core/editor/ai-queue-anchors'

const disposers: Array<() => void> = []
afterEach(() =>
  disposers
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose()),
)
const value = <T>(reply: Reply<T>): T => {
  expect(reply.ok).toBe(true)
  if (!reply.ok) throw new Error(reply.message)
  return reply.value
}
const paragraph = (text: string) => ({ type: 'docParagraph', content: [{ type: 'text', text }] })
function fixture(
  overrides: Partial<DocsAgentOptions> = {},
  beforeAdapter?: (editor: Editor) => void,
) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: ['Alpha original.', 'Beta original.', 'Manual area.'].map(paragraph),
    },
  })
  beforeAdapter?.(editor)
  const state = { source: 1, policy: 1, editable: true, external: '0' }
  const verify = vi.fn(async () => null as string | null)
  const adapter = createDocsAgentSurface({
    sessionId: 'docs-session',
    getEditor: () => editor,
    getSourceGeneration: () => state.source,
    getPolicy: () => ({ revision: state.policy, editable: state.editable }),
    getExternalRevision: () => state.external,
    getNumIds: () => ({ bullet: null, ordered: null }),
    verifyResponse: verify,
    ...overrides,
  })
  disposers.push(
    () => editor.destroy(),
    () => adapter.dispose(),
  )
  let counter = 0
  const request = () => ({ requestId: `request-${++counter}`, sessionId: 'docs-session' })
  const inspect = async () => value(await adapter.surface.inspect(request()))
  const begin = async (context?: AgentContext, runId = 'run-1', attachmentIds: string[] = []) => {
    const captured = context ?? (await inspect())
    value(await adapter.surface.setAccess({ generation: 1, available: true }))
    value(
      await adapter.surface.beginRun({
        ...request(),
        runId,
        contextId: captured.contextId,
        expected: captured.stamp,
        policyRevision: captured.manifest.policyRevision,
        accessGeneration: 1,
        attachmentIds,
      }),
    )
    return captured
  }
  const call = (
    expected: AgentContext['stamp'],
    name: string,
    input: Record<string, unknown>,
    operationId = `operation-${++counter}`,
    runId = 'run-1',
  ) => ({
    ...request(),
    runId,
    operationId,
    expected,
    call: { id: `tool-${counter}`, name, input },
  })
  const replace = (stamp: AgentContext['stamp'], index: number, text: string) =>
    call(stamp, 'replace_blocks', {
      startBlockIndex: index,
      endBlockIndex: index,
      html: `<p>${text}</p>`,
    })
  return { editor, state, verify, adapter, request, inspect, begin, call, replace }
}

describe('Docs shared agent surface', () => {
  it('inspect reuses canonical catalog and keeps captured selection after focus moves', async () => {
    const f = fixture()
    f.editor.commands.setTextSelection({ from: 1, to: 6 })
    const selection = value(f.adapter.captureSelection())
    f.editor.commands.setTextSelection(20)
    const context = value(
      await f.adapter.surface.inspect({ ...f.request(), selectionId: selection.id }),
    )
    expect(context.document).toContain('Selected text (5 characters): "Alpha"')
    expect(context.selection?.id).toBe(selection.id)
    for (const { tool } of context.manifest.tools)
      expect(tool).toEqual(AGENT_TOOLS.find((entry) => entry.name === tool.name))
    expect(context.manifest.tools.some(({ tool }) => tool.name === 'web_search')).toBe(false)
    await f.begin(context)
    value(
      await f.adapter.surface.execute(
        f.call(context.stamp, 'replace_selection', { html: 'First' }),
      ),
    )
    expect(f.editor.state.doc.child(0).textContent).toBe('First original.')
    expect(f.editor.state.doc.child(1).textContent).toBe('Beta original.')
  })

  it('body tools edit the real document once and retain canonical tool output', async () => {
    const f = fixture()
    const context = await f.begin()
    const request = f.replace(context.stamp, 0, 'AI change.')
    const result = value(await f.adapter.surface.execute(request))
    expect(result.execution.mutated).toBe(true)
    expect(result.execution.output).toContain('Replaced blocks 0-0')
    expect(result.receipts).toHaveLength(1)
    expect(result.receipts[0].undo).toBe('selective')
    expect(value(await f.adapter.surface.execute({ ...request, requestId: 'retry' }))).toEqual(
      result,
    )
    expect(
      await f.adapter.surface.execute({ ...request, call: { ...request.call, input: {} } }),
    ).toMatchObject({ ok: false, code: 'invalid' })
    expect(f.editor.state.doc.child(0).textContent).toBe('AI change.')
    expect(
      value(await f.adapter.surface.queryRun({ ...f.request(), runId: 'run-1' })).receipts,
    ).toHaveLength(1)
  })

  it('invalid operations reject atomically and unsupported hosted tools cannot run', async () => {
    const f = fixture()
    const context = await f.begin()
    const before = f.editor.getJSON()
    const result = value(
      await f.adapter.surface.execute(
        f.call(context.stamp, 'apply_ops', {
          ops: [
            { op: 'setFont', target: { blockIndexes: [0] }, bold: true },
            { op: 'doesNotExist' },
          ],
        }),
      ),
    )
    expect(result.execution.isError).toBe(true)
    expect(result.receipts).toEqual([])
    expect(f.editor.getJSON()).toEqual(before)
    expect(
      await f.adapter.surface.execute(
        f.call(context.stamp, 'create_document', { title: 'Bad', content: 'Bad' }),
      ),
    ).toMatchObject({ ok: false, code: 'unsupported' })
  })

  it.each(['source', 'revision', 'policy', 'permission', 'external'] as const)(
    '%s changes reject staged mutations',
    async (kind) => {
      const f = fixture()
      const context = await f.begin()
      const pending = f.adapter.surface.execute(f.replace(context.stamp, 0, 'Should not land.'))
      await Promise.resolve()
      if (kind === 'source') f.state.source++
      if (kind === 'revision') f.editor.commands.insertContentAt(1, 'Manual ')
      if (kind === 'policy') f.state.policy++
      if (kind === 'permission') f.state.editable = false
      if (kind === 'external') f.state.external = '1'
      expect(await pending).toMatchObject({
        ok: false,
        code: kind === 'permission' ? 'forbidden' : 'stale',
      })
      expect(f.editor.state.doc.textContent).not.toContain('Should not land.')
    },
  )

  it.each(['cancel', 'Forget', 'dispose'] as const)('%s rejects staged edits', async (action) => {
    const f = fixture()
    const context = await f.begin()
    const pending = f.adapter.surface.execute(f.replace(context.stamp, 0, 'Should not land.'))
    await Promise.resolve()
    const settle =
      action === 'cancel'
        ? f.adapter.surface.endRun({ ...f.request(), runId: 'run-1', outcome: 'canceled' })
        : action === 'Forget'
          ? f.adapter.surface.setAccess({ generation: 2, available: false })
          : (f.adapter.dispose(), Promise.resolve())
    expect(await pending).toMatchObject({
      ok: false,
      code: action === 'dispose' ? 'disposed' : 'aborted',
    })
    await settle
    expect(f.editor.state.doc.child(0).textContent).toBe('Alpha original.')
  })

  it('cancel retains already committed receipts and provider removal still permits undo', async () => {
    const f = fixture()
    const context = await f.begin()
    const done = value(await f.adapter.surface.execute(f.replace(context.stamp, 0, 'AI change.')))
    const states = value(await f.adapter.surface.setAccess({ generation: 2, available: false }))
    expect(states[0].receipts).toEqual(done.receipts)
    expect(await f.adapter.surface.setAccess({ generation: 1, available: true })).toMatchObject({
      ok: false,
      code: 'stale',
    })
    const undone = value(
      await f.adapter.surface.undo({
        ...f.request(),
        target: { runId: 'run-1' },
        expected: done.current,
      }),
    )
    expect(undone.status).toBe('undone')
    expect(f.editor.state.doc.child(0).textContent).toBe('Alpha original.')
  })

  it('whole-run undo preserves unrelated later manual changes', async () => {
    const f = fixture()
    const context = await f.begin()
    const first = value(await f.adapter.surface.execute(f.replace(context.stamp, 0, 'AI first.')))
    value(await f.adapter.surface.execute(f.replace(first.current, 1, 'AI second.')))
    value(await f.adapter.surface.endRun({ ...f.request(), runId: 'run-1', outcome: 'finished' }))
    const end = f.editor.state.doc.content.size - 1
    f.editor.commands.insertContentAt(end, ' User addition.')
    f.state.external = 'manual-watermark'
    const current = await f.inspect()
    const result = value(
      await f.adapter.surface.undo({
        ...f.request(),
        target: { runId: 'run-1' },
        expected: current.stamp,
      }),
    )
    expect(result.status).toBe('undone')
    expect(result.undoneReceiptIds).toHaveLength(2)
    expect(f.editor.state.doc.child(0).textContent).toBe('Alpha original.')
    expect(f.editor.state.doc.child(1).textContent).toBe('Beta original.')
    expect(f.editor.state.doc.child(2).textContent).toBe('Manual area. User addition.')
    expect(f.state.external).toBe('manual-watermark')
    expect(f.editor.commands.undo()).toBe(true)
    expect(f.editor.state.doc.child(0).textContent).toBe('AI first.')
    expect(f.editor.state.doc.child(2).textContent).toBe('Manual area. User addition.')
  })

  it('overlapping manual edits make whole-run undo atomic conflict', async () => {
    const f = fixture()
    const context = await f.begin()
    const first = value(await f.adapter.surface.execute(f.replace(context.stamp, 0, 'AI first.')))
    value(await f.adapter.surface.execute(f.replace(first.current, 1, 'AI second.')))
    f.editor.commands.insertContentAt(1, 'Manual overlap ')
    const before = f.editor.getJSON()
    const current = await f.inspect()
    const result = value(
      await f.adapter.surface.undo({
        ...f.request(),
        target: { runId: 'run-1' },
        expected: current.stamp,
      }),
    )
    expect(result.status).toBe('conflict')
    expect(f.editor.getJSON()).toEqual(before)
  })

  it('whole-run undo handles repeated rewrites of the same block', async () => {
    const f = fixture()
    const context = await f.begin()
    const first = value(await f.adapter.surface.execute(f.replace(context.stamp, 0, 'AI first.')))
    const second = value(
      await f.adapter.surface.execute(f.replace(first.current, 0, 'AI second version.')),
    )
    expect(
      value(
        await f.adapter.surface.undo({
          ...f.request(),
          target: { runId: 'run-1' },
          expected: second.current,
        }),
      ).status,
    ).toBe('undone')
    expect(f.editor.state.doc.child(0).textContent).toBe('Alpha original.')
  })

  it('async response verification cannot revive a canceled run', async () => {
    const f = fixture()
    await f.begin()
    let complete!: (text: string) => void
    f.verify.mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve
        }),
    )
    const pending = f.adapter.surface.verifyResponse!({
      ...f.request(),
      runId: 'run-1',
      text: 'Done.',
      executed: [],
    })
    await Promise.resolve()
    await f.adapter.surface.endRun({ ...f.request(), runId: 'run-1', outcome: 'canceled' })
    complete('Correct your claim.')
    expect(await pending).toMatchObject({ ok: false, code: 'aborted' })
  })
})

it('body tools preserve track changes and mapped edit queues', async () => {
  const f = fixture({ getTrack: () => ({ author: 'AI Assistant' }) })
  const start = f.editor.state.doc.child(0).nodeSize + 1
  addQueueAnchor(f.editor, 'queued', start, start + 4)
  const context = await f.begin()
  const result = value(
    await f.adapter.surface.execute(f.replace(context.stamp, 0, 'Tracked change.')),
  )
  expect(JSON.stringify(f.editor.getJSON())).toContain('"type":"ins"')
  expect(JSON.stringify(f.editor.getJSON())).toContain('"type":"del"')
  const anchor = queueAnchorRange(f.editor.state, 'queued')!
  expect(f.editor.state.doc.textBetween(anchor.from, anchor.to)).toBe('Beta')
  expect(
    value(
      await f.adapter.surface.undo({
        ...f.request(),
        target: { runId: 'run-1' },
        expected: result.current,
      }),
    ).status,
  ).toBe('undone')
  expect(f.editor.state.doc.child(0).textContent).toBe('Alpha original.')
})

it('an injected writer commits through real canonical operations after preparation', async () => {
  const write = vi.fn(async (_spec, progress: (html: string) => void) => {
    progress('<p>Prepared draft.</p>')
    return { ok: true, html: '<p>Prepared final.</p>' }
  })
  const f = fixture({ getWriter: () => ({ write }) })
  const context = await f.begin()
  const result = value(
    await f.adapter.surface.execute(
      f.call(context.stamp, 'write_document', { plan: 'A short passage.', afterBlockIndex: 0 }),
    ),
  )
  expect(result.execution.mutated).toBe(true)
  expect(f.editor.state.doc.child(1).textContent).toBe('Prepared final.')
  expect(write).toHaveBeenCalledTimes(1)
})

it('Stop settles an uncooperative writer and its late result cannot edit', async () => {
  let finish!: (result: { ok: boolean; html: string }) => void
  const write = vi.fn(
    () =>
      new Promise<{ ok: boolean; html: string }>((resolve) => {
        finish = resolve
      }),
  )
  const f = fixture({ getWriter: () => ({ write }) })
  const context = await f.begin()
  const pending = f.adapter.surface.execute(
    f.call(context.stamp, 'write_document', { plan: 'A passage.', afterBlockIndex: 0 }),
  )
  await Promise.resolve()
  expect(write).toHaveBeenCalledTimes(1)
  const stopped = await f.adapter.surface.endRun({
    ...f.request(),
    runId: 'run-1',
    outcome: 'canceled',
  })
  expect(value(stopped).receipts).toEqual([])
  expect(await pending).toMatchObject({ ok: false, code: 'aborted' })
  finish({ ok: true, html: '<p>Too late.</p>' })
  await Promise.resolve()
  expect(f.editor.state.doc.textContent).not.toContain('Too late.')
})

it('picture tools resolve only explicit run attachments and never arbitrary URLs', async () => {
  const original = globalThis.Image
  class DecodedImage {
    naturalWidth = 1
    naturalHeight = 1
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    set src(_value: string) {
      queueMicrotask(() => this.onload?.())
    }
  }
  globalThis.Image = DecodedImage as unknown as typeof Image
  disposers.push(() => {
    globalThis.Image = original
  })
  const resolveAttachment = vi.fn(async () => ({
    dataUrl:
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
  }))
  const f = fixture({ resolveAttachment })
  const context = await f.begin(undefined, 'run-1', ['owner-image'])
  const denied = await f.adapter.surface.execute(
    f.call(context.stamp, 'insert_picture', {
      url: 'https://external.invalid/private-image',
      afterBlockIndex: 0,
    }),
  )
  expect(denied).toMatchObject({ ok: false, code: 'forbidden' })
  expect(resolveAttachment).not.toHaveBeenCalled()
  const notAttached = await f.adapter.surface.execute(
    f.call(context.stamp, 'insert_picture', { url: 'attachment:other-image', afterBlockIndex: 0 }),
  )
  expect(notAttached).toMatchObject({ ok: false, code: 'forbidden' })
  const result = value(
    await f.adapter.surface.execute(
      f.call(context.stamp, 'insert_picture', {
        url: 'attachment:owner-image',
        afterBlockIndex: 0,
        altText: 'User image',
      }),
    ),
  )
  expect(result.execution.mutated).toBe(true)
  expect(f.editor.state.doc.child(1).attrs.blockType).toBe('image')
  expect(f.editor.state.doc.child(1).attrs.genImage.altText).toBe('User image')
  expect(resolveAttachment).toHaveBeenCalledTimes(1)
})

it('selective undo preserves manual block insertions immediately beside AI content', async () => {
  const f = fixture()
  const context = await f.begin()
  value(
    await f.adapter.surface.execute(
      f.call(context.stamp, 'insert_content', { afterBlockIndex: 0, html: '<p>AI inserted.</p>' }),
    ),
  )
  const pos = f.editor.state.doc.child(0).nodeSize
  f.editor.commands.insertContentAt(pos, paragraph('Manual neighbor.'))
  const current = await f.inspect()
  expect(
    value(
      await f.adapter.surface.undo({
        ...f.request(),
        target: { runId: 'run-1' },
        expected: current.stamp,
      }),
    ).status,
  ).toBe('undone')
  expect(f.editor.state.doc.childCount).toBe(4)
  expect(f.editor.state.doc.child(1).textContent).toBe('Manual neighbor.')
  expect(f.editor.state.doc.textContent).not.toContain('AI inserted.')
})

it('selective undo restores deleted blocks and preserves a later unrelated paragraph edit', async () => {
  const f = fixture()
  const context = await f.begin()
  value(
    await f.adapter.surface.execute(
      f.call(context.stamp, 'apply_ops', {
        ops: [{ op: 'deleteBlocks', target: { blockIndexes: [0] } }],
      }),
    ),
  )
  f.editor.commands.insertContentAt(f.editor.state.doc.content.size - 1, ' Manual addition.')
  const current = await f.inspect()
  expect(
    value(
      await f.adapter.surface.undo({
        ...f.request(),
        target: { runId: 'run-1' },
        expected: current.stamp,
      }),
    ).status,
  ).toBe('undone')
  expect(f.editor.state.doc.child(0).textContent).toBe('Alpha original.')
  expect(f.editor.state.doc.child(2).textContent).toBe('Manual area. Manual addition.')
})

it('sparse formatting undo preserves manual changes between touched blocks', async () => {
  const f = fixture()
  const context = await f.begin()
  value(
    await f.adapter.surface.execute(
      f.call(context.stamp, 'apply_ops', {
        ops: [{ op: 'setFont', target: { blockIndexes: [0, 2] }, bold: true }],
      }),
    ),
  )
  const from = f.editor.state.doc.child(0).nodeSize + 1
  f.editor.commands.insertContentAt(from, 'Manual middle ')
  const current = await f.inspect()
  expect(
    value(
      await f.adapter.surface.undo({
        ...f.request(),
        target: { runId: 'run-1' },
        expected: current.stamp,
      }),
    ).status,
  ).toBe('undone')
  expect(f.editor.state.doc.child(1).textContent).toBe('Manual middle Beta original.')
  expect(JSON.stringify(f.editor.state.doc.child(0).toJSON())).not.toContain('"type":"bold"')
})

it('a stale run cannot adopt a fresh stamp to bypass a manual edit', async () => {
  const f = fixture()
  await f.begin()
  f.editor.commands.insertContentAt(1, 'Manual ')
  const latest = await f.inspect()
  expect(
    await f.adapter.surface.execute(f.replace(latest.stamp, 0, 'Do not replace.')),
  ).toMatchObject({ ok: false, code: 'stale' })
  expect(f.editor.state.doc.child(0).textContent).toBe('Manual Alpha original.')
})

it('batch capture resolves live anchors bottom-up and preserves queue-order echo without consuming', async () => {
  const f = fixture()
  addQueueAnchor(f.editor, 'first', 1, 6)
  const from = f.editor.state.doc.child(0).nodeSize + f.editor.state.doc.child(1).nodeSize + 1
  addQueueAnchor(f.editor, 'last', from, from + 6)
  const batch = value(
    f.adapter.captureQueue([
      { qid: 'first', instruction: 'Rewrite first', capturedText: 'Alpha' },
      { qid: 'gone', instruction: 'Rewrite missing', capturedText: 'Gone' },
      { qid: 'last', instruction: 'Rewrite last', capturedText: 'Manual' },
    ]),
  )
  expect(batch.instruction.indexOf('Block 2')).toBeLessThan(batch.instruction.indexOf('Block 0'))
  expect(batch.summary.indexOf('Rewrite first')).toBeLessThan(batch.summary.indexOf('Rewrite last'))
  expect(batch.items[1].target).toBeNull()
  expect(batch.consumeQids).toEqual(['first', 'gone', 'last'])
  expect(queueAnchorRange(f.editor.state, 'first')).not.toBeNull()
  f.editor.commands.setTextSelection(20)
  const context = value(
    await f.adapter.surface.inspect({ ...f.request(), selectionId: batch.selectionId }),
  )
  await f.begin(context)
  const outside = await f.adapter.surface.execute(f.replace(context.stamp, 1, 'Forbidden middle.'))
  expect(outside).toMatchObject({ ok: false, code: 'forbidden' })
  const first = value(
    await f.adapter.surface.execute(f.replace(context.stamp, 2, 'Third queued edit.')),
  )
  value(await f.adapter.surface.execute(f.replace(first.current, 0, 'First queued edit.')))
  expect(f.editor.state.doc.child(0).textContent).toBe('First queued edit.')
  expect(f.editor.state.doc.child(1).textContent).toBe('Beta original.')
  expect(f.editor.state.doc.child(2).textContent).toBe('Third queued edit.')
})

it('batch locate and release use real anchors and expired captures cannot run', async () => {
  const f = fixture()
  addQueueAnchor(f.editor, 'item', 1, 6)
  const batch = value(
    f.adapter.captureQueue([{ qid: 'item', instruction: 'Rewrite', capturedText: 'Alpha' }]),
  )
  expect(value(f.adapter.locateQueue('item'))).toBe(true)
  expect(f.editor.state.selection.from).toBe(1)
  expect(value(f.adapter.locateQueue('missing'))).toBe(false)
  f.adapter.releaseSelection(batch.selectionId)
  expect(
    await f.adapter.surface.inspect({ ...f.request(), selectionId: batch.selectionId }),
  ).toMatchObject({ ok: false, code: 'expired' })
})

it('a delayed attachment resolver cannot edit a replacement source', async () => {
  let finish!: (value: { dataUrl: string }) => void
  const resolveAttachment = vi.fn(
    () =>
      new Promise<{ dataUrl: string }>((resolve) => {
        finish = resolve
      }),
  )
  const f = fixture({ resolveAttachment })
  const context = await f.begin(undefined, 'run-1', ['image'])
  const pending = f.adapter.surface.execute(
    f.call(context.stamp, 'insert_picture', { url: 'attachment:image' }),
  )
  await Promise.resolve()
  expect(resolveAttachment).toHaveBeenCalledTimes(1)
  f.state.source++
  finish({ dataUrl: 'data:image/png;base64,AQID' })
  expect(await pending).toMatchObject({ ok: false, code: 'stale' })
  expect(f.editor.state.doc.childCount).toBe(3)
})

it.each(['source swap', 'subscriber edit', 'subscriber throw'] as const)(
  '%s after an edit commit cannot reconcile as an empty successful run',
  async (mode) => {
    const f = fixture()
    const context = await f.begin()
    let fired = false
    let during: ReturnType<typeof f.adapter.surface.queryRun> | undefined
    f.editor.on('transaction', ({ transaction }) => {
      if (fired || !transaction.docChanged) return
      fired = true
      during = f.adapter.surface.queryRun({ ...f.request(), runId: 'run-1' })
      if (mode === 'source swap') f.state.source++
      else if (mode === 'subscriber edit') f.editor.commands.insertContent('Subscriber edit.')
      else throw new Error('Subscriber failed after the view accepted the transaction.')
    })
    expect(
      await f.adapter.surface.execute(f.replace(context.stamp, 0, 'Committed AI text.')),
    ).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(fired).toBe(true)
    expect(await during).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(
      await f.adapter.surface.endRun({ ...f.request(), runId: 'run-1', outcome: 'finished' }),
    ).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(await f.adapter.surface.queryRun({ ...f.request(), runId: 'run-1' })).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    expect(await f.adapter.surface.setAccess({ generation: 2, available: false })).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    const fresh = await f.inspect()
    expect(
      await f.adapter.surface.beginRun({
        ...f.request(),
        runId: 'new-run',
        contextId: fresh.contextId,
        expected: fresh.stamp,
        policyRevision: fresh.manifest.policyRevision,
        accessGeneration: 2,
        attachmentIds: [],
      }),
    ).toMatchObject({ ok: false, code: 'indeterminate' })
  },
)

it.each(['source swap', 'subscriber edit', 'subscriber throw'] as const)(
  '%s after undo cannot publish a false authoritative receipt ledger',
  async (mode) => {
    const f = fixture()
    const context = await f.begin()
    value(await f.adapter.surface.execute(f.replace(context.stamp, 0, 'AI change.')))
    value(await f.adapter.surface.endRun({ ...f.request(), runId: 'run-1', outcome: 'finished' }))
    let fired = false
    f.editor.on('transaction', ({ transaction }) => {
      if (fired || !transaction.docChanged) return
      fired = true
      if (mode === 'source swap') f.state.source++
      else if (mode === 'subscriber edit') f.editor.commands.insertContent('Subscriber edit.')
      else throw new Error('Undo subscriber failed after commit.')
    })
    const before = await f.inspect()
    expect(
      await f.adapter.surface.undo({
        ...f.request(),
        target: { runId: 'run-1' },
        expected: before.stamp,
      }),
    ).toMatchObject({ ok: true, value: { status: 'indeterminate' } })
    expect(fired).toBe(true)
    expect(await f.adapter.surface.queryRun({ ...f.request(), runId: 'run-1' })).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    const after = f.editor.getJSON()
    const current = await f.inspect()
    expect(
      await f.adapter.surface.undo({
        ...f.request(),
        target: { runId: 'run-1' },
        expected: current.stamp,
      }),
    ).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(f.editor.getJSON()).toEqual(after)
  },
)

it('a manual commit hidden by an earlier throwing subscriber expires the map journal and active run', async () => {
  const f = fixture({}, (editor) =>
    editor.on('transaction', ({ transaction }) => {
      if (transaction.getMeta('throwBeforeAgent')) throw new Error('Earlier listener failed.')
    }),
  )
  const context = await f.begin()
  const edited = value(await f.adapter.surface.execute(f.replace(context.stamp, 0, 'AI change.')))
  expect(() =>
    f.editor.view.dispatch(
      f.editor.state.tr.insertText('Manual prefix. ', 1).setMeta('throwBeforeAgent', true),
    ),
  ).toThrow('Earlier listener failed.')
  const manual = f.editor.getJSON()
  expect(
    await f.adapter.surface.execute(f.replace(edited.current, 1, 'Must not land.')),
  ).toMatchObject({ ok: false, code: 'stale' })
  const fresh = await f.inspect()
  expect(fresh.stamp.revision).not.toBe(edited.current.revision)
  expect(
    await f.adapter.surface.undo({
      ...f.request(),
      target: { runId: 'run-1' },
      expected: fresh.stamp,
    }),
  ).toMatchObject({ ok: true, value: { status: 'expired' } })
  expect(f.editor.getJSON()).toEqual(manual)
})
