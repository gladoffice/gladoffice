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
import type { Node as PmNodeType } from '@tiptap/pm/model'
import { unzipSync } from 'fflate'
import {
  decodeEntities,
  decodeSymbolText,
  parseDocx,
  readSections,
  saveDocx,
  scanBody,
} from '@gladoffice/docx-engine'
import {
  blocksToPmDoc,
  pmDocOptions,
  pmDocToSavePlan,
  type PmNode,
} from '@gladoffice/docs-core/editor/convert'
import { TABLE_TRAILING_SKIP, editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { docWeight, openTierFor } from '../src/renderer/large-document'
import {
  CorpusTimeout,
  corpusDirs,
  corpusFiles,
  failureClass,
  malformedParts,
  noteProgress,
  stackTop,
  packageProblems,
  referencedParts,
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
const decoder = new TextDecoder()

type Entries = Record<string, Uint8Array>

/**
 * Text of every w:t, w:tab and break, in order; mc:Fallback duplicates are left out. Text
 * boxes are compared apart, as a sorted list: a regenerated paragraph may write its
 * floating drawings after its text.
 */
function partText(xml: string, deleted = false): string {
  if (deleted && !xml.includes('<w:delText')) return ''
  const body = xml.replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '')
  // xml:space="preserve" on the part's root covers every w:t without its own
  const preserve = /^(?:<\?[^>]*\?>\s*)?<[^>]*\bxml:space="preserve"/.test(body)
  const boxes: string[] = []
  const outside = body.replace(/<w:txbxContent\b[\s\S]*?<\/w:txbxContent>/g, (box) => {
    boxes.push(runText(box, preserve, deleted))
    return ''
  })
  return [runText(outside, preserve, deleted), ...boxes.sort()].join('\u0000')
}

/**
 * The text Word shows: a newline inside w:t is a space and, without xml:space="preserve"
 * in scope, the leading and trailing white space of a w:t is dropped and a tab is a space
 * (Word and LibreOffice; the parser's wtText does the same).
 */
function runText(xml: string, preserveAll: boolean, deleted: boolean): string {
  let out = ''
  let font = ''
  for (const m of xml.matchAll(
    /<w:(t|delText)(\s[^>]*)?>([^<]*)<\/w:\1>|<w:tab\s*\/>|<w:(?:br|cr)\b[^>]*\/>|<w:r(?:\s[^>]*)?>|<w:rFonts\b[^>]*>/g,
  )) {
    if (m[0].startsWith('<w:rFonts')) {
      font = /\bw:ascii="([^"]+)"/.exec(m[0])?.[1] ?? ''
      continue
    }
    if (/^<w:r[\s>]/.test(m[0])) {
      font = ''
      continue
    }
    if (m[3] === undefined) {
      if (deleted) continue
      out += m[0].startsWith('<w:tab') ? '\t' : '\n'
      continue
    }
    if ((m[1] === 'delText') !== deleted) continue
    const own = /\bxml:space="([^"]*)"/.exec(m[2] ?? '')?.[1]
    const raw = decodeEntities(m[3])
    const text = ((font && decodeSymbolText(font, raw, { textGlyphsOnly: true })) || raw).replace(
      /\r\n?|\n/g,
      ' ',
    )
    out +=
      (own ?? (preserveAll ? 'preserve' : '')) === 'preserve'
        ? text
        : text.replace(/^[ \t]+|[ \t]+$/g, '').replace(/\t/g, ' ')
  }
  return out
}

interface Shape {
  paragraphs: number
  tables: number
  drawings: number
}

function shapeOf(xml: string): Shape {
  const body = xml.replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '')
  const count = (re: RegExp) => body.match(re)?.length ?? 0
  return {
    paragraphs: count(/<w:p[\s>/]/g),
    tables: count(/<w:tbl[\s>]/g),
    // A VML picture container with no children draws nothing.
    drawings:
      count(/<w:drawing[\s>]/g) +
      (body.replace(/<w:pict\b[^>]*\/>|<w:pict\b[^>]*>\s*<\/w:pict>/g, '').match(/<w:pict[\s>]/g)
        ?.length ?? 0) +
      count(/<w:object[\s>]/g),
  }
}

/** The main document part the package's root relationships name (Word allows any name). */
function mainPart(entries: Entries): string {
  const rels = entries['_rels/.rels'] ? decoder.decode(entries['_rels/.rels']) : ''
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    if (!/Type="[^"]*\/officeDocument"/.test(m[0])) continue
    const target = /Target="([^"]+)"/.exec(m[0])?.[1]
    if (target) return target.replace(/^\//, '')
  }
  return 'word/document.xml'
}

const SIDE_PART = /^word\/(header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/

/** Problems of `saved` against `original`, where `marker` was typed once into the body. */
function compare(original: Entries, saved: Entries, marker: string, inDeletion = false): string[] {
  const problems: string[] = []
  // an orphan part (nothing uses a relationship to it) may be cleaned up
  const missing = Object.keys(original).filter((name) => !name.endsWith('/') && !(name in saved))
  if (missing.length) {
    const used = referencedParts(original)
    for (const name of missing) if (used.has(name)) problems.push(`part lost: ${name}`)
  }
  const main = mainPart(original)
  const was = decoder.decode(original[main]!)
  const now = decoder.decode(saved[main] ?? new Uint8Array())
  const text = partText(now)
  const deleted = partText(now, true)
  const markers = marker ? (inDeletion ? deleted : text).split(marker).length - 1 : 0
  if (markers !== (marker ? 1 : 0)) problems.push(`marker found ${markers} times`)
  if ((inDeletion ? text : text.replace(marker, '')) !== partText(was))
    problems.push('body text changed')
  if ((inDeletion ? deleted.replace(marker, '') : deleted) !== partText(was, true))
    problems.push('deleted text changed')
  const a = shapeOf(was)
  const b = shapeOf(now)
  for (const key of ['paragraphs', 'tables', 'drawings'] as const)
    if (a[key] !== b[key]) {
      // The editor seeds an empty Word body with one paragraph so there is a place to type.
      if (key === 'paragraphs' && !marker && a.paragraphs === 0 && b.paragraphs === 1) {
        const before = scanBody(was).elements.filter((el) => el.name !== 'w:sectPr')
        const after = scanBody(now).elements.filter((el) => el.name !== 'w:sectPr')
        if (
          !before.length &&
          after.length === 1 &&
          /^<w:p(?:\s[^>]*)?(?:\/>|>\s*<\/w:p>)$/.test(now.slice(after[0].start, after[0].end))
        )
          continue
      }
      problems.push(`${key} ${a[key]} → ${b[key]}`)
    }
  for (const name of Object.keys(original)) {
    if (!SIDE_PART.test(name) || !saved[name]) continue
    if (partText(decoder.decode(original[name]!)) !== partText(decoder.decode(saved[name]!)))
      problems.push(`text changed: ${name.replace(/\d+/, 'N')}`)
  }
  const changed: Record<string, Uint8Array> = {}
  for (const [name, bytes] of Object.entries(saved)) {
    if (!/\.(xml|rels)$/i.test(name)) continue
    const before = original[name]
    if (before && before.length === bytes.length && before.every((v, i) => v === bytes[i])) continue
    changed[name] = bytes
  }
  // a part the original already had malformed is not the save's doing
  const bad = malformedParts(changed)
  const wasBad = new Set(
    malformedParts(
      Object.fromEntries(bad.filter((n) => original[n]).map((n) => [n, original[n]!])),
    ),
  )
  for (const name of bad) if (!wasBad.has(name)) problems.push(`malformed: ${name}`)
  const touched = new Set(Object.keys(changed))
  const old = new Set(packageProblems(original, touched))
  for (const p of packageProblems(saved, touched)) if (!old.has(p)) problems.push(p)
  return problems
}

function textOf(doc: PmNodeType): string {
  const paragraphs: string[] = []
  doc.descendants((node) => {
    if (node.isTextblock) paragraphs.push(node.textBetween(0, node.content.size, '', ''))
    else if (node.type.name === 'docProtected') paragraphs.push(node.attrs.previewText ?? '')
    else return true
    return false
  })
  return paragraphs.join('\n')
}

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
