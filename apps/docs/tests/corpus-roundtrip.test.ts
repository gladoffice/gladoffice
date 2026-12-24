// SPDX-License-Identifier: Apache-2.0
// Opt-in round trip over local Word files (skipped unless CORPUS_DIRS is set; see
// tools/corpus/corpus.mjs for CORPUS_LIMIT, CORPUS_REPORT and CORPUS_PROGRESS). Each
// .docx/.docm/.dotx/.dotm goes the browser's way: parseDocx, blocksToPmDoc into a
// Tiptap editor, pmDocToSavePlan, saveDocx. Saved once unedited and once after typing
// a marker at the start of the first paragraph with text; each result must reopen, keep
// every package part, the body text, paragraph, table and drawing counts and the
// header, footer, note and comment text, stay well-formed and add no dangling
// relationship. The report counts files per outcome and groups the problems.
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { unzipSync } from 'fflate'
import { parseDocx, readSections, saveDocx } from '@gladoffice/docx-engine'
import {
  blocksToPmDoc,
  pmDocOptions,
  pmDocToSavePlan,
  type PmNode,
} from '@gladoffice/docs-core/editor/convert'
import { TABLE_TRAILING_SKIP, editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { docWeight, openTierFor } from '../src/renderer/large-document'
import { compare, partText, shapeOf, textOf } from './helpers/corpus-compare'
import {
  CorpusTimeout,
  corpusDirs,
  corpusFiles,
  failureClass,
  noteProgress,
  stackTop,
  tally,
  withTimeout,
  writeReport,
} from '../../../tools/corpus/corpus.mjs'

// jsdom has no canvas, so EMF and WMF pictures would fail to convert and parse would leave
// them out, unlike the browser; any picture stands in for the converted one
vi.mock('@gladoffice/docx-engine/metafile', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  metafileToDataUrl: async () =>
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
}))

const MARKER = 'QZXV'
// A sweep performs three opens and two saves. Time each file operation on its own.
const OPERATION_TIMEOUT = 120_000
interface Outcome {
  file: string
  tier: string
  unchanged: string[]
  edited: string[]
  /** the marker could not be placed: no paragraph with text */
  noEdit?: boolean
  /** blocks an unedited save regenerated (each risks what the model does not hold) */
  regenerated: number
}

async function roundTrip(file: string, bytes: Uint8Array): Promise<Outcome> {
  const original = unzipSync(bytes)
  const parsed = await withTimeout(parseDocx(bytes), OPERATION_TIMEOUT)
  const tier = openTierFor(docWeight(parsed.blocks))
  const editor = new Editor({
    // Large files use the same Tiptap document and transactions without laying out every cell in jsdom.
    element: tier === 'normal' ? document.createElement('div') : null,
    extensions: editorExtensions,
  })
  try {
    editor.storage.listNumbering.styles = parsed.styles
    editor.storage.listNumbering.docDefaults = parsed.docDefaults
    editor.storage.listNumbering.defs = parsed.numbering
    // as the app opens a file: a body that ends with a table gets no paragraph after it
    editor
      .chain()
      .setMeta(TABLE_TRAILING_SKIP, true)
      .setContent(blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)) as never)
      .run()
    let regenerated = 0
    const save = async (expected: string, marker: string, inDeletion = false) => {
      const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
      if (!marker) regenerated = plan.changedCount
      const saved = await withTimeout(saveDocx(parsed, plan.saveBlocks), OPERATION_TIMEOUT)
      const problems =
        !marker && saved === bytes ? [] : compare(original, unzipSync(saved), marker, inDeletion)
      let reopened: Awaited<ReturnType<typeof parseDocx>>
      try {
        reopened = await withTimeout(parseDocx(saved), OPERATION_TIMEOUT)
      } catch (error) {
        if (error instanceof CorpusTimeout) throw error
        problems.push(`does not reopen: ${(error as Error).message}`)
        return problems
      }
      const pm = editor.schema.nodeFromJSON(
        blocksToPmDoc(reopened.blocks, readSections(reopened), pmDocOptions(reopened)),
      )
      if (textOf(pm) !== expected) problems.push('reopened editor text differs')
      return problems
    }
    const unchanged = await save(textOf(editor.state.doc), '')
    let target = -1
    editor.state.doc.descendants((node, pos) => {
      if (target >= 0) return false
      if (node.isTextblock && node.textContent.trim()) {
        target = pos + 1
        return false
      }
      return true
    })
    if (target < 0) return { file, tier, unchanged, edited: [], noEdit: true, regenerated }
    editor.view.dispatch(editor.state.tr.insertText(MARKER, target))
    const at = editor.state.doc.resolve(target)
    let inDeletion = !!at.nodeAfter?.marks.some((mark) => mark.type.name === 'del')
    for (let depth = at.depth; depth > 0 && !inDeletion; depth--)
      inDeletion = at.node(depth).attrs.blockRevision?.kind === 'del'
    const edited = await save(textOf(editor.state.doc), MARKER, inDeletion)
    return { file, tier, unchanged, edited, regenerated }
  } finally {
    editor.destroy()
  }
}

it('the corpus edits deleted text and preserves an orphan field separator’s empty paragraph', async () => {
  const change = 'w:id="1" w:author="Reviewer"'
  const bytes = await buildDocx({
    bodyXml:
      `<w:p><w:pPr><w:rPr><w:del ${change}/></w:rPr></w:pPr><w:del ${change}><w:r><w:delText>Deleted</w:delText></w:r></w:del></w:p>` +
      '<w:p><w:r><w:fldChar w:fldCharType="separate"/></w:r></w:p><w:p><w:r><w:t>Live</w:t></w:r></w:p>',
  })
  const outcome = await roundTrip('revisions.docx', bytes)
  const textPart = (tag: string, text: string) => ({
    'word/document.xml': new TextEncoder().encode(
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:${tag}>${text}</w:${tag}></w:r></w:p></w:body></w:document>`,
    ),
  })
  // Moving the same characters across the revision boundary is still data loss.
  expect(compare(textPart('delText', 'Deleted'), textPart('t', 'Deleted'), '')).toContain(
    'deleted text changed',
  )
  expect(outcome.noEdit).toBeUndefined()
  expect(outcome.unchanged).toEqual([])
  expect(outcome.edited).toEqual([])
})

it('the corpus counts a deleted tab or break as deleted, so a save that makes it live fails', async () => {
  const deleted =
    '<w:p><w:r><w:t>a</w:t></w:r><w:del w:id="1" w:author="A"><w:r><w:tab/><w:br/></w:r></w:del></w:p>'
  const live = '<w:p><w:r><w:t>a</w:t></w:r><w:r><w:tab/><w:br/></w:r></w:p>'
  expect(partText(deleted)).toBe('a')
  expect(partText(deleted, true)).toBe('\t\n')
  const [original, dropped] = await Promise.all(
    [deleted, live].map(async (bodyXml) => buildDocx({ bodyXml })),
  )
  expect(compare(unzipSync(original!), unzipSync(dropped!), '')).toContain('deleted text changed')
  // and Docs' own save keeps the deletion, unedited and after an edit in its paragraph
  const outcome = await roundTrip('deleted-tab.docx', original!)
  expect(outcome.unchanged).toEqual([])
  expect(outcome.edited).toEqual([])
})

it('the corpus distinguishes an empty typing paragraph from added body content', () => {
  const part = (body: string) => ({
    'word/document.xml': new TextEncoder().encode(
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`,
    ),
  })
  expect(compare(part(''), part('<w:p/>'), '')).toEqual([])
  expect(compare(part(''), part('<w:p><w:r><w:br/></w:r></w:p>'), '')).toContain('paragraphs 0 → 1')
  expect(compare(part('<w:tbl/>'), part('<w:tbl/><w:p/>'), '')).toContain('paragraphs 0 → 1')
  expect(compare(part(''), part('<w:p/><w:p/>'), '')).toContain('paragraphs 0 → 2')
})

it('the corpus counts drawings with content and compares symbol-font text by glyph', () => {
  const pict = '<w:pict><v:shape><v:imagedata r:id="rId3"/></v:shape></w:pict>'
  expect(shapeOf('<w:pict> </w:pict><w:pict />' + pict).drawings).toBe(1)
  expect(shapeOf('<w:object>' + pict + '</w:object>').drawings).toBe(2)
  expect(partText('<w:r><w:rPr><w:rFonts w:ascii="Wingdings 2"/></w:rPr><w:t></w:t></w:r>')).toBe(
    '☑',
  )
  expect(partText('<w:r><w:t></w:t></w:r>')).toBe('')
})

const files = corpusDirs.length ? corpusFiles(/\.(docx|docm|dotx|dotm)$/i) : []

describe.skipIf(!corpusDirs.length)('docx corpus', () => {
  it('docx corpus round-trips', { timeout: 0 }, async () => {
    const outcomes: Outcome[] = []
    const crashes: Array<{ file: string; error: string; at?: string }> = []
    const hangs: string[] = []
    for (const file of files) {
      noteProgress(file)
      try {
        outcomes.push(await roundTrip(file, new Uint8Array(readFileSync(file))))
      } catch (error) {
        if (error instanceof CorpusTimeout) hangs.push(file)
        else
          crashes.push({
            file,
            error: (error as Error).message ?? String(error),
            at: stackTop(error),
          })
      }
    }
    const lossy = (o: Outcome) => [...o.unchanged, ...o.edited]
    writeReport({
      format: 'docx',
      files: files.length,
      opened: outcomes.length,
      unchangedOk: outcomes.filter((o) => !o.unchanged.length).length,
      editedOk: outcomes.filter((o) => !o.noEdit && !o.edited.length).length,
      noEdit: outcomes.filter((o) => o.noEdit).length,
      regeneratedUnedited: outcomes.filter((o) => o.regenerated > 0).length,
      malformed: outcomes.filter((o) => lossy(o).some((p) => p.startsWith('malformed'))).length,
      danglingRels: outcomes.filter((o) =>
        lossy(o).some((p) => /^(missing target|unknown r:id|no content type)/.test(p)),
      ).length,
      tiers: tally(outcomes.map((o) => o.tier)),
      crashes: crashes.length,
      hangs,
      crashClasses: tally(crashes.map((c) => failureClass(c.error))),
      unchangedProblems: tally(outcomes.flatMap((o) => o.unchanged.map(failureClass))),
      editedProblems: tally(outcomes.flatMap((o) => o.edited.map(failureClass))),
      crashFiles: crashes,
      problemFiles: outcomes
        .filter((o) => lossy(o).length)
        .map((o) => ({ file: o.file, unchanged: o.unchanged, edited: o.edited })),
      regeneratedFiles: outcomes
        .filter((o) => o.regenerated > 0)
        .map((o) => `${o.file}: ${o.regenerated}`),
      noEditSample: outcomes
        .filter((o) => o.noEdit)
        .slice(0, 30)
        .map((o) => o.file),
    })
    expect(outcomes.length + crashes.length + hangs.length).toBe(files.length)
    expect.soft(crashes, 'Files that could not complete the round trip').toEqual([])
    expect.soft(hangs, 'Files that timed out').toEqual([])
    expect
      .soft(
        outcomes.filter((o) => lossy(o).length),
        'Files with unedited or edited round-trip differences',
      )
      .toEqual([])
  })
})
