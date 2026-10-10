// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import type { AgentSurface, DocumentStamp, Reply } from '@gladoffice/platform'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, ShapeElement, TextElement } from '../types'
import { createDocument, createShape, createText } from '../utils/factory'
import { layoutElements, layoutsOf } from '../layouts/layouts'
import { checkDesign } from './validate'
import { createArtboardAgentSurface } from './surface'

function design(kind?: ArtboardDocument['kind']): ArtboardDocument {
  const doc = createDocument({ name: 'Poster', width: 1080, height: 1080 })
  if (kind) doc.kind = kind
  const title = createText({ text: 'Hello {{Name}}', width: 600, color: '#111111' })
  title.id = 'title'
  const box = createShape({ fill: '#ff0000' })
  box.id = 'box'
  doc.pages[0]!.elements = [box, title]
  return doc
}

function deck(): ArtboardDocument {
  const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  const layout = layoutsOf(doc).find((l) => l.id === 'title-slide')!
  doc.pages[0]!.elements = layoutElements(layout)
  doc.pages[0]!.layout = layout.id
  return doc
}

let session = 0
function open(doc: ArtboardDocument) {
  editor.loadDoc(doc)
  const sessionId = `artboard-${++session}`
  const agent: AgentSurface & { dispose(): void } = createArtboardAgentSurface({ sessionId })
  let n = 0,
    generation = 0
  const request = () => ({ requestId: `r${++n}`, sessionId })
  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  async function begin(runId: string) {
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
    let op = 0
    return {
      context,
      async call(name: string, input: Record<string, unknown>) {
        const reply = await agent.execute({
          ...request(),
          runId,
          operationId: `${runId}-${++op}`,
          expected,
          call: { id: `c${op}`, name, input },
        })
        if (reply.ok) expected = reply.value.current
        return reply
      },
      end: async () => value(await agent.endRun({ ...request(), runId, outcome: 'finished' })),
    }
  }
  async function undo(target: { runId: string } | { receiptId: string }) {
    const now = value(await agent.inspect(request())).stamp
    return value(await agent.undo({ ...request(), target, expected: now }))
  }
  return { agent, request, value, begin, undo }
}

const page = () => editor.doc.pages[editor.pageIndex]!
const byId = (id: string) => page().elements.find((el) => el.id === id)

describe('artboard agent surface', () => {
  beforeEach(() => editor.loadDoc(createDocument({ width: 100, height: 100 })))

  it('design surface applies catalog ops as one undo step and undoes the run', async () => {
    const { begin, undo } = open(design())
    const run = await begin('run-1')
    expect(run.context.manifest.domain).toBe('artboard')
    expect(run.context.manifest.tools.map((t) => t.tool.name)).toEqual([
      'design_read',
      'design_check',
      'design_apply',
      'write_design',
      'restyle_design',
    ])
    expect(run.context.document).toContain('Design "Poster" (design, 1080x1080 px, 1 pages)')
    const read = await run.call('design_read', {})
    expect(read.ok && JSON.parse(read.value.execution.output).fields).toEqual(['Name'])
    const historyBefore = editor.past.length
    const applied = await run.call('design_apply', {
      ops: [
        { op: 'setText', id: 'title', text: 'Spring sale' },
        { op: 'move', id: 'box', x: 40, y: 50 },
      ],
    })
    expect(applied.ok && applied.value.receipts).toHaveLength(1)
    expect(editor.past.length).toBe(historyBefore + 1)
    expect((byId('title') as TextElement).text).toBe('Spring sale')
    // an invalid batch changes nothing
    const bad = await run.call('design_apply', {
      ops: [
        { op: 'setText', id: 'title', text: 'Lost' },
        { op: 'removeElement', id: 'missing' },
      ],
    })
    expect(bad.ok && bad.value.execution.isError).toBe(true)
    expect(bad.ok && bad.value.receipts).toHaveLength(0)
    expect((byId('title') as TextElement).text).toBe('Spring sale')
    expect(editor.past.length).toBe(historyBefore + 1)
    await run.end()
    const undone = await undo({ runId: 'run-1' })
    expect(undone.status).toBe('undone')
    expect((byId('title') as TextElement).text).toBe('Hello {{Name}}')
    expect((byId('box') as ShapeElement).x).not.toBe(40)
  })

  it('AI design generation produces a schema-valid document', async () => {
    const { begin, undo } = open(design())
    const run = await begin('describe')
    const result = await run.call('write_design', {
      document: {
        name: 'Launch',
        pages: [
          {
            background: '#0b1f3a',
            elements: [
              { type: 'shape', x: 0, y: 0, width: 1080, height: 300, fill: '#1d4ed8' },
              {
                type: 'text',
                x: 80,
                y: 80,
                width: 900,
                height: 120,
                text: 'Launch day',
                fontSize: 72,
                color: '#ffffff',
              },
              { type: 'image', x: 80, y: 400, width: 400, height: 400, src: 'https://x/y.png' },
            ],
          },
          { elements: [{ type: 'text', text: 'Thank you', color: '#111111' }] },
        ],
      },
    })
    expect(result.ok && result.value.execution.isError).toBeFalsy()
    expect(result.ok && result.value.receipts).toHaveLength(1)
    expect(editor.doc.name).toBe('Launch')
    expect(editor.doc.pages).toHaveLength(2)
    expect(checkDesign(editor.doc).errors).toEqual([])
    // images stay placeholders: nothing is fetched
    const image = editor.doc.pages[0]!.elements.find((el) => el.type === 'image')
    expect(image && image.type === 'image' && image.src).toBe('')
    await run.end()
    expect((await undo({ runId: 'describe' })).status).toBe('undone')
    expect(editor.doc.pages).toHaveLength(1)
    expect(editor.doc.name).toBe('Poster')
  })

  it('generated design is schema-valid or rejected with a message', async () => {
    const { begin } = open(design())
    const run = await begin('bad')
    const before = editor.doc
    const result = await run.call('write_design', {
      document: {
        pages: [
          {
            elements: [
              { type: 'text', text: 'x', fontFamily: 'Comic Sans MS' },
              { type: 'shape', shapeId: 'no-such-shape' },
              { type: 'video' },
            ],
          },
        ],
      },
    })
    expect(result.ok && result.value.execution.isError).toBe(true)
    const output = result.ok ? JSON.parse(result.value.execution.output) : {}
    expect(output.errors.join('\n')).toContain('type must be text, shape, image or line')
    expect(editor.doc).toBe(before)
    const fonts = await run.call('write_design', {
      document: {
        pages: [{ elements: [{ type: 'text', text: 'x', fontFamily: 'Comic Sans MS' }] }],
      },
    })
    const fontErrors = fonts.ok ? JSON.parse(fonts.value.execution.output).errors : []
    expect(fontErrors.join('\n')).toContain('unknown font "Comic Sans MS"')
    expect(editor.doc).toBe(before)
  })

  it('design surface restyles and fills content', async () => {
    const { begin, undo } = open(design())
    const run = await begin('style')
    const restyled = await run.call('restyle_design', {
      palette: ['#14213d', '#fca311', '#e5e5e5'],
      mode: 'accents',
      font: 'Lora',
    })
    expect(restyled.ok && restyled.value.receipts).toHaveLength(1)
    expect((byId('box') as ShapeElement).fill).not.toBe('#ff0000')
    expect((byId('title') as TextElement).fontFamily).toBe('Lora')
    const unknownFont = await run.call('restyle_design', { font: 'Nope Sans' })
    expect(unknownFont.ok && unknownFont.value.execution.isError).toBe(true)
    const filled = await run.call('design_apply', {
      ops: [{ op: 'fillFields', values: { name: 'Ada' } }],
    })
    expect(filled.ok && filled.value.receipts).toHaveLength(1)
    expect((byId('title') as TextElement).text).toBe('Hello Ada')
    await run.end()
    // per-receipt undo is tail-only: the restyle is not the newest change
    const restyleReceipt = restyled.ok ? restyled.value.receipts[0]!.id : ''
    expect((await undo({ receiptId: restyleReceipt })).status).toBe('conflict')
    expect((await undo({ runId: 'style' })).status).toBe('undone')
    expect((byId('box') as ShapeElement).fill).toBe('#ff0000')
    expect((byId('title') as TextElement).fontFamily).toBe('Inter')
  })

  it('whole-run undo conflicts after a later manual edit', async () => {
    const { begin, undo } = open(design())
    const run = await begin('run')
    await run.call('design_apply', { ops: [{ op: 'setText', id: 'title', text: 'AI text' }] })
    await run.end()
    editor.updateElements(['box'], { x: 5 })
    expect((await undo({ runId: 'run' })).status).toBe('conflict')
    expect((byId('title') as TextElement).text).toBe('AI text')
  })

  it('slides surface adds a slide from a layout and writes notes', async () => {
    const { begin, undo } = open(deck())
    const run = await begin('slides')
    expect(run.context.manifest.tools.map((t) => t.tool.name)).toContain('add_slide')
    expect(run.context.manifest.systemPrompt).toContain('presentation')
    const read = await run.call('design_read', {})
    const summary = read.ok ? JSON.parse(read.value.execution.output) : {}
    expect(summary.slides[0].layout).toBe('title-slide')
    expect(summary.layouts.map((l: { id: string }) => l.id)).toContain('title-content')
    const added = await run.call('add_slide', { layout: 'Title and Content' })
    const output = added.ok ? JSON.parse(added.value.execution.output) : {}
    expect(output.page).toBe(1)
    expect(editor.doc.pages[1]!.layout).toBe('title-content')
    const title = output.placeholders[0]
    const text = await run.call('design_apply', {
      ops: [{ op: 'setText', id: title, text: 'Agenda' }],
    })
    expect(text.ok && text.value.receipts).toHaveLength(1)
    await run.call('set_slide_notes', { page: 1, text: 'Say hello' })
    expect(editor.doc.pages[1]!.notes).toBe('Say hello')
    expect(
      editor.doc.pages[1]!.elements.find((el) => el.id === title)?.type === 'text' &&
        (editor.doc.pages[1]!.elements.find((el) => el.id === title) as TextElement).text,
    ).toBe('Agenda')
    await run.end()
    expect((await undo({ runId: 'slides' })).status).toBe('undone')
    expect(editor.doc.pages).toHaveLength(1)
  })

  it('design surface refuses edits in Slide Master view and stale stamps', async () => {
    const { begin, agent, request, value } = open(deck())
    const run = await begin('master')
    const stale = run.context.stamp
    editor.updateElements([editor.doc.pages[0]!.elements[0]!.id], { x: 1 })
    const late = await agent.execute({
      ...request(),
      runId: 'master',
      operationId: 'late',
      expected: stale,
      call: { id: 'x', name: 'set_slide_notes', input: { page: 0, text: 'x' } },
    })
    expect(late).toMatchObject({ ok: false, code: 'stale' })
    await run.end()
    editor.enterMasterView()
    const context = value(await agent.inspect(request()))
    expect(context.manifest.tools.every((t) => t.effect === 'read')).toBe(true)
    expect(context.document).toContain('Slide Master view is open')
    editor.closeMasterView()
  })

  it('agent surfaces keep sessions apart and reject stale generations', async () => {
    const a = open(design())
    const run = await a.begin('one')
    // a newer provider generation cancels the run; its late calls are refused
    a.value(await a.agent.setAccess({ generation: 99, available: true }))
    const late = await run.call('design_apply', {
      ops: [{ op: 'setText', id: 'title', text: 'late' }],
    })
    expect(late).toMatchObject({ ok: false, code: 'aborted' })
    expect(await a.agent.inspect({ requestId: 'x', sessionId: 'other' })).toMatchObject({
      ok: false,
      code: 'invalid',
    })
    a.agent.dispose()
    expect(await a.agent.inspect(a.request())).toMatchObject({ ok: false, code: 'disposed' })
  })
})
