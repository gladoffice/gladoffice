// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import type { AgentContext, Reply, ToolExecution } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { AGENT_TOOLS } from '@gladoffice/docs-core/ai/tools'
import { createDocsAgentSurface, type DocsAgentOptions } from '../src/renderer/ai/agent-surface'
import { withLibrarySources } from '../src/renderer/ai/library-tools'
import { createDocsAgentQueue } from '../src/renderer/ai/agent-queue'
import { addQueueAnchor, queueAnchorRange } from '@gladoffice/docs-core/editor/ai-queue-anchors'
import { parseDocx, readSections } from '@gladoffice/docx-engine'
import { REGION_KEY } from '@gladoffice/platform/region'
import { DEFAULT_PAPER_KEY } from '@gladoffice/platform/region-settings'
import { installListNumIdFill } from '../src/renderer/numbering-actions'
import { applyTocPageDisplays } from '@gladoffice/docs-core/editor/toc-refresh'

// the picture and SVG libraries (their sites, the network): one picture and one asset
const PNG_1PX =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const library = vi.hoisted(() => ({
  search: vi.fn(),
  /** a download the test holds: the picture arrives when it settles */
  gate: undefined as Promise<void> | undefined,
}))
vi.mock('@gladoffice/image-editor/picture-search-tool', async (original) => ({
  ...(await original<typeof import('@gladoffice/image-editor/picture-search-tool')>()),
  searchLibraryPictures: async (input: Record<string, unknown>) => {
    library.search(input)
    return { pictures: [{ name: 'lake.png' }] }
  },
  libraryPictureFile: async (name: unknown) =>
    (await library.gate, name === 'lake.png')
      ? {
          bytes: Uint8Array.from(atob(PNG_1PX), (c) => c.charCodeAt(0)),
          mimeType: 'image/png',
          title: 'lake',
        }
      : { error: `no library picture "${String(name)}": use a name from picture_search` },
}))
vi.mock('@gladoffice/svg/asset-tools', async (original) => ({
  ...(await original<typeof import('@gladoffice/svg/asset-tools')>()),
  searchSvgAssetHits: async () => ({ assets: [{ id: 'star' }] }),
  svgAssetById: async (id: unknown) =>
    id === 'star'
      ? {
          id: 'star',
          name: 'Star.svg',
          text: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>',
        }
      : { error: `no SVG asset "${String(id)}": use an id from svg_asset_search` },
}))
// no canvas here: an SVG's PNG fallback is a fixed pixel
vi.mock('@gladoffice/docs-core/editor/svg-picture', async (original) => ({
  ...(await original<typeof import('@gladoffice/docs-core/editor/svg-picture')>()),
  svgPng: async () => PNG_1PX,
}))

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
function fixture(overrides: Partial<DocsAgentOptions> = {}) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: ['Alpha original.', 'Beta original.', 'Manual area.'].map(paragraph),
    },
  })
  const state = { source: 1, editable: true }
  const adapter = createDocsAgentSurface({
    getEditor: () => editor,
    getSourceGeneration: () => state.source,
    editable: () => state.editable,
    getNumIds: () => ({ bullet: null, ordered: null }),
    ...overrides,
  })
  disposers.push(
    () => editor.destroy(),
    () => adapter.dispose(),
  )
  const surface = adapter.surface
  let counter = 0
  const inspect = async (selectionId?: string) =>
    value(await surface.inspect(selectionId ? { selectionId } : {}))
  const begin = async (selectionId?: string, runId = 'run-1', attachmentIds: string[] = []) =>
    value(await surface.beginRun({ runId, attachmentIds, ...(selectionId ? { selectionId } : {}) }))
  const call = (name: string, input: Record<string, unknown>, runId = 'run-1') =>
    surface.execute({ runId, call: { id: `tool-${++counter}`, name, input } })
  const replace = (index: number, text: string, runId = 'run-1') =>
    call(
      'replace_blocks',
      { startBlockIndex: index, endBlockIndex: index, html: `<p>${text}</p>` },
      runId,
    )
  const end = async (runId = 'run-1') => value(await surface.endRun({ runId }))
  const undo = async (runId = 'run-1') => value(await surface.undoRun({ runId }))
  const text = (index: number) => editor.state.doc.child(index).textContent
  return { editor, state, adapter, surface, inspect, begin, call, replace, end, undo, text }
}

describe('Docs shared agent surface', () => {
  it('inspect reuses canonical catalog and keeps captured selection after focus moves', async () => {
    const f = fixture()
    f.editor.commands.setTextSelection({ from: 1, to: 6 })
    const selection = value(f.adapter.captureSelection())
    f.editor.commands.setTextSelection(20)
    const context: AgentContext = await f.inspect(selection.id)
    expect(context.document).toContain('Selected text (5 characters): "Alpha"')
    expect(context.selection).toEqual({ id: selection.id, summary: 'Alpha' })
    // catalog tools are the canonical ones, those with a guide topic in their compact view
    expect(context.manifest.tools[0]!.name).toBe('guide')
    for (const tool of context.manifest.tools.slice(1)) {
      // the library searches are the image and SVG editors' own (library-tools.ts)
      if (tool.name === 'picture_search' || tool.name === 'svg_asset_search') continue
      // the picture inserts take the library's name and asset too (library-tools.ts)
      const canonical = withLibrarySources(AGENT_TOOLS.find((entry) => entry.name === tool.name)!)
      if (tool.description.includes('Fields and rules: guide ')) {
        expect(Object.keys(tool.inputSchema.properties as object)).toEqual(
          Object.keys(canonical.inputSchema.properties as object),
        )
        expect(tool.inputSchema.required ?? []).toEqual(canonical.inputSchema.required ?? [])
      } else expect(tool).toEqual(canonical)
    }
    expect(context.manifest.tools.some((tool) => tool.name === 'web_search')).toBe(false)
    await f.begin(selection.id)
    value(await f.call('replace_selection', { html: 'First' }))
    expect(f.text(0)).toBe('First original.')
    expect(f.text(1)).toBe('Beta original.')
  })

  // docs/spec/docs-shared-agent.md, Block numbers
  it('a block keeps its number while the user types, adds and moves blocks around it', async () => {
    const f = fixture()
    await f.inspect()
    await f.begin()
    for (let i = 0; i < 6; i++) {
      f.editor.commands.insertContentAt(0, paragraph(`Typed ${i}.`))
      f.editor.commands.insertContentAt(f.editor.state.doc.content.size - 1, ' more')
      value(await f.replace(1, `Beta ${i}.`))
    }
    expect(f.text(7)).toBe('Beta 5.')
    expect(f.text(8)).toBe(`Manual area.${' more'.repeat(6)}`)
    // Enter in front of the paragraph pushes it down
    const { doc, tr } = f.editor.state
    f.editor.view.dispatch(tr.split(doc.resolve(0).posAtIndex(7) + 1))
    value(await f.replace(1, 'Beta again.'))
    expect([f.text(7), f.text(8)]).toEqual(['', 'Beta again.'])
    const { output } = value(await f.call('find_text', { query: 'Beta again' }))
    expect(output).toContain('- block 1, ')
    const list = value(await f.call('get_document_context', {})).output
    expect(list).toMatch(/\n0\|p\|Alpha original\.\n\d+\|p\|\n1\|p\|Beta again\.\n2\|p\|Manual/)
  })

  it('two calls of one turn: an added or removed block shifts no number of the second', async () => {
    const f = fixture()
    await f.inspect()
    await f.begin()
    const two = { startBlockIndex: 0, endBlockIndex: 0, html: '<p>One.</p><p>Two.</p>' }
    const [first, second] = [f.call('replace_blocks', two), f.replace(2, 'Third.')]
    expect(value(await first).output).toContain('New block indexes, in order: 3.')
    value(await second)
    const texts = () => f.editor.state.doc.children.map((node) => node.textContent)
    expect(texts()).toEqual(['One.', 'Two.', 'Beta original.', 'Third.'])
    // in one batch too, and a new block goes by the number the answer gave it
    const ops = [
      { op: 'deleteBlocks', target: { blockIndexes: [0] } },
      { op: 'moveBlocks', blockIndexes: [2], afterBlockIndex: -1 },
      { op: 'findReplace', find: 'Beta', replace: 'B', target: { blockIndexes: [1] } },
      { op: 'findReplace', find: 'Two', replace: 'T', target: { blockIndexes: [3] } },
    ]
    value(await f.call('apply_ops', { ops }))
    expect(texts()).toEqual(['Third.', 'T.', 'B original.'])
    value(await f.replace(2, 'Third again.'))
    expect(texts()[0]).toBe('Third again.')
  })

  it('a block the user changed inside is refused until the model reads that block, a deleted one for good', async () => {
    const f = fixture()
    await f.inspect()
    await f.begin()
    f.editor.commands.insertContentAt(1, 'New: ')
    f.editor.commands.insertContentAt(0, paragraph('Typed.'))
    const refused = await f.replace(0, 'Overwrites the user.')
    expect(refused).toMatchObject({ ok: false, code: 'stale' })
    expect(!refused.ok && refused.message).toContain('Block 0 changed')
    // an insertion after it, and any other block, need no reading
    value(await f.call('insert_content', { afterBlockIndex: 0, html: '<p>After.</p>' }))
    value(await f.replace(1, 'Beta.'))
    // a block the user added is not known either, alone or inside a range
    expect(await f.replace(3, 'Typed over.')).toMatchObject({ ok: false, code: 'stale' })
    value(await f.call('read_blocks', { startBlockIndex: 0, endBlockIndex: 0 }))
    value(await f.replace(0, 'Alpha.'))
    f.editor.commands.deleteRange({ from: 0, to: f.editor.state.doc.child(0).nodeSize })
    f.editor.commands.deleteRange({ from: 0, to: f.editor.state.doc.child(0).nodeSize })
    const gone = await f.replace(0, 'Lost.')
    expect(!gone.ok && gone.message).toContain('Block 0 is no longer in the document')
    expect(f.editor.state.doc.children.map((node) => node.textContent)).toEqual([
      'After.',
      'Beta.',
      'Manual area.',
    ])
  })

  it('the third change of the user that refuses a call asks the model to stop, an edit between starts anew', async () => {
    const f = fixture()
    await f.inspect()
    await f.begin()
    const refused = async () => {
      const reply = await f.replace(0, 'Lost.')
      return !reply.ok && reply.message.includes('still editing') ? 'stop' : reply.ok
    }
    const type = () => f.editor.commands.insertContentAt(1, 'x')
    type()
    // several calls of one turn meet the same change
    expect([await refused(), await refused(), await refused()]).toEqual([false, false, false])
    type()
    expect(await refused()).toBe(false)
    value(await f.replace(1, 'Beta.'))
    for (const answer of [false, false, 'stop']) {
      type()
      expect(await refused()).toBe(answer)
    }
  })

  it('a changed block counts as read only where it was shown whole', async () => {
    const f = fixture()
    await f.inspect()
    const change = () => f.editor.commands.insertContentAt(1, 'New words. '.repeat(3000))
    change()
    // the next message's context lists the start of a long block only
    await f.inspect()
    await f.begin()
    expect(await f.replace(0, 'Lost.')).toMatchObject({ ok: false, code: 'stale' })
    // how it looks and where it stands need no reading
    const ops = [
      { op: 'setParagraphFormat', target: { blockIndexes: [0] }, align: 'center' },
      { op: 'moveBlocks', blockIndexes: [0], afterBlockIndex: 1 },
    ]
    value(await f.call('apply_ops', { ops }))
    const page = (offset: number) =>
      f.call('read_blocks', { startBlockIndex: 0, endBlockIndex: 0, offset })
    const first = value(await page(0))
    expect(first.output).toContain('call read_blocks again with offset=24000')
    expect(await f.replace(0, 'Lost.')).toMatchObject({ ok: false, code: 'stale' })
    value(await page(24_000))
    value(await f.replace(0, 'Rewritten.'))
    expect(f.text(1)).toBe('Rewritten.')
  })

  it("an outside AI does not know what only the app's assistant was shown", async () => {
    const f = fixture()
    value(await f.surface.inspect({ outside: true }))
    f.editor.commands.insertContentAt(1, 'New: ')
    // the dock looks for the app's own assistant
    await f.inspect()
    value(await f.surface.beginRun({ runId: 'run-1', attachmentIds: [], outside: true }))
    expect(await f.replace(0, 'Lost.')).toMatchObject({ ok: false, code: 'stale' })
    value(await f.replace(1, 'Beta.'))
    await f.end()
    // what it wrote in one run it knows in the next
    value(await f.surface.beginRun({ runId: 'run-2', attachmentIds: [], outside: true }))
    value(await f.replace(1, 'Beta again.', 'run-2'))
    await f.end('run-2')
    await f.begin(undefined, 'run-3')
    value(await f.replace(0, 'Alpha.', 'run-3'))
  })

  it('a table row number is refused after the user added a row to that table', async () => {
    const f = fixture()
    const cell = (text: string) => ({
      type: 'docTableCell',
      content: [text ? paragraph(text) : { type: 'docParagraph' }],
    })
    const row = (text: string) => ({ type: 'docTableRow', content: [cell(text), cell('')] })
    f.editor.commands.setContent({
      type: 'doc',
      content: [{ type: 'docTable', content: [row('One'), row('Two')] }, paragraph('After.')],
    })
    await f.inspect()
    await f.begin()
    f.editor.view.dispatch(f.editor.state.tr.insert(1, f.editor.schema.nodeFromJSON(row(''))))
    const target = { nodeType: 'table' }
    const set = { ops: [{ op: 'setTableCell', target, row: 1, col: 0, text: 'Second' }] }
    expect(await f.call('apply_ops', set)).toMatchObject({ ok: false, code: 'stale' })
    value(await f.replace(1, 'Below.'))
    value(await f.call('read_blocks', { startBlockIndex: 0, endBlockIndex: 0 }))
    value(await f.call('apply_ops', set))
    expect(f.editor.state.doc.firstChild!.child(1).textContent).toBe('Second')
  })

  it('a 3D model the app draws again is the same block, another model is not', async () => {
    const f = fixture()
    const model = (src: string, posterOf: string) => ({ model3d: { src, posterOf } })
    const attrs = { blockType: 'image', ...model('data:a', '') }
    f.editor.commands.insertContentAt(0, { type: 'docProtected', attrs })
    await f.inspect()
    await f.begin()
    const set = (name: string, value: unknown) =>
      f.editor.view.dispatch(f.editor.state.tr.setNodeAttribute(0, name, value))
    set('model3d', model('data:a', 'front').model3d)
    set('imageDataUrl', 'data:image/png;base64,AQID')
    const ops = [{ op: 'deleteBlocks', target: { blockIndexes: [0] } }]
    const remove = () => f.call('apply_ops', { ops, dryRun: true })
    value(await remove())
    set('model3d', model('data:b', 'front').model3d)
    expect(await remove()).toMatchObject({ ok: false, code: 'stale' })
  })

  it('a tracked change keeps its id while others are accepted, a changed one is refused', async () => {
    const f = fixture()
    const ins = (text: string) => ({
      type: 'docParagraph',
      content: [
        { type: 'text', text, marks: [{ type: 'ins', attrs: { author: 'Carol', date: '' } }] },
      ],
    })
    f.editor.commands.setContent({
      type: 'doc',
      content: ['First', 'Second', 'Third', 'Fourth'].map(ins),
    })
    await f.inspect()
    await f.begin()
    value(await f.call('read_revisions', {}))
    // the user accepts the first and writes in the last
    f.editor.view.dispatch(f.editor.state.tr.removeMark(0, 7, f.editor.schema.marks.ins))
    f.editor.commands.insertContentAt(f.editor.state.doc.content.size - 3, 'x')
    const texts = () => f.editor.state.doc.children.map((node) => node.textContent)
    // two calls of one turn
    const calls = [
      f.call('reject_changes', { ids: ['r2'] }),
      f.call('accept_changes', { ids: ['r3'] }),
    ]
    for (const reply of await Promise.all(calls)) expect(value(reply).isError).toBeFalsy()
    expect(texts()).toEqual(['First', 'Third', 'Fourxth'])
    for (const id of ['r1', 'r4']) {
      const refused = value(await f.call('reject_changes', { ids: [id] }))
      expect(refused).toMatchObject({ isError: true, mutated: false })
      expect(refused.output).toContain('call read_revisions')
    }
    expect(value(await f.call('read_revisions', {})).output).not.toMatch(/- r[1-4] /)
  })

  it('find_text, setLink and add_comment count the same matches, without tracked deletions', async () => {
    const f = fixture()
    const text = (value: string, del = false) => ({
      type: 'text',
      text: value,
      ...(del ? { marks: [{ type: 'del', attrs: { author: 'Carol', date: '' } }] } : {}),
    })
    f.editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [
            text('cost ', true),
            text('cost of the co'),
            { ...text('st'), marks: [{ type: 'bold' }] },
          ],
        },
      ],
    })
    await f.inspect()
    await f.begin()
    const { output } = value(await f.call('find_text', { query: 'cost' }))
    expect(output.match(/offset .*?:/g)).toEqual([
      'offset 0, tracked deletion:',
      'offset 5, occurrence 1:',
      'offset 17, occurrence 2:',
    ])
    const op = { op: 'setLink', url: 'https://example.com', text: 'cost', occurrence: 2 }
    value(await f.call('apply_ops', { ops: [{ ...op, target: { blockIndexes: [0] } }] }))
    const linked: string[] = []
    f.editor.state.doc.descendants((node) => {
      if (node.marks.some((mark) => mark.type.name === 'link')) linked.push(node.text!)
    })
    expect(linked).toEqual(['co', 'st'])
  })

  it('marks deleting many blocks and rewriting the whole document for the dock to confirm', async () => {
    const f = fixture({ getWriter: () => undefined as never })
    f.editor.commands.setContent({
      type: 'doc',
      content: Array.from({ length: 12 }, (_, index) => paragraph(`Paragraph ${index}.`)),
    })
    await f.begin()
    const assess = async (name: string, input: Record<string, unknown>) =>
      value(await f.surface.assess!({ runId: 'run-1', call: { id: 'a', name, input } }))
    const blockIndexes = Array.from({ length: 12 }, (_, index) => index)
    expect(
      await assess('apply_ops', { ops: [{ op: 'deleteBlocks', target: { blockIndexes } }] }),
    ).toEqual({ kind: 'delete-content', count: 12, unit: 'paragraphs' })
    expect(
      await assess('replace_blocks', {
        startBlockIndex: 0,
        endBlockIndex: 11,
        html: '<p><br></p>',
      }),
    ).toEqual({ kind: 'delete-content', count: 12, unit: 'paragraphs' })
    expect(await assess('write_document', { plan: 'A new report', replaceDocument: true })).toEqual(
      { kind: 'replace-document' },
    )
    // a few blocks, a rewrite with new text and an insertion are not asked about
    expect(
      await assess('apply_ops', {
        ops: [{ op: 'deleteBlocks', target: { blockIndexes: [0, 1] } }],
      }),
    ).toBeNull()
    expect(
      await assess('replace_blocks', { startBlockIndex: 0, endBlockIndex: 11, html: '<p>New</p>' }),
    ).toBeNull()
    expect(await assess('write_document', { plan: 'A new chapter', afterBlockIndex: 3 })).toBeNull()
    expect(f.editor.state.doc.childCount).toBe(12)
  })

  it('does not ask about a replace_blocks call the tool refuses anyway', async () => {
    const f = fixture()
    f.editor.commands.setContent({
      type: 'doc',
      content: Array.from({ length: 12 }, (_, index) => paragraph(`Paragraph ${index}.`)),
    })
    await f.begin()
    const assess = async (input: Record<string, unknown>) =>
      value(
        await f.surface.assess!({
          runId: 'run-1',
          call: { id: 'a', name: 'replace_blocks', input },
        }),
      )
    // html that parses into no blocks, and a range past the end, are refused by the tool
    expect(await assess({ startBlockIndex: 0, endBlockIndex: 11, html: '' })).toBeNull()
    expect(await assess({ startBlockIndex: 0, endBlockIndex: 11, html: '<p></p>' })).toBeNull()
    expect(await assess({ startBlockIndex: 0, endBlockIndex: 40, html: '<p><br></p>' })).toBeNull()
    const refused = value(
      await f.call('replace_blocks', { startBlockIndex: 0, endBlockIndex: 11, html: '' }),
    )
    expect(refused.isError).toBe(true)
    expect(f.editor.state.doc.childCount).toBe(12)
  })

  it('the Docs guide answers the apply_ops reference and the fields of a guided tool', async () => {
    const f = fixture()
    const { manifest } = await f.inspect()
    expect(manifest.systemPrompt).toContain('read guide ops')
    const box = manifest.tools.find((tool) => tool.name === 'insert_text_box')!
    expect(box.description).toContain('Fields and rules: guide objects.')
    await f.begin()
    const ops = value(await f.call('guide', { topic: 'ops' }))
    expect(ops.output).toContain('Common recipes:')
    expect(ops.mutated).toBe(false)
    const page = value(await f.call('guide', { topic: 'objects' }))
    expect(page.output).toContain('insert_text_box: ')
    // the full field descriptions are in the guide
    const canonical = AGENT_TOOLS.find((tool) => tool.name === 'insert_text_box')!
    const first = Object.values(canonical.inputSchema.properties as Record<string, any>).find(
      (field) => typeof field.description === 'string',
    )
    expect(page.output).toContain(first.description)
    expect(value(await f.call('guide', { topic: 'nope' })).isError).toBe(true)
  })

  it('body tools edit the real document once and retain canonical tool output', async () => {
    const f = fixture()
    await f.begin()
    const result: ToolExecution = value(await f.replace(0, 'AI change.'))
    expect(result.mutated).toBe(true)
    expect(result.output).toContain('Replaced blocks 0-0')
    expect(f.text(0)).toBe('AI change.')
    const bad = value(await f.call('replace_blocks', {}))
    expect(bad.isError).toBe(true)
    expect(f.text(0)).toBe('AI change.')
  })

  // the dock shows step summaries as given: paragraphs and headings, never block indexes
  it('step summaries count paragraphs and name the heading they are under', async () => {
    const { setModuleLang } = await import('@gladoffice/docs-core/i18n/locale')
    setModuleLang('en')
    const f = fixture()
    f.editor.commands.setContent({
      type: 'doc',
      content: [
        { type: 'docHeading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Results' }] },
        paragraph('First finding.'),
        paragraph('Second finding.'),
      ],
    })
    await f.inspect()
    await f.begin()
    const read = value(await f.call('read_blocks', { startBlockIndex: 1, endBlockIndex: 2 }))
    expect(read.summary).toBe('Read 2 paragraph(s) under “Results”')
    const replaced = value(
      await f.call('replace_blocks', {
        startBlockIndex: 1,
        endBlockIndex: 2,
        html: '<p>One finding.</p>',
      }),
    )
    expect(replaced.summary).toBe('Replaced 2 paragraph(s) under “Results”')
    expect(replaced.summary).not.toMatch(/\d+-\d+|block/)
  })

  // docs/spec/docs-shared-agent.md, step summaries: a long batch reads as one line
  it('a large apply_ops step summary collapses to the paragraphs it changed', async () => {
    const { setModuleLang } = await import('@gladoffice/docs-core/i18n/locale')
    setModuleLang('en')
    const f = fixture()
    f.editor.commands.setContent({
      type: 'doc',
      content: ['Title', 'Summary', 'Body teh one.', 'Item a', 'Item b', 'Next'].map(paragraph),
    })
    await f.begin()
    const formatted = value(
      await f.call('apply_ops', {
        ops: [
          { op: 'setHeadingLevel', target: { blockIndexes: [0] }, level: 1 },
          { op: 'setHeadingLevel', target: { blockIndexes: [1] }, level: 2 },
          { op: 'setParagraphFormat', target: { blockIndexes: [2] }, align: 'justify' },
          { op: 'setList', target: { blockIndexes: [3, 4] }, kind: 'bullet' },
          { op: 'setFont', target: { blockIndexes: [5] }, bold: true },
        ],
      }),
    )
    expect(formatted.summary).toBe('Formatted 6 paragraph(s)')
    // the model still reads every op's result
    expect(formatted.output).toContain('Adjusted heading level on 1 paragraph(s)')
    const edited = value(
      await f.call('apply_ops', {
        ops: [
          { op: 'findReplace', find: 'teh', replace: 'the' },
          { op: 'setFont', target: { blockIndexes: [0] }, italic: true },
          { op: 'setFont', target: { blockIndexes: [1] }, italic: true },
          { op: 'setFont', target: { blockIndexes: [2] }, italic: true },
        ],
      }),
    )
    expect(edited.summary).toBe('Edited 3 paragraph(s)')
    // a short batch keeps its own wording
    const short = value(
      await f.call('apply_ops', {
        ops: [{ op: 'setFont', target: { blockIndexes: [2] }, bold: true }],
      }),
    )
    expect(short.summary).toBe('Updated text style on 1 paragraph(s)')
  })

  it('invalid operations reject atomically and unsupported hosted tools cannot run', async () => {
    const f = fixture()
    await f.begin()
    const before = f.editor.getJSON()
    const result = value(
      await f.call('apply_ops', {
        ops: [{ op: 'setFont', target: { blockIndexes: [0] }, bold: true }, { op: 'doesNotExist' }],
      }),
    )
    expect(result.isError).toBe(true)
    expect(result.mutated).toBe(false)
    expect(f.editor.getJSON()).toEqual(before)
    expect(await f.call('web_search', { query: 'Bad' })).toMatchObject({
      ok: false,
      code: 'unsupported',
    })
  })

  it('create_document opens the content as a new unsaved docx tab', async () => {
    const openNew = vi.fn()
    const f = fixture({ openNew })
    // a read-only document can still be the source of a new one
    f.state.editable = false
    const context = await f.inspect()
    expect(context.manifest.tools.some((tool) => tool.name === 'create_document')).toBe(true)
    expect(context.manifest.systemPrompt).toContain('create_document')
    await f.begin()
    const before = f.editor.getJSON()
    const result = value(
      await f.call('create_document', {
        title: 'Q3 / Summary',
        content:
          '<h1>Summary</h1><p>Some <strong>bold</strong> text.</p><ul><li>One</li><li>Two</li></ul>' +
          '<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>',
      }),
    )
    expect(result.isError).toBeUndefined()
    expect(result.mutated).toBe(false)
    expect(result.output).toContain('Q3 _ Summary.docx')
    expect(f.editor.getJSON()).toEqual(before)
    expect(openNew).toHaveBeenCalledTimes(1)
    const [file, options] = openNew.mock.calls[0]
    expect(options).toEqual({ background: true })
    expect(file.name).toBe('Q3 _ Summary.docx')
    expect(file.mimeType).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    const parsed = await parseDocx(file.bytes)
    const blocks = parsed.blocks.filter((block) => !block.hidden)
    expect(blocks.map((block) => block.type)).toEqual([
      'heading',
      'paragraph',
      'listItem',
      'listItem',
      'table',
    ])
    expect(blocks[1].runs?.find((run) => run.text === 'bold')?.bold).toBe(true)
    // invalid input opens nothing
    for (const input of [{ title: 'Empty', content: ' ' }, { content: '<p>x</p>' }]) {
      expect(value(await f.call('create_document', input)).isError).toBe(true)
    }
    expect(openNew).toHaveBeenCalledTimes(1)
    await f.end()
    // the output tab is not part of the run's undo
    expect(await f.undo()).toBe('gone')
  })

  it('create_document takes the Default paper setting', async () => {
    localStorage.setItem(REGION_KEY, 'DE')
    localStorage.setItem(DEFAULT_PAPER_KEY, 'letter')
    try {
      const openNew = vi.fn()
      const f = fixture({ openNew })
      await f.begin()
      value(await f.call('create_document', { title: 'Letter', content: '<p>Hello</p>' }))
      const [section] = readSections(await parseDocx(openNew.mock.calls[0][0].bytes))
      expect([section.settings.pageWidth, section.settings.pageHeight]).toEqual([12240, 15840])
      await f.end()
    } finally {
      localStorage.removeItem(REGION_KEY)
      localStorage.removeItem(DEFAULT_PAPER_KEY)
    }
  })

  it('create_document is not offered without openNew', async () => {
    const f = fixture()
    const context = await f.inspect()
    expect(context.manifest.tools.some((tool) => tool.name === 'create_document')).toBe(false)
    expect(context.manifest.systemPrompt).not.toContain('create_document')
  })

  it('a replaced source rejects staged mutations', async () => {
    const f = fixture()
    await f.begin()
    const pending = f.replace(0, 'Should not land.')
    await Promise.resolve()
    f.state.source++
    expect(await pending).toMatchObject({ ok: false, code: 'stale' })
    expect(f.editor.state.doc.textContent).not.toContain('Should not land.')
  })

  it('a manual edit while a tool prepares refuses the call', async () => {
    const f = fixture()
    await f.begin()
    const pending = f.replace(0, 'Should not land.')
    await Promise.resolve()
    f.editor.commands.insertContentAt(1, 'Manual ')
    expect(await pending).toMatchObject({ ok: false, code: 'stale' })
    expect(f.text(0)).toBe('Manual Alpha original.')
  })

  it('a captured selection follows manual edits made before and between tool calls', async () => {
    const f = fixture()
    // "Beta" in the second paragraph
    f.editor.commands.setTextSelection({ from: 18, to: 22 })
    const selection = value(f.adapter.captureSelection())
    f.editor.commands.insertContentAt(1, 'Typed ')
    await f.begin(selection.id)
    value(await f.call('get_document_context', {}))
    // the user types at the start of the selected text while the model thinks
    f.editor.commands.insertContentAt(24, 'XX')
    expect(f.text(1)).toBe('XXBeta original.')
    value(await f.call('replace_selection', { html: 'Gamma' }))
    expect(f.text(0)).toBe('Typed Alpha original.')
    expect(f.text(1)).toBe('XXGamma original.')
  })

  it('a captured image remains the AI deletion target after another paragraph changes', async () => {
    const f = fixture()
    f.editor.commands.setContent({
      type: 'doc',
      content: [
        paragraph('Alpha original.'),
        { type: 'docProtected', attrs: { blockType: 'image', label: 'Picture' } },
        paragraph('Manual area.'),
      ],
    })
    f.editor.commands.setNodeSelection(f.editor.state.doc.child(0).nodeSize)
    expect(f.editor.state.selection).toBeInstanceOf(NodeSelection)
    const selection = value(f.adapter.captureSelection())
    f.editor.commands.insertContentAt(1, 'Typed ')
    await f.begin(selection.id)
    const result = value(
      await f.call('apply_ops', {
        ops: [{ op: 'deleteBlocks', target: { scope: 'selection' } }],
      }),
    )
    expect(result.isError).toBeFalsy()
    expect(f.editor.state.doc.childCount).toBe(2)
    expect(f.text(0)).toBe('Typed Alpha original.')
    expect(f.text(1)).toBe('Manual area.')
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(f.editor.state.doc.child(1).attrs.blockType).toBe('image')
    expect(f.text(0)).toBe('Typed Alpha original.')
  })

  it('an unreleased selection keeps mapping while temporary captures are released', async () => {
    const f = fixture()
    f.editor.commands.setTextSelection({ from: 18, to: 22 })
    const selection = value(f.adapter.captureSelection())
    for (let i = 0; i < 64; i++) {
      const temporary = value(f.adapter.captureSelection())
      f.adapter.releaseSelection(temporary.id)
    }
    f.editor.commands.insertContentAt(1, 'Typed ')
    await f.begin(selection.id)
    value(await f.call('replace_selection', { html: 'Gamma' }))
    expect(f.text(0)).toBe('Typed Alpha original.')
    expect(f.text(1)).toBe('Gamma original.')
  })

  it('an active selection keeps mapping after its capture is released or evicted', async () => {
    const f = fixture()
    f.editor.commands.setTextSelection({ from: 18, to: 22 })
    const selection = value(f.adapter.captureSelection())
    await f.begin(selection.id)
    f.adapter.releaseSelection(selection.id)
    for (let i = 0; i < 65; i++) value(f.adapter.captureSelection())
    f.editor.commands.insertContentAt(1, 'Typed ')
    value(await f.call('replace_selection', { html: 'Gamma' }))
    expect(f.text(0)).toBe('Typed Alpha original.')
    expect(f.text(1)).toBe('Gamma original.')
    await f.end()
    expect(await f.surface.inspect({ selectionId: selection.id })).toMatchObject({
      ok: false,
      code: 'stale',
    })
  })

  it('a read-only document refuses edits', async () => {
    const f = fixture()
    f.state.editable = false
    const context = await f.inspect()
    expect(context.manifest.tools.some((tool) => tool.name === 'replace_blocks')).toBe(false)
    await f.begin()
    expect(await f.replace(0, 'No.')).toMatchObject({ ok: false, code: 'forbidden' })
  })

  it('Stop keeps edits already installed in the run', async () => {
    const f = fixture()
    await f.begin()
    value(await f.replace(0, 'AI change.'))
    const pending = f.replace(1, 'Should not land.')
    await f.end()
    expect(await pending).toMatchObject({ ok: false })
    expect(f.text(0)).toBe('AI change.')
    expect(f.text(1)).toBe('Beta original.')
    expect(await f.undo()).toBe('undone')
    expect(f.text(0)).toBe('Alpha original.')
  })

  it('a run is one undo group and Undo run reverts it', async () => {
    const f = fixture()
    await f.begin()
    value(await f.replace(0, 'AI first.'))
    value(await f.replace(1, 'AI second.'))
    value(await f.replace(0, 'AI first again.'))
    await f.end()
    // the editor's own Undo reverts the whole run in one step
    expect(f.editor.commands.undo()).toBe(true)
    expect(f.text(0)).toBe('Alpha original.')
    expect(f.text(1)).toBe('Beta original.')
    expect(f.editor.commands.redo()).toBe(true)
    expect(f.text(1)).toBe('AI second.')
  })

  it('Undo run restores all three tool rounds of a run, even when the history was closed between them', async () => {
    const f = fixture()
    await f.begin()
    // a ribbon refresh closes the history group without changing anything
    const close = () => f.editor.view.dispatch(closeHistory(f.editor.state.tr))
    value(
      await f.call('apply_ops', { ops: [{ op: 'findReplace', find: 'Alpha', replace: 'Omega' }] }),
    )
    close()
    value(await f.replace(1, 'AI second.'))
    close()
    value(await f.call('insert_content', { afterBlockIndex: 2, html: '<p>AI third.</p>' }))
    await f.end()
    expect(f.editor.getText()).toContain('AI third.')
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getText()).toBe('Alpha original.\n\nBeta original.\n\nManual area.')
  })

  // A document without lists has no numId for setList: the controller's fill gives the
  // new list items one. Its edit joins the run's history event, so neither Undo run nor
  // the editor's Undo is undone by the fill again (docs/spec/docs-shared-agent.md).
  it('Undo run after a list conversion restores the paragraphs', async () => {
    const f = fixture()
    disposers.push(installListNumIdFill(f.editor, (kind) => (kind === 'bullet' ? '7' : '8')))
    f.editor.commands.setContent({
      type: 'doc',
      content: [
        'Update',
        'Summary',
        'Body text.',
        'Wins',
        '- One',
        '- Two',
        'Next',
        '1) A',
        '2) B',
      ].map(paragraph),
    })
    await f.begin()
    const before = f.editor.getJSON()
    value(
      await f.call('apply_ops', {
        ops: [
          { op: 'setHeadingLevel', target: { blockIndexes: [0] }, level: 1 },
          { op: 'setHeadingLevel', target: { blockIndexes: [1, 3, 6] }, level: 2 },
          { op: 'findReplace', find: '- ', replace: '' },
          { op: 'setList', target: { blockIndexes: [4, 5] }, kind: 'bullet' },
          { op: 'setList', target: { blockIndexes: [7, 8] }, kind: 'number' },
          // the batch ends away from the lists
          { op: 'setParagraphFormat', target: { blockIndexes: [2] }, spaceAfter: 120 },
        ],
      }),
    )
    expect(f.editor.state.doc.child(4).attrs).toMatchObject({ numId: '7' })
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(f.editor.getJSON()).toEqual(before)
    // the editor's own Undo and Redo treat the conversion as one step too
    expect(f.editor.commands.redo()).toBe(true)
    expect(f.editor.state.doc.child(5).attrs).toMatchObject({ numId: '7' })
    expect(f.editor.commands.undo()).toBe(true)
    expect(f.editor.getJSON()).toEqual(before)
  })

  it('Undo run ends when an undone edit redoes itself at once', async () => {
    const f = fixture()
    await f.begin()
    value(await f.replace(0, 'AI first.'))
    // an outside listener that marks every change as its own history event
    const mark = () => {
      const doc = f.editor.state.doc
      if (doc.child(2).textContent.endsWith('!')) return
      const end = doc.content.size - 1
      f.editor.view.dispatch(closeHistory(f.editor.state.tr.insertText('!', end)))
    }
    f.editor.on('update', mark)
    disposers.push(() => f.editor.off('update', mark))
    value(await f.replace(1, 'AI second.'))
    await f.end()
    // the walk stops instead of spinning; the document stays usable
    await f.surface.undoRun({ runId: 'run-1' })
    expect(f.editor.isDestroyed).toBe(false)
  })

  // After a big delete the pagination pass rewrites the contents page numbers outside
  // the history; that is layout, not a later edit (docs/spec/docs-shared-agent.md).
  it("a contents page-number refresh after the run's edit is not a later edit", async () => {
    const f = fixture()
    const toc = (right: string) => ({
      type: 'docProtected',
      attrs: { fieldDisplay: { kind: 'tocLine', left: 'Gamma', right } },
    })
    f.editor.commands.setContent({
      type: 'doc',
      content: [toc('3'), ...['Alpha original.', 'Beta original.', 'Gamma'].map(paragraph)],
    })
    const repaginate = (page: string) => {
      const tr = f.editor.state.tr
      const heading = { text: 'Gamma', level: 1, pos: 0 }
      if (applyTocPageDisplays(f.editor.state.doc, tr, [heading], [page])) {
        tr.setMeta('addToHistory', false)
        f.editor.view.dispatch(tr)
      }
    }
    await f.begin()
    value(await f.replace(1, 'AI first.'))
    repaginate('2')
    value(await f.replace(2, 'AI second.'))
    repaginate('1')
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(f.text(1)).toBe('Alpha original.')
    expect(f.text(2)).toBe('Beta original.')
  })

  it('Undo run answers not-latest after a later manual edit', async () => {
    const f = fixture()
    await f.begin()
    value(await f.replace(0, 'AI first.'))
    value(await f.replace(1, 'AI second.'))
    await f.end()
    const end = f.editor.state.doc.content.size - 1
    f.editor.commands.insertContentAt(end, ' User addition.')
    const before = f.editor.getJSON()
    expect(await f.undo()).toBe('not-latest')
    expect(f.editor.getJSON()).toEqual(before)
    // undo in order: the user's edit first, then the AI step
    f.editor.commands.undo()
    expect(await f.undo()).toBe('undone')
    expect(f.text(0)).toBe('Alpha original.')
    expect(f.text(1)).toBe('Beta original.')
    expect(await f.undo()).toBe('gone')
  })
})

it('body tools preserve track changes and mapped edit queues', async () => {
  const f = fixture({ getTrack: () => ({ author: 'AI Assistant' }) })
  const start = f.editor.state.doc.child(0).nodeSize + 1
  addQueueAnchor(f.editor, 'queued', start, start + 4)
  await f.begin()
  value(await f.replace(0, 'Tracked change.'))
  expect(JSON.stringify(f.editor.getJSON())).toContain('"type":"ins"')
  expect(JSON.stringify(f.editor.getJSON())).toContain('"type":"del"')
  const anchor = queueAnchorRange(f.editor.state, 'queued')!
  expect(f.editor.state.doc.textBetween(anchor.from, anchor.to)).toBe('Beta')
  await f.end()
  expect(await f.undo()).toBe('undone')
  expect(f.text(0)).toBe('Alpha original.')
})

it('an injected writer commits through real canonical operations after preparation', async () => {
  const write = vi.fn(async (_spec, progress: (html: string) => void) => {
    progress('<p>Prepared draft.</p>')
    return { ok: true, html: '<p>Prepared final.</p>' }
  })
  const f = fixture({ getWriter: () => ({ write }) })
  await f.begin()
  const result = value(
    await f.call('write_document', { plan: 'A short passage.', afterBlockIndex: 0 }),
  )
  expect(result.mutated).toBe(true)
  expect(f.text(1)).toBe('Prepared final.')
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
  await f.begin()
  const pending = f.call('write_document', { plan: 'A passage.', afterBlockIndex: 0 })
  await Promise.resolve()
  expect(write).toHaveBeenCalledTimes(1)
  await f.end()
  expect(await pending).toMatchObject({ ok: false, code: 'stale' })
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
  await f.begin(undefined, 'run-1', ['owner-image'])
  const denied = await f.call('insert_picture', {
    url: 'https://external.invalid/private-image',
    afterBlockIndex: 0,
  })
  expect(denied).toMatchObject({ ok: false, code: 'forbidden' })
  expect(resolveAttachment).not.toHaveBeenCalled()
  const notAttached = await f.call('insert_picture', {
    url: 'attachment:other-image',
    afterBlockIndex: 0,
  })
  expect(notAttached).toMatchObject({ ok: false, code: 'forbidden' })
  const result = value(
    await f.call('insert_picture', {
      url: 'attachment:owner-image',
      afterBlockIndex: 0,
      altText: 'User image',
    }),
  )
  expect(result.mutated).toBe(true)
  expect(f.editor.state.doc.child(1).attrs.blockType).toBe('image')
  expect(f.editor.state.doc.child(1).attrs.genImage.altText).toBe('User image')
  expect(resolveAttachment).toHaveBeenCalledTimes(1)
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
  const context = await f.inspect(batch.selectionId)
  expect(context.selection?.summary).toBe(batch.summary)
  await f.begin(batch.selectionId)
  expect(await f.replace(1, 'Forbidden middle.')).toMatchObject({ ok: false, code: 'forbidden' })
  value(await f.replace(2, 'Third queued edit.'))
  value(await f.replace(0, 'First queued edit.'))
  expect(f.text(0)).toBe('First queued edit.')
  expect(f.text(1)).toBe('Beta original.')
  expect(f.text(2)).toBe('Third queued edit.')
})

it('batch locate and release use real anchors and expired captures cannot run', async () => {
  const f = fixture()
  addQueueAnchor(f.editor, 'item', 1, 6)
  const batch = value(
    f.adapter.captureQueue([{ qid: 'item', instruction: 'Rewrite', capturedText: 'Alpha' }]),
  )
  const queue = createDocsAgentQueue({
    editor: f.editor,
    adapter: f.adapter,
    getItems: () => [],
    update() {},
    consume() {},
    clear() {},
  })
  queue.locate('item')
  expect(f.editor.state.selection.from).toBe(1)
  f.editor.commands.setTextSelection(3)
  queue.locate('missing')
  expect(f.editor.state.selection.from).toBe(3)
  queue.dispose()
  f.adapter.releaseSelection(batch.selectionId)
  expect(await f.surface.inspect({ selectionId: batch.selectionId })).toMatchObject({
    ok: false,
    code: 'stale',
  })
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
  await f.begin(undefined, 'run-1', ['image'])
  const pending = f.call('insert_picture', { url: 'attachment:image' })
  await Promise.resolve()
  expect(resolveAttachment).toHaveBeenCalledTimes(1)
  f.state.source++
  finish({ dataUrl: 'data:image/png;base64,AQID' })
  expect(await pending).toMatchObject({ ok: false, code: 'stale' })
  expect(f.editor.state.doc.childCount).toBe(3)
})

describe('library pictures and SVG assets (agent-editors.md)', () => {
  // jsdom decodes no picture: every one is 1 × 1
  beforeEach(() =>
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 1
        naturalHeight = 1
        onload: (() => void) | null = null
        set src(_url: string) {
          queueMicrotask(() => this.onload?.())
        }
      },
    ),
  )
  afterEach(() => vi.unstubAllGlobals())

  it('the Docs agent offers picture_search and svg_asset_search and inserts a library picture by name', async () => {
    const f = fixture()
    const tools = (await f.inspect()).manifest.tools
    const names = tools.map((tool) => tool.name)
    // review r6 P2: the shared filters are offered too
    const search = tools.find((tool) => tool.name === 'picture_search')!
    expect(Object.keys(search.inputSchema.properties as object)).toEqual(
      expect.arrayContaining(['query', 'kinds', 'type', 'limit']),
    )
    expect(names).toEqual(
      expect.arrayContaining(['picture_search', 'svg_asset_search', 'insert_picture']),
    )
    await f.begin()
    const found = value(await f.call('picture_search', { query: 'lake' }))
    expect(JSON.parse(found.output)).toEqual({ pictures: [{ name: 'lake.png' }] })
    expect(library.search).toHaveBeenCalledWith({ query: 'lake' })
    const assets = value(await f.call('svg_asset_search', { query: 'star' }))
    expect(JSON.parse(assets.output)).toEqual({ assets: [{ id: 'star' }] })
    // no attachment resolver: the library is enough
    const inserted = value(await f.call('insert_picture', { name: 'lake.png', afterBlockIndex: 0 }))
    expect(inserted.mutated).toBe(true)
    const attrs = f.editor.state.doc.child(1).attrs
    expect(attrs.blockType).toBe('image')
    expect(attrs.imageDataUrl).toBe(`data:image/png;base64,${PNG_1PX}`)
    expect(attrs.genImage.altText).toBe('lake')
    expect(attrs.imageSvg).toBeFalsy()
    // replace_picture takes a library name too
    value(await f.call('replace_picture', { blockIndex: 1, name: 'lake.png' }))
  })

  it('insert_picture with an SVG asset is an SVG picture', async () => {
    const f = fixture()
    await f.begin()
    value(await f.call('insert_picture', { asset: 'star', afterBlockIndex: 0 }))
    const attrs = f.editor.state.doc.child(1).attrs
    expect(attrs.imageSvg).toMatch(/^data:image\/svg\+xml;base64,/)
    expect(attrs.genImage.svg).toBeTruthy()
    expect(attrs.imageDataUrl).toMatch(/^data:image\/png;base64,/)
    // review r6 P2: the menu's size (the asset's 40 × 20), never the fallback's pixels
    expect([attrs.imageWidthPx, attrs.imageHeightPx]).toEqual([40, 20])
    // the model's own SVG is never kept
    value(
      await f.call('insert_picture', {
        name: 'lake.png',
        afterBlockIndex: 0,
        svg: '<svg onload="x()"/>',
      }),
    )
    expect(f.editor.state.doc.child(1).attrs.imageSvg).toBeFalsy()
  })

  it('a paragraph typed while the library picture loads does not change which picture is replaced', async () => {
    // review r6 P1: a paragraph goes in before the picture, block 3, meanwhile
    const f = fixture()
    await f.begin()
    value(await f.call('insert_picture', { asset: 'star', afterBlockIndex: 0 }))
    let release!: () => void
    library.gate = new Promise((done) => (release = done))
    const pending = f.call('replace_picture', { blockIndex: 3, name: 'lake.png' })
    await Promise.resolve()
    f.editor.commands.insertContentAt(0, paragraph('Typed meanwhile'))
    release()
    library.gate = undefined
    expect(value(await pending).mutated).toBe(true)
    expect(f.text(0)).toBe('Typed meanwhile')
    expect(f.editor.state.doc.child(2).attrs.imageSvg).toBeFalsy()
  })

  it('two pictures swapped while the library picture loads: the named one is replaced', async () => {
    // review r7 P1: both blocks have empty text
    const f = fixture()
    await f.begin()
    value(await f.call('insert_picture', { asset: 'star', afterBlockIndex: 0, altText: 'A' }))
    value(await f.call('insert_picture', { asset: 'star', afterBlockIndex: 3, altText: 'B' }))
    let release!: () => void
    library.gate = new Promise((done) => (release = done))
    const pending = f.call('replace_picture', { blockIndex: 3, name: 'lake.png' })
    await Promise.resolve()
    // B moves before A
    const { doc } = f.editor.state
    const a = doc.child(1)
    const b = doc.child(2)
    const from = a.nodeSize + doc.child(0).nodeSize
    f.editor.view.dispatch(
      f.editor.state.tr.delete(from, from + b.nodeSize).insert(doc.child(0).nodeSize, b),
    )
    const swapped = f.editor.state.doc
    expect(swapped.child(1).attrs.genImage.altText).toBe('B')
    release()
    library.gate = undefined
    expect(value(await pending).mutated).toBe(true)
    expect(f.editor.state.doc.child(1)).toBe(swapped.child(1))
    expect(f.editor.state.doc.child(2).attrs.imageSvg).toBeFalsy()
  })

  it('an unknown library name or asset id is refused with the search tool to use', async () => {
    const f = fixture()
    await f.begin()
    const before = f.editor.state.doc
    const unknown = await f.call('insert_picture', { name: 'nope.webp', afterBlockIndex: 0 })
    expect(unknown).toMatchObject({ ok: false, code: 'invalid' })
    expect(JSON.stringify(unknown)).toContain('picture_search')
    const asset = await f.call('insert_picture', { asset: 'nope', afterBlockIndex: 0 })
    expect(JSON.stringify(asset)).toContain('svg_asset_search')
    // exactly one source; an SVG asset never replaces a picture
    expect(await f.call('insert_picture', { name: 'lake.png', asset: 'star' })).toMatchObject({
      ok: false,
      code: 'invalid',
    })
    expect(await f.call('replace_picture', { blockIndex: 0, asset: 'star' })).toMatchObject({
      ok: false,
      code: 'invalid',
    })
    expect(f.editor.state.doc).toBe(before)
  })
})
