// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseDocx, type Block } from '@gladoffice/docx-engine'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import {
  blockTexts,
  compareParagraphs,
  editorBlockTexts,
  summarize,
} from '@gladoffice/docs-core/editor/compare'
import { compareWithFile, type ReviewContext } from '../src/renderer/review-actions'
import { noteDocumentSwapped } from '../src/renderer/file-actions'

const offThread = vi.hoisted(() => ({ before: (): void => {} }))
vi.mock('../src/renderer/parse-off-thread', async () => {
  const engine = await import('@gladoffice/docx-engine')
  return {
    parseDocxOffThread: vi.fn(async (bytes: Uint8Array) => {
      offThread.before()
      return engine.parseDocx(bytes)
    }),
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  offThread.before = () => {}
})

describe('editorBlockTexts', () => {
  it('includes an unsaved paragraph on the current-document side', () => {
    const saved: Block[] = [
      {
        id: 'saved',
        type: 'paragraph',
        docxIndex: 0,
        originalXml: null,
        runs: [{ text: 'Saved' }],
      },
    ]
    const live = {
      type: 'doc',
      content: [
        { type: 'docParagraph', content: [{ type: 'text', text: 'Saved' }] },
        { type: 'docParagraph', content: [{ type: 'text', text: 'Unsaved' }] },
      ],
    }

    expect(editorBlockTexts(live)).toEqual(['Saved', 'Unsaved'])
    expect(compareParagraphs(editorBlockTexts(live), blockTexts(saved))).toContainEqual({
      kind: 'removed',
      left: 'Unsaved',
    })
  })

  it('keeps protected block previews and inline break text comparable', () => {
    const saved: Block[] = [
      { id: 'image', type: 'image', docxIndex: 0, originalXml: null, previewText: 'Chart' },
      { id: 'line', type: 'paragraph', docxIndex: 1, originalXml: null, runs: [{ text: 'A\nB' }] },
    ]
    const live = {
      type: 'doc',
      content: [
        { type: 'docProtected', attrs: { previewText: 'Chart' } },
        {
          type: 'docParagraph',
          content: [
            { type: 'text', text: 'A' },
            { type: 'hardBreak' },
            { type: 'text', text: 'B' },
          ],
        },
      ],
    }

    expect(editorBlockTexts(live)).toEqual(blockTexts(saved))
  })
})

it('compares the live unsaved document after picking the original DOCX', async () => {
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Saved</w:t></w:r></w:p>' })
  const parsed = await parseDocx(bytes)
  const setCompareResult = vi.fn()
  const ctx = {
    pickComparisonFile: async () => ({ name: 'original.docx', bytes }),
    doc: { parsed },
    editor: {
      getJSON: () => ({
        type: 'doc',
        content: [
          { type: 'docParagraph', content: [{ type: 'text', text: 'Saved' }] },
          { type: 'docParagraph', content: [{ type: 'text', text: 'Unsaved' }] },
        ],
      }),
    },
    setCompareResult,
    setStatus: vi.fn(),
  } as unknown as ReviewContext

  await compareWithFile(ctx)

  expect(setCompareResult).toHaveBeenCalledWith({
    otherName: 'original.docx',
    entries: expect.arrayContaining([{ kind: 'removed', left: 'Unsaved' }]),
  })
})

async function tableFile(last: string) {
  const rows = ['A'.repeat(125), last].map(
    (text) => `<w:tr><w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc></w:tr>`,
  )
  return parseDocx(
    await buildDocx({
      bodyXml: `<w:tbl><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid>${rows.join('')}</w:tbl>`,
    }),
  )
}

it('Compare shows an unsaved row deletion', async () => {
  const { blocks } = await tableFile('Total')
  const live = blocksToPmDoc(blocks)
  expect(editorBlockTexts(live)).toEqual(blockTexts(blocks))
  live.content![0]!.content!.pop()
  expect(compareParagraphs(editorBlockTexts(live), blockTexts(blocks))).toContainEqual({
    kind: 'changed',
    left: 'A'.repeat(125),
    right: 'A'.repeat(125) + '\nTotal',
  })
})

it('Compare finds saved cell edits beyond the table preview', async () => {
  const left = await tableFile('Paid')
  const right = await tableFile('Due')
  expect(compareParagraphs(blockTexts(left.blocks), blockTexts(right.blocks))).toContainEqual({
    kind: 'changed',
    left: 'A'.repeat(125) + '\nPaid',
    right: 'A'.repeat(125) + '\nDue',
  })
})

describe('compareParagraphs', () => {
  it('reports identical documents as all same', () => {
    const entries = compareParagraphs(['a', 'b'], ['a', 'b'])
    expect(entries.every((e) => e.kind === 'same')).toBe(true)
    expect(summarize(entries)).toEqual({ added: 0, removed: 0, changed: 0 })
  })

  it('detects an added paragraph', () => {
    const entries = compareParagraphs(['a', 'c'], ['a', 'b', 'c'])
    expect(entries.map((e) => e.kind)).toEqual(['same', 'added', 'same'])
    expect(entries[1].right).toBe('b')
  })

  it('detects a removed paragraph', () => {
    const entries = compareParagraphs(['a', 'b', 'c'], ['a', 'c'])
    expect(entries.map((e) => e.kind)).toEqual(['same', 'removed', 'same'])
    expect(entries[1].left).toBe('b')
  })

  it('merges adjacent remove+add into changed', () => {
    const entries = compareParagraphs(
      ['title', 'old content', 'ending'],
      ['title', 'new content', 'ending'],
    )
    expect(entries.map((e) => e.kind)).toEqual(['same', 'changed', 'same'])
    expect(entries[1]).toMatchObject({ left: 'old content', right: 'new content' })
  })

  it('handles empty documents', () => {
    expect(compareParagraphs([], [])).toEqual([])
    expect(compareParagraphs([], ['x'])[0].kind).toBe('added')
    expect(compareParagraphs(['x'], [])[0].kind).toBe('removed')
  })
})

it('Docs Compare parses off the UI thread and drops a result for a replaced document', async () => {
  const { parseDocxOffThread } = await import('../src/renderer/parse-off-thread')
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Saved</w:t></w:r></w:p>' })
  const parsed = await parseDocx(bytes)
  const editor = { getJSON: () => ({ type: 'doc', content: [] }), isDestroyed: false }
  const ctx = {
    pickComparisonFile: async () => ({ name: 'original.docx', bytes }),
    doc: { parsed },
    editor,
    setCompareResult: vi.fn(),
    setStatus: vi.fn(),
  } as unknown as ReviewContext
  offThread.before = () => noteDocumentSwapped(editor as never)
  await compareWithFile(ctx)
  expect(parseDocxOffThread).toHaveBeenCalled()
  expect(ctx.setCompareResult).not.toHaveBeenCalled()
  expect(ctx.setStatus).not.toHaveBeenCalled()
})

it('Docs Compare cancellation and picker failures preserve the document', async () => {
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Original</w:t></w:r></w:p>' })
  const parsed = await parseDocx(bytes)
  const ctx = {
    editor: null,
    doc: { parsed },
    pickComparisonFile: vi.fn(async () => null),
    setCompareResult: vi.fn(),
    setStatus: vi.fn(),
  } as unknown as ReviewContext
  await compareWithFile(ctx)
  expect(ctx.setCompareResult).not.toHaveBeenCalled()
  expect(ctx.setStatus).not.toHaveBeenCalled()
  ctx.pickComparisonFile = async () => {
    throw new Error('Picker unavailable')
  }
  await compareWithFile(ctx)
  expect(ctx.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('Picker unavailable'))
  expect(ctx.setCompareResult).not.toHaveBeenCalled()
  expect(blockTexts(parsed.blocks)).toEqual(['Original'])
})
