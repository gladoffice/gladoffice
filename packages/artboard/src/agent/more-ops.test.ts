// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Comments, generated pictures, paragraphs and table sizes (docs/spec/agent-editors.md,
// Comments, generated pictures, paragraphs and table sizes).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Reply } from '@gladoffice/platform'
import { registerArtboardCapabilities } from '../host/capabilities'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, ImageElement, TableElement, TextElement } from '../types'
import { createDocument, createImage, createText } from '../utils/factory'
import { qrSrc } from '../utils/generated'
import { designScaleOf } from '../utils/pages'
import { createTable } from '../utils/table'
import { applyDesignOps, describeDesign } from './design-ops'
import { createArtboardAgentSurface } from './surface'

const drawn = vi.hoisted(() => ({ calls: [] as string[] }))
vi.mock('../components/dialogs/equation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../components/dialogs/equation')>()),
  // jsdom draws nothing: the formula's picture is a stand-in of the dialog's size
  drawEquation: async (latex: string) => {
    drawn.calls.push(latex)
    return { src: 'data:image/png;base64,RVE=', width: 200, height: 80 }
  },
}))

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function design(): ArtboardDocument {
  const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages[0]!.elements = [
    Object.assign(createText({ text: 'One\nTwo\nThree', x: 100, y: 100, width: 800 }), {
      id: 'body',
    }),
    Object.assign(createImage({ src: PNG, x: 1500, y: 100, width: 200, height: 200 }), {
      id: 'img',
    }),
    Object.assign(createTable({ rows: 2, cols: 3, x: 100, y: 600, width: 600, height: 120 }), {
      id: 'tbl',
    }),
  ]
  doc.pages[0]!.comments = [
    { id: 'c1', author: 'Ada', text: 'Tighten this', at: '2026-11-30T10:00:00Z', x: 900, y: 100 },
  ]
  return doc
}

function ok(result: ReturnType<typeof applyDesignOps>) {
  if ('failure' in result) throw new Error(`${result.failure.op}: ${result.failure.error}`)
  return result
}

const failure = (result: ReturnType<typeof applyDesignOps>) =>
  'failure' in result ? result.failure.error : 'applied'

const find = <T>(doc: ArtboardDocument, id: string) =>
  doc.pages.flatMap((p) => p.elements).find((el) => el.id === id) as T

/** one design_apply through the in-app surface, its output, and undo run */
async function run(ops: unknown[], doc = design()) {
  editor.loadDoc(doc)
  const agent = createArtboardAgentSurface()
  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  const runId = `r${Math.random()}`
  await agent.inspect({})
  value(await agent.beginRun({ runId, attachmentIds: [] }))
  const result = value(
    await agent.execute({ runId, call: { id: 'c1', name: 'design_apply', input: { ops } } }),
  )
  value(await agent.endRun({ runId }))
  return {
    output: JSON.parse(result.output) as Record<string, unknown>,
    undo: async () => value(await agent.undoRun({ runId })),
  }
}

beforeEach(() => {
  drawn.calls = []
})

describe('comment ops', () => {
  it('the comment ops add, reply, resolve and delete comments, and undo run restores them', async () => {
    const { output, undo } = await run([
      { op: 'addComment', page: 0, text: 'Check the date', id: 'body' },
      { op: 'replyComment', comment: 'c1', text: 'Done, shorter now' },
      { op: 'resolveComment', comment: 'c1' },
    ])
    expect(output.applied).toBe(true)
    const records = output.records as { created?: string }[]
    const comments = editor.documentNow.pages[0]!.comments!
    expect(comments).toHaveLength(3)
    const added = comments.find((c) => c.id === records[0]!.created)!
    // next to the element's top-right corner, by the AI
    expect(added).toMatchObject({ author: 'AI', text: 'Check the date', x: 900, y: 100 })
    const reply = comments.find((c) => c.id === records[1]!.created)!
    expect(reply).toMatchObject({ parent: 'c1', text: 'Done, shorter now', x: 900, y: 100 })
    expect(comments.find((c) => c.id === 'c1')!.resolved).toBe(true)
    await undo()
    expect(editor.documentNow.pages[0]!.comments).toEqual(design().pages[0]!.comments)

    // a reply to a reply joins the thread; deleting the thread takes its replies
    const doc = design()
    doc.pages[0]!.comments!.push({ ...doc.pages[0]!.comments![0]!, id: 'r1', parent: 'c1' })
    const nested = ok(
      applyDesignOps(doc, [
        { op: 'replyComment', comment: 'r1', text: 'Agreed', author: 'Grace' },
        { op: 'resolveComment', comment: 'r1' },
        { op: 'resolveComment', comment: 'c1', resolved: false },
      ]),
    )
    const thread = nested.doc.pages[0]!.comments!
    expect(thread.at(-1)).toMatchObject({ parent: 'c1', author: 'Grace' })
    expect(thread[0]!.resolved).toBeUndefined()
    const gone = ok(applyDesignOps(nested.doc, [{ op: 'deleteComment', comment: 'c1' }]))
    expect(gone.doc.pages[0]!.comments).toBeUndefined()
    expect(failure(applyDesignOps(doc, [{ op: 'deleteComment', comment: 'nope' }]))).toMatch(
      /no comment "nope"/,
    )
  })

  it('design read lists comments with their threads', () => {
    const doc = design()
    doc.pages[0]!.comments!.push({
      id: 'r1',
      author: 'Bo',
      text: 'Yes',
      at: '2026-11-30T11:00:00Z',
      x: 900,
      y: 100,
      parent: 'c1',
    })
    doc.pages[0]!.comments![0]!.resolved = true
    expect(describeDesign(doc).pages[0]!.comments).toEqual([
      { id: 'c1', author: 'Ada', text: 'Tighten this', at: '2026-11-30T10:00:00Z', resolved: true },
      { id: 'r1', author: 'Bo', text: 'Yes', at: '2026-11-30T11:00:00Z', parent: 'c1' },
    ])
  })
})

describe('picture ops', () => {
  it('addQrCode adds a re-encodable QR picture and setQrCode encodes it again', () => {
    const added = ok(
      applyDesignOps(design(), [
        { op: 'addQrCode', page: 0, text: 'https://example.com', id: 'qr', x: 10, y: 20 },
      ]),
    )
    const qr = find<ImageElement>(added.doc, 'qr')
    // Insert › QR code's size and colours
    const size = Math.round(240 * designScaleOf(added.doc))
    expect(qr).toMatchObject({ x: 10, y: 20, width: size, height: size })
    expect(qr.generated).toEqual({
      kind: 'qr',
      text: 'https://example.com',
      color: '#1f232d',
      background: '#ffffff',
    })
    const changed = ok(
      applyDesignOps(added.doc, [{ op: 'setQrCode', id: 'qr', text: 'hello', color: '#123456' }]),
    )
    const after = find<ImageElement>(changed.doc, 'qr')
    expect(after.generated).toMatchObject({ text: 'hello', color: '#123456' })
    expect(after.src).toBe(qrSrc(after.generated as never))
    expect(failure(applyDesignOps(design(), [{ op: 'setQrCode', id: 'img', text: 'x' }]))).toMatch(
      /not a QR code/,
    )
  })

  it('an equation whose LaTeX does not parse is refused', () => {
    const doc = design()
    expect(
      failure(applyDesignOps(doc, [{ op: 'addEquation', page: 0, latex: '\\frac{1}' }])),
    ).toMatch(/latex/)
  })

  it('equations and the cut-out are refused where nothing prepared them', () => {
    expect(
      failure(applyDesignOps(design(), [{ op: 'addEquation', page: 0, latex: 'a^2' }])),
    ).toMatch(/needs the app/)
    expect(failure(applyDesignOps(design(), [{ op: 'removeBackground', id: 'img' }]))).toMatch(
      /needs the app/,
    )
  })

  it('the app draws an equation before the batch, one undo step', async () => {
    const doc = design()
    doc.pages[0]!.elements.push(
      Object.assign(createImage({ src: PNG, x: 400, y: 400, width: 100, height: 40 }), {
        id: 'eq',
        equation: 'x',
      }),
    )
    const { output, undo } = await run(
      [
        { op: 'addEquation', page: 0, latex: 'a^2 + b^2 = c^2', id: 'pyth', x: 10, y: 10 },
        { op: 'setEquation', id: 'eq', latex: 'E = mc^2' },
      ],
      doc,
    )
    expect(output.applied).toBe(true)
    expect(drawn.calls).toEqual(['a^2 + b^2 = c^2', 'E = mc^2'])
    const added = find<ImageElement>(editor.documentNow, 'pyth')
    expect(added).toMatchObject({
      equation: 'a^2 + b^2 = c^2',
      x: 10,
      y: 10,
      width: 200,
      height: 80,
    })
    // redrawn as tall as it was, centred where it was
    const edited = find<ImageElement>(editor.documentNow, 'eq')
    expect(edited).toMatchObject({ equation: 'E = mc^2', height: 40, width: 100, x: 400 })
    await undo()
    expect(find<ImageElement>(editor.documentNow, 'pyth')).toBeUndefined()
    expect(find<ImageElement>(editor.documentNow, 'eq').equation).toBe('x')
  })

  it("removeBackground puts the image editor's cut-out into the picture, one undo step", async () => {
    const cut = vi.fn(async () => ({
      blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
      transparent: 0.4,
    }))
    registerArtboardCapabilities({
      imageEditor: async () => ({
        openImageEditor: async () => null,
        removePictureBackground: cut,
        upscalePicture: async () => null,
        pictureFrames: async () => null,
      }),
    })
    const { output, undo } = await run([{ op: 'removeBackground', id: 'img' }])
    expect(output.applied).toBe(true)
    expect(cut).toHaveBeenCalledWith(PNG)
    expect(find<ImageElement>(editor.documentNow, 'img').src).toBe('data:image/png;base64,AQID')
    expect((output.records as { transparent?: number }[])[0]!.transparent).toBe(0.4)
    await undo()
    expect(find<ImageElement>(editor.documentNow, 'img').src).toBe(PNG)

    // nothing to remove: refused, nothing changed
    cut.mockResolvedValueOnce(null as never)
    const none = await run([{ op: 'removeBackground', id: 'img' }])
    expect(none.output.applied).toBe(false)
    expect(JSON.stringify(none.output)).toMatch(/no background/)

    // the cut-out is made before the batch: a picture an earlier op replaced is refused
    const swapped = await run([
      { op: 'updateElement', id: 'img', set: { src: 'data:image/png;base64,AAAA' } },
      { op: 'removeBackground', id: 'img' },
    ])
    expect(swapped.output.applied).toBe(false)
    expect(JSON.stringify(swapped.output)).toMatch(/changed earlier in this batch/)
  })

  it('upscalePicture puts the upscaled picture into the same box, one undo step', async () => {
    const upscaled = vi.fn(
      async (_options: { scale?: number }): Promise<{ blob: Blob } | { failed: string }> => ({
        blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
      }),
    )
    registerArtboardCapabilities({
      imageEditor: async () => ({
        openImageEditor: async () => null,
        removePictureBackground: async () => null,
        upscalePicture: upscaled,
        pictureFrames: async () => null,
      }),
    })
    expect(
      failure(applyDesignOps(design(), [{ op: 'upscalePicture', id: 'img', scale: 2 }])),
    ).toMatch(/needs the app/)
    const { output, undo } = await run([{ op: 'upscalePicture', id: 'img', scale: 2 }])
    expect(output.applied).toBe(true)
    expect(upscaled.mock.lastCall![0]).toMatchObject({ src: PNG, scale: 2 })
    const after = find<ImageElement>(editor.documentNow, 'img')
    expect(after.src).toBe('data:image/png;base64,AQID')
    await undo()
    expect(find<ImageElement>(editor.documentNow, 'img')).toEqual({ ...after, src: PNG })

    upscaled.mockResolvedValueOnce({ failed: 'too large' })
    const refused = await run([{ op: 'upscalePicture', id: 'img', scale: 4 }])
    expect(refused.output.applied).toBe(false)
    expect(JSON.stringify(refused.output)).toMatch(/too large/)
  })
})

describe('paragraph ops', () => {
  it('setRichText writes paragraph spacing, level and superscript runs', () => {
    const result = ok(
      applyDesignOps(design(), [
        {
          op: 'setRichText',
          id: 'body',
          paragraphs: [
            { runs: [{ text: 'E = mc' }, { text: '2', baseline: 'super' }], spaceAfter: 12 },
            { runs: [{ text: 'H' }, { text: '2', baseline: 'sub' }, { text: 'O' }], level: 1 },
            { runs: [{ text: 'End' }], align: 'right', spaceBefore: 6 },
          ],
        },
      ]),
    )
    const body = find<TextElement>(result.doc, 'body')
    expect(body.text).toBe('E = mc2\nH2O\nEnd')
    expect(body.paragraphs![0]).toMatchObject({ spaceAfter: 12 })
    expect(body.paragraphs![0]!.runs[1]).toMatchObject({ text: '2', baseline: 'super' })
    expect(body.paragraphs![1]).toMatchObject({ level: 1 })
    expect(body.paragraphs![1]!.runs[1]).toMatchObject({ text: '2', baseline: 'sub' })
    expect(body.paragraphs![2]).toMatchObject({ align: 'right', spaceBefore: 6 })
  })

  it('formatParagraphs changes the paragraphs given and keeps the text', () => {
    const result = ok(
      applyDesignOps(design(), [
        { op: 'formatParagraphs', id: 'body', paragraphs: [1, 2], level: 2, spaceBefore: 8 },
        { op: 'formatParagraphs', id: 'body', align: 'center' },
        { op: 'formatParagraphs', id: 'body', paragraphs: [2], level: null },
      ]),
    )
    const body = find<TextElement>(result.doc, 'body')
    expect(body.text).toBe('One\nTwo\nThree')
    expect(body.paragraphs!.map((p) => [p.level, p.spaceBefore, p.align])).toEqual([
      [undefined, undefined, 'center'],
      [2, 8, 'center'],
      [undefined, 8, 'center'],
    ])
    expect(
      failure(
        applyDesignOps(design(), [
          { op: 'formatParagraphs', id: 'body', paragraphs: [3], level: 1 },
        ]),
      ),
    ).toMatch(/paragraph 3/)
    expect(failure(applyDesignOps(design(), [{ op: 'formatParagraphs', id: 'body' }]))).toMatch(
      /give/,
    )
  })
})

describe('table size ops', () => {
  it('setTableLayout sets column widths and row heights and the box follows', () => {
    const result = ok(
      applyDesignOps(design(), [
        { op: 'setTableLayout', id: 'tbl', columnWidths: [300, null, 100], rowHeights: [40, 90] },
      ]),
    )
    const t = find<TableElement>(result.doc, 'tbl')
    expect(t.columns).toEqual([300, 200, 100])
    expect(t.rows.map((r) => r.height)).toEqual([40, 90])
    expect([t.width, t.height]).toEqual([600, 130])
    expect(
      failure(
        applyDesignOps(design(), [{ op: 'setTableLayout', id: 'tbl', columnWidths: [100, 200] }]),
      ),
    ).toMatch(/3 columns/)
    expect(describeDesign(result.doc).pages[0]!.elements[2]!.table).toMatchObject({
      columnWidths: [300, 200, 100],
      rowHeights: [40, 90],
    })
  })

  it('setTableBorders sets the outer and inner borders of a range', () => {
    const red = { color: '#ff0000', width: 3 }
    const result = ok(
      applyDesignOps(design(), [
        { op: 'setTableBorders', id: 'tbl', edges: 'outer', ...red, cols: [0, 1] },
        {
          op: 'setTableBorders',
          id: 'tbl',
          edges: 'inner',
          color: '#00ff00',
          width: 1,
          cols: [0, 1],
        },
      ]),
    )
    const t = find<TableElement>(result.doc, 'tbl')
    const b = (r: number, c: number) => t.rows[r]!.cells[c]!.borders ?? {}
    expect(b(0, 0)).toMatchObject({
      top: red,
      left: red,
      right: { width: 1 },
      bottom: { width: 1 },
    })
    expect(b(1, 1)).toMatchObject({
      bottom: red,
      right: red,
      left: { width: 1 },
      top: { width: 1 },
    })
    // the shared edge is written on the cell outside the range too
    expect(b(0, 2).left).toEqual(red)
    expect(b(0, 2).right).toBeUndefined()
    const reset = ok(
      applyDesignOps(result.doc, [{ op: 'setTableBorders', id: 'tbl', edges: 'all', reset: true }]),
    )
    expect(
      find<TableElement>(reset.doc, 'tbl').rows.every((r) => r.cells.every((c) => !c.borders)),
    ).toBe(true)
  })
})
