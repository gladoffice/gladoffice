// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createDocsAgentSurface, type DocsAgentOptions } from '../src/renderer/ai/agent-surface'

/**
 * The 2026-10-17 Docs agent additions, each through the shared surface: the call
 * changes the document (or only reads it) and Undo run restores it.
 */
const disposers: Array<() => void> = []
afterEach(() =>
  disposers
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose()),
)
const value = <T>(reply: Reply<T>): T => {
  expect(reply.ok, reply.ok ? '' : reply.message).toBe(true)
  if (!reply.ok) throw new Error(reply.message)
  return reply.value
}
export const paragraph = (text: string, attrs: Record<string, unknown> = {}): JSONContent => ({
  type: 'docParagraph',
  attrs,
  content: text ? [{ type: 'text', text }] : [],
})
const cell = (text: string): JSONContent => ({
  type: 'docTableCell',
  content: [paragraph(text)],
})
export const table = (rows: string[][]): JSONContent => ({
  type: 'docTable',
  content: rows.map((row) => ({ type: 'docTableRow', content: row.map(cell) })),
})

export function fixture(
  content: JSONContent[],
  overrides: Partial<DocsAgentOptions> = {},
  attachmentIds: string[] = [],
) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: { type: 'doc', content },
  })
  const state = { editable: true }
  const adapter = createDocsAgentSurface({
    getEditor: () => editor,
    getSourceGeneration: () => 1,
    editable: () => state.editable,
    getNumIds: () => ({ bullet: null, ordered: null }),
    ...overrides,
  })
  disposers.push(
    () => editor.destroy(),
    () => adapter.dispose(),
  )
  let counter = 0
  let begun = false
  const call = async (name: string, input: Record<string, unknown>): Promise<ToolExecution> => {
    if (!begun) {
      value(await adapter.surface.beginRun({ runId: 'run', attachmentIds }))
      begun = true
    }
    return value(
      await adapter.surface.execute({
        runId: 'run',
        call: { id: `tool-${++counter}`, name, input },
      }),
    )
  }
  const ops = (list: Array<Record<string, unknown>>) => call('apply_ops', { ops: list })
  const undo = async () => {
    value(await adapter.surface.endRun({ runId: 'run' }))
    return value(await adapter.surface.undoRun({ runId: 'run' }))
  }
  const tools = async () =>
    value(await adapter.surface.inspect({})).manifest.tools.map((tool) => tool.name)
  return { editor, state, adapter, call, ops, undo, tools }
}

describe('find_text', () => {
  it('lists matches with block indexes, table cells and occurrences without editing', async () => {
    const f = fixture([
      paragraph('Alpha beta alpha.'),
      table([
        ['x', 'y'],
        ['z', 'ALPHA cell'],
      ]),
      paragraph('No hit here.'),
    ])
    f.state.editable = false
    expect(await f.tools()).toContain('find_text')
    const before = f.editor.getJSON()
    const found = await f.call('find_text', { query: 'alpha' })
    expect(found.isError).toBeUndefined()
    expect(found.mutated).toBe(false)
    expect(found.output).toContain('3 matches')
    expect(found.output).toContain('- block 0, offset 0, occurrence 1: "Alpha"')
    expect(found.output).toContain('- block 0, offset 11, occurrence 1: "alpha"')
    expect(found.output).toContain('- block 1, table cell row 1 col 1, offset 0, occurrence 1')
    const exact = await f.call('find_text', { query: 'alpha', matchCase: true })
    expect(exact.output).toContain('1 match:')
    const regex = await f.call('find_text', { query: 'b\\w+a', mode: 'regex' })
    expect(regex.output).toContain('"beta"')
    const capped = await f.call('find_text', { query: 'a', maxResults: 1 })
    expect(capped.output).toMatch(/matches; the first 1 are listed/)
    expect((await f.call('find_text', { query: 'zzz' })).output).toBe('No match for "zzz".')
    const bad = await f.call('find_text', { query: '(', mode: 'regex' })
    expect(bad).toMatchObject({ isError: true, output: 'the pattern is not valid' })
    expect(f.editor.getJSON()).toEqual(before)
  })
})

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
/** jsdom decodes no images: every image reads as `size` */
function decodeImagesAs(size: { width: number; height: number }) {
  const original = globalThis.Image
  class DecodedImage {
    naturalWidth = size.width
    naturalHeight = size.height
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
}
const picture = (attrs: Record<string, unknown> = {}): JSONContent => ({
  type: 'docProtected',
  attrs: {
    docxIndex: 1,
    blockType: 'image',
    label: 'Picture',
    imageDataUrl: PNG,
    imageWidthPx: 200,
    imageHeightPx: 100,
    ...attrs,
  },
})

describe('pictures', () => {
  it('setImageProperties rotates, flips and wraps like the Picture tab, and Undo run restores', async () => {
    const f = fixture([paragraph('Intro'), picture()])
    const before = f.editor.getJSON()
    const result = await f.ops([
      {
        op: 'setImageProperties',
        target: { nodeType: 'image' },
        rotation: 90,
        flipH: true,
        wrap: 'square',
      },
    ])
    expect(result.isError).toBeUndefined()
    expect(f.editor.state.doc.child(1).attrs).toMatchObject({
      imageRotDeg: 90,
      imageFlipH: true,
      imageFlipV: false,
      imageWrap: 'square-left',
    })
    await f.ops([
      { op: 'setImageProperties', target: { blockIndexes: [1] }, rotation: 0, wrap: 'inline' },
    ])
    expect(f.editor.state.doc.child(1).attrs).toMatchObject({ imageRotDeg: null, imageWrap: null })
    for (const bad of [{ rotation: 360 }, { wrap: 'toString' }, { flipV: 'yes' }]) {
      const refused = await f.ops([
        { op: 'setImageProperties', target: { nodeType: 'image' }, ...bad },
      ])
      expect(refused.isError).toBe(true)
    }
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
  })

  it('replace_picture swaps the bytes of an opened picture from a run attachment', async () => {
    decodeImagesAs({ width: 40, height: 10 })
    const resolveAttachment = vi.fn(async () => ({ dataUrl: PNG }))
    const f = fixture(
      [paragraph('Intro'), picture({ imageWrap: 'behind' })],
      { resolveAttachment },
      ['new'],
    )
    expect(await f.tools()).toEqual(expect.arrayContaining(['replace_picture', 'crop_picture']))
    const before = f.editor.getJSON()
    const notPicture = await f.call('replace_picture', { blockIndex: 0, url: 'attachment:new' })
    expect(notPicture).toMatchObject({ isError: true, output: 'block 0 is not a picture' })
    const outside = await f.adapter.surface.execute({
      runId: 'run',
      call: {
        id: 'x',
        name: 'replace_picture',
        input: { blockIndex: 1, url: 'https://a.invalid/p.png' },
      },
    })
    expect(outside).toMatchObject({ ok: false, code: 'forbidden' })
    const done = await f.call('replace_picture', { blockIndex: 1, url: 'attachment:new' })
    expect(done.mutated).toBe(true)
    const attrs = f.editor.state.doc.child(1).attrs
    expect(attrs).toMatchObject({
      docxIndex: 1,
      imageWrap: 'behind',
      imageWidthPx: 200,
      imageHeightPx: 50,
      imageReplace: { mime: 'image/png' },
    })
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
  })

  it('crop_picture cuts the picture like the Crop dialog and Undo run restores it', async () => {
    decodeImagesAs({ width: 40, height: 20 })
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(PNG)
    disposers.push(() => vi.restoreAllMocks())
    const f = fixture([picture({ docxIndex: null, genImage: { base64: 'x', mime: 'image/png' } })])
    const before = f.editor.getJSON()
    expect((await f.call('crop_picture', { blockIndex: 0, left: 1 })).isError).toBe(true)
    expect((await f.call('crop_picture', { blockIndex: 0 })).output).toBe(
      'give at least one side to cut',
    )
    const done = await f.call('crop_picture', { blockIndex: 0, left: 0.25, bottom: 0.5 })
    expect(done.mutated).toBe(true)
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 10, 0, 30, 10, 0, 0, 30, 10)
    expect(f.editor.state.doc.child(0).attrs.genImage).toMatchObject({ mime: 'image/png' })
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
  })
})

describe('links', () => {
  const links = (editor: Editor) => {
    const out: Array<{ text: string; href: string; tooltip: string | null }> = []
    editor.state.doc.descendants((node) => {
      const mark = node.isText ? node.marks.find((m) => m.type.name === 'link') : undefined
      if (mark) out.push({ text: node.text!, href: mark.attrs.href, tooltip: mark.attrs.tooltip })
    })
    return out
  }

  it('setLink adds, retargets and removes links like the link dialog, and Undo run restores', async () => {
    const f = fixture([
      paragraph('Visit GladOffice today.'),
      paragraph('Mail us or visit GladOffice.'),
    ])
    const before = f.editor.getJSON()
    const added = await f.ops([
      {
        op: 'setLink',
        text: 'GladOffice',
        occurrence: 1,
        url: 'https://gladoffice.com',
        tooltip: 'Home',
      },
    ])
    expect(added.isError).toBeUndefined()
    expect(links(f.editor)).toEqual([
      { text: 'GladOffice', href: 'https://gladoffice.com', tooltip: 'Home' },
      { text: 'GladOffice', href: 'https://gladoffice.com', tooltip: 'Home' },
    ])
    await f.ops([{ op: 'setLink', text: 'Mail us', url: 'mailto:hi@gladoffice.com' }])
    await f.ops([
      {
        op: 'setLink',
        linkedTo: 'https://gladoffice.com',
        url: '#Top',
        target: { blockIndexes: [1] },
      },
    ])
    expect(links(f.editor)).toEqual([
      { text: 'GladOffice', href: 'https://gladoffice.com', tooltip: 'Home' },
      { text: 'Mail us', href: 'mailto:hi@gladoffice.com', tooltip: null },
      { text: 'GladOffice', href: '#Top', tooltip: 'Home' },
    ])
    // removing part of a link removes the whole link run
    await f.ops([{ op: 'setLink', text: 'Office', url: null, target: { blockIndexes: [0] } }])
    expect(links(f.editor).map((link) => link.href)).toEqual(['mailto:hi@gladoffice.com', '#Top'])
    for (const bad of [
      { op: 'setLink', text: 'Visit', url: 'javascript:alert(1)' },
      { op: 'setLink', url: 'https://a.example' },
      { op: 'setLink', text: 'Visit', linkedTo: 'x', url: null },
    ])
      expect((await f.ops([bad])).isError).toBe(true)
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
  })
})

describe('table layout', () => {
  const grid = () =>
    table([
      ['Name', 'Qty', 'Price'],
      ['Apple', '1', '2'],
      ['Pear', '3', '4'],
      ['Plum', '5', '6'],
    ])
  const rowAttrs = (editor: Editor, key: string) => {
    const out: unknown[] = []
    editor.state.doc.child(0).forEach((row) => out.push(row.attrs[key]))
    return out
  }

  it('setTableLayout runs AutoFit, Distribute Columns and Repeat Header Rows, and Undo run restores', async () => {
    const f = fixture([grid(), paragraph('After')])
    const before = f.editor.getJSON()
    const target = { nodeType: 'table' }
    expect(
      (await f.ops([{ op: 'setTableLayout', target, autoFit: 'window' }])).isError,
    ).toBeUndefined()
    expect(f.editor.state.doc.child(0).attrs).toMatchObject({ tblAutoFit: 'window', widthPct: 100 })
    await f.ops([{ op: 'setTableLayout', target, autoFit: 'fixed', distributeColumns: true }])
    const widths: number[] = []
    f.editor.state.doc.child(0).firstChild!.forEach((cell) => widths.push(...cell.attrs.colwidth))
    expect(widths).toHaveLength(3)
    expect(new Set(widths.map((w) => Math.round(w))).size).toBe(1)
    await f.ops([{ op: 'setTableLayout', target, repeatHeaderRows: 2 }])
    expect(rowAttrs(f.editor, 'repeatHeader')).toEqual([true, true, false, false])
    await f.ops([{ op: 'setTableLayout', target, repeatHeaderRows: 1 }])
    expect(rowAttrs(f.editor, 'repeatHeader')).toEqual([true, false, false, false])
    for (const bad of [
      { autoFit: 'wide' },
      { columns: { from: 0, to: 1 } },
      { repeatHeaderRows: 9 },
    ])
      expect((await f.ops([{ op: 'setTableLayout', target, ...bad }])).isError).toBe(true)
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
  })

  it('setTableCellFormat sets text direction and cell margins with the Layout tab commands', async () => {
    const f = fixture([grid()])
    const before = f.editor.getJSON()
    const result = await f.ops([
      {
        op: 'setTableCellFormat',
        target: { nodeType: 'table' },
        range: { row: 0, col: 0, colEnd: 2 },
        textDirection: 'btLr',
        margins: { top: 0, right: '0.2cm', bottom: 0, left: 113 },
      },
    ])
    expect(result.isError).toBeUndefined()
    const header = f.editor.state.doc.child(0).firstChild!
    header.forEach((cell) =>
      expect(cell.attrs).toMatchObject({
        textDirection: 'btLr',
        cellMar: { top: 0, right: 113, bottom: 0, left: 113 },
        tcPrEdited: true,
      }),
    )
    expect(f.editor.state.doc.child(0).child(1).firstChild!.attrs.textDirection).toBeNull()
    const bad = await f.ops([
      { op: 'setTableCellFormat', target: { nodeType: 'table' }, margins: { top: 1 } },
    ])
    expect(bad.isError).toBe(true)
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
  })

  it('splitTable splits like Layout › Split Table', async () => {
    const f = fixture([grid()])
    const before = f.editor.getJSON()
    await f.ops([{ op: 'splitTable', target: { nodeType: 'table' }, row: 2 }])
    const types: string[] = []
    f.editor.state.doc.forEach((node) => types.push(node.type.name))
    expect(types.slice(0, 3)).toEqual(['docTable', 'docParagraph', 'docTable'])
    expect(f.editor.state.doc.child(0).childCount).toBe(2)
    expect(f.editor.state.doc.child(2).firstChild!.textContent).toBe('Pear34')
    expect(
      (await f.ops([{ op: 'splitTable', target: { blockIndexes: [0] }, row: 0 }])).isError,
    ).toBe(true)
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
  })
})

describe('changeCase', () => {
  it('rewrites case like Home › Change Case, keeping formatting, and Undo run restores', async () => {
    const f = fixture([
      {
        type: 'docParagraph',
        content: [
          { type: 'text', text: 'straße ', marks: [{ type: 'bold' }] },
          { type: 'text', text: 'is long' },
        ],
      },
      paragraph('second line here'),
      table([['cell text']]),
    ])
    const before = f.editor.getJSON()
    await f.ops([{ op: 'changeCase', target: { blockIndexes: [0, 1, 2] }, mode: 'upper' }])
    expect(f.editor.state.doc.child(0).textContent).toBe('STRASSE IS LONG')
    expect(f.editor.state.doc.child(0).firstChild!.marks.map((m) => m.type.name)).toEqual(['bold'])
    expect(f.editor.state.doc.child(1).textContent).toBe('SECOND LINE HERE')
    expect(f.editor.state.doc.child(2).textContent).toBe('CELL TEXT')
    await f.ops([{ op: 'changeCase', target: { blockIndexes: [1] }, mode: 'title' }])
    expect(f.editor.state.doc.child(1).textContent).toBe('Second Line Here')
    expect(
      (await f.ops([{ op: 'changeCase', target: { blockIndexes: [1] }, mode: 'shout' }])).isError,
    ).toBe(true)
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
  })

  it('a partial selection changes only the selected characters', async () => {
    const f = fixture([paragraph('keep this lower')])
    f.editor.commands.setTextSelection({ from: 6, to: 10 })
    value(
      await f.adapter.surface.beginRun({
        runId: 'sel',
        attachmentIds: [],
        selectionId: value(f.adapter.captureSelection()).id,
      }),
    )
    const result = value(
      await f.adapter.surface.execute({
        runId: 'sel',
        call: {
          id: 'c',
          name: 'apply_ops',
          input: { ops: [{ op: 'changeCase', target: { scope: 'selection' }, mode: 'upper' }] },
        },
      }),
    )
    expect(result.isError).toBeUndefined()
    expect(f.editor.state.doc.child(0).textContent).toBe('keep THIS lower')
  })
})

describe('insert_break', () => {
  it('runs the Breaks commands at a spot in a paragraph, and Undo run restores', async () => {
    const f = fixture([paragraph('First part. Second part.'), paragraph('Column one. Column two.')])
    const before = f.editor.getJSON()
    const page = await f.call('insert_break', {
      blockIndex: 0,
      kind: 'page',
      afterText: 'First part.',
    })
    expect(page.isError).toBeUndefined()
    expect(f.editor.state.doc.child(0).textContent).toBe('First part.')
    expect(f.editor.state.doc.child(1).textContent).toBe(' Second part.')
    expect(f.editor.state.doc.child(1).attrs.pageBreakBefore).toBe(true)
    await f.call('get_document_context', {})
    await f.call('insert_break', { blockIndex: 2, kind: 'column', afterText: 'Column one.' })
    await f.call('insert_break', { blockIndex: 2, kind: 'line' })
    const breaks: Array<Record<string, unknown>> = []
    f.editor.state.doc.child(2).forEach((node) => {
      if (node.type.name === 'hardBreak') breaks.push(node.attrs)
    })
    expect(breaks).toHaveLength(2)
    expect(breaks[0]).toMatchObject({ colBreak: true })
    expect(breaks[1]).toMatchObject({ colBreak: false, pageBreak: false })
    const bad = await f.call('insert_break', { blockIndex: 2, kind: 'section' })
    expect(bad.isError).toBe(true)
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
  })
})

describe('drop cap', () => {
  it('setParagraphFormat dropCap stores what Insert › Drop Cap stores', async () => {
    const f = fixture([paragraph('Once upon a time.')])
    const before = f.editor.getJSON()
    await f.ops([
      { op: 'setParagraphFormat', target: { blockIndexes: [0] }, dropCap: { type: 'drop' } },
    ])
    expect(JSON.parse(f.editor.state.doc.child(0).attrs.dropCap)).toEqual({
      type: 'drop',
      lines: 3,
    })
    await f.ops([{ op: 'setParagraphFormat', target: { blockIndexes: [0] }, dropCap: null }])
    expect(f.editor.state.doc.child(0).attrs.dropCap).toBeNull()
    const bad = await f.ops([
      { op: 'setParagraphFormat', target: { blockIndexes: [0] }, dropCap: { type: 'big' } },
    ])
    expect(bad.isError).toBe(true)
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
  })
})
