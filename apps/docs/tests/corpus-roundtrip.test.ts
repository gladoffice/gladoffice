// SPDX-License-Identifier: Apache-2.0
// Opt-in round trip over local Word files (skipped unless CORPUS_DIRS is set; see
// tools/corpus/corpus.mjs for CORPUS_LIMIT, CORPUS_REPORT and CORPUS_PROGRESS). Each
// .docx/.docm/.dotx/.dotm goes the browser's way: parseDocx, blocksToPmDoc into a
// Tiptap editor, pmDocToSavePlan, saveDocx. Saved once unedited and once after typing
// a marker at the start of the first text paragraph; each result must reopen, keep
// every package part, the body text, paragraph, table and drawing counts and the
// header, footer, note and comment text, stay well-formed and add no dangling
// relationship. The report counts files per outcome and groups the problems.
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import type { Node as PmNodeType } from '@tiptap/pm/model'
import { unzipSync } from 'fflate'
import { parseDocx, readSections, saveDocx } from '@gladoffice/docx-engine'
import {
  blocksToPmDoc,
  pmDocOptions,
  pmDocToSavePlan,
  type PmNode,
} from '@gladoffice/docs-core/editor/convert'
import { TABLE_TRAILING_SKIP, editorExtensions } from '@gladoffice/docs-core/editor/extensions'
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
vi.mock('../../../packages/docx-engine/src/metafile', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  metafileToDataUrl: async () =>
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
}))

const MARKER = 'QZXV'
const decoder = new TextDecoder()

type Entries = Record<string, Uint8Array>

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
}

/**
 * Text of every w:t, w:tab and break, in order; mc:Fallback duplicates are left out. Text
 * boxes are compared apart, as a sorted list: a regenerated paragraph may write its
 * floating drawings after its text.
 */
function partText(xml: string): string {
  const body = xml.replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '')
  // xml:space="preserve" on the part's root covers every w:t without its own
  const preserve = /^(?:<\?[^>]*\?>\s*)?<[^>]*\bxml:space="preserve"/.test(body)
  const boxes: string[] = []
  const outside = body.replace(/<w:txbxContent\b[\s\S]*?<\/w:txbxContent>/g, (box) => {
    boxes.push(runText(box, preserve))
    return ''
  })
  return [runText(outside, preserve), ...boxes.sort()].join('\u0000')
}

/**
 * The text Word shows: a newline inside w:t is a space and, without xml:space="preserve"
 * in scope, the leading and trailing white space of a w:t is dropped and a tab is a space
 * (Word and LibreOffice; the parser's wtText does the same).
 */
function runText(xml: string, preserveAll: boolean): string {
  let out = ''
  for (const m of xml.matchAll(
    /<w:t(\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\s*\/>|<w:(?:br|cr)\b[^>]*\/>/g,
  )) {
    if (m[2] === undefined) {
      out += m[0].startsWith('<w:tab') ? '\t' : '\n'
      continue
    }
    const own = /\bxml:space="([^"]*)"/.exec(m[1] ?? '')?.[1]
    const text = decodeXml(m[2]).replace(/\r\n?|\n/g, ' ')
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
    drawings: count(/<w:drawing[\s>]/g) + count(/<w:pict[\s>]/g) + count(/<w:object[\s>]/g),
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
function compare(original: Entries, saved: Entries, marker: string): string[] {
  const problems: string[] = []
  // an orphan part (nothing uses a relationship to it) may be cleaned up
  const used = referencedParts(original)
  for (const name of Object.keys(original))
    if (!name.endsWith('/') && !(name in saved) && used.has(name))
      problems.push(`part lost: ${name}`)
  const main = mainPart(original)
  const was = decoder.decode(original[main]!)
  const now = decoder.decode(saved[main] ?? new Uint8Array())
  const text = partText(now)
  const markers = marker ? text.split(marker).length - 1 : 0
  if (markers !== (marker ? 1 : 0)) problems.push(`marker found ${markers} times`)
  if (text.replace(marker, '') !== partText(was)) problems.push('body text changed')
  const a = shapeOf(was)
  const b = shapeOf(now)
  for (const key of ['paragraphs', 'tables', 'drawings'] as const)
    if (a[key] !== b[key]) problems.push(`${key} ${a[key]} → ${b[key]}`)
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
  return doc.textBetween(0, doc.content.size, '\n', '')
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

async function roundTrip(file: string): Promise<Outcome> {
  const bytes = new Uint8Array(readFileSync(file))
  const original = unzipSync(bytes)
  const parsed = await parseDocx(bytes)
  const tier = openTierFor(docWeight(parsed.blocks))
  const editor = new Editor({
    element: document.createElement('div'),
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
    const save = async (expected: string, marker: string) => {
      const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
      if (!marker) regenerated = plan.changedCount
      const saved = await saveDocx(parsed, plan.saveBlocks)
      const problems = compare(original, unzipSync(saved), marker)
      let reopened: Awaited<ReturnType<typeof parseDocx>>
      try {
        reopened = await parseDocx(saved)
      } catch (error) {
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
    const edited = await save(textOf(editor.state.doc), MARKER)
    return { file, tier, unchanged, edited, regenerated }
  } finally {
    editor.destroy()
  }
}

const files = corpusDirs.length ? corpusFiles(/\.(docx|docm|dotx|dotm)$/i) : []

describe.skipIf(!corpusDirs.length)('docx corpus', () => {
  it('docx corpus round-trips', { timeout: 0 }, async () => {
    const outcomes: Outcome[] = []
    const crashes: Array<{ file: string; error: string; at?: string }> = []
    const hangs: string[] = []
    for (const file of files) {
      noteProgress(file)
      try {
        outcomes.push(await withTimeout(roundTrip(file), 120_000))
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
