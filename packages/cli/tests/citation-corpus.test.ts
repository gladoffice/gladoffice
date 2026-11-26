// SPDX-License-Identifier: Apache-2.0
// Opt-in sweep of real Word files with reference-manager citations (Zotero, EndNote,
// Mendeley, Citavi), skipped unless CORPUS_DIRS is set (tools/corpus/corpus.mjs; the
// report goes to CORPUS_REPORT). Acceptance: `citation corpus keeps every plugin field`
// (docs/spec/docs-citation-fields.md). Each file with a citation field goes through:
//   a  open: every citation's cached result is visible, in order
//   b  docx save, unedited: every field code and result and the plugin's custom
//      properties are unchanged
//   c  .gladdoc there and back, and the CLI: docs read shows the citations, docs apply
//      (a findReplace outside, then inside a citation) keeps every field code
//   d  typing in a paragraph that holds a citation, outside the field: all fields unchanged
//   e  typing inside a citation's visible text: the field code is unchanged, the result
//      holds the typed text
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Editor } from '@tiptap/core'
import type { Node as PmNodeType } from '@tiptap/pm/model'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { parseDocx, readSections, saveDocx } from '@gladoffice/docx-engine'
import {
  blocksToPmDoc,
  pmDocOptions,
  pmDocToSavePlan,
  type PmNode,
} from '@gladoffice/docs-core/editor/convert'
import { TABLE_TRAILING_SKIP, editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { docxToGladdoc, gladdocToDocx, unpackGladdoc } from '@gladoffice/gladdoc'
import {
  corpusDirs,
  corpusFiles,
  noteProgress,
  withTimeout,
  writeReport,
} from '../../../tools/corpus/corpus.mjs'
import {
  CITATION_INSTR_RE,
  citationFields,
  citationKind,
  citationParts,
  pluginProperties,
} from '../../../tools/corpus/citation-fields.mjs'
import { ensureDom } from '../src/dom'
import { run, tempDir } from './helpers'

vi.mock('@gladoffice/docx-engine/metafile', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  metafileToDataUrl: async () =>
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
}))

const MARKER = 'QZXV'
type Entries = Record<string, Uint8Array>
interface Field {
  instr: string
  code: string
  result: string
}
type Fields = Record<string, Field[]>

const norm = (s: string) => s.replace(/\s+/g, ' ').trim()

function fieldsOf(entries: Entries): Fields {
  const out: Fields = {}
  for (const part of citationParts(entries)) {
    const list = citationFields(strFromU8(entries[part]!))
    if (list.length) out[part] = list
  }
  return out
}

const propsOf = (entries: Entries) =>
  entries['docProps/custom.xml'] ? pluginProperties(strFromU8(entries['docProps/custom.xml'])) : {}

/** differences of `now` against `was`; `edited` is the result that may hold the marker */
function fieldProblems(was: Fields, now: Fields, edited?: { part: string; index: number }): string[] {
  const problems: string[] = []
  for (const part of new Set([...Object.keys(was), ...Object.keys(now)])) {
    const a = was[part] ?? []
    const b = now[part] ?? []
    if (a.length !== b.length) {
      problems.push(`${part}: ${a.length} → ${b.length} fields`)
      continue
    }
    a.forEach((f, i) => {
      const g = b[i]!
      const kind = citationKind(f.instr)
      if (g.instr !== f.instr) problems.push(`${part}: ${kind} instruction changed`)
      else if (g.code !== f.code) problems.push(`${part}: ${kind} field code changed`)
      const isEdited = edited?.part === part && edited.index === i
      if (isEdited) {
        if (g.result.replace(MARKER, '') !== f.result || !g.result.includes(MARKER))
          problems.push(`${part}: ${kind} edited result lost the typed text`)
      } else if (g.result !== f.result) problems.push(`${part}: ${kind} result changed`)
    })
  }
  return problems
}

function propProblems(was: Entries, now: Entries): string[] {
  return JSON.stringify(propsOf(was)) === JSON.stringify(propsOf(now))
    ? []
    : ['plugin custom properties changed']
}

const CITE_MARK = (node: PmNodeType) =>
  node.marks.find(
    (m) => m.type.name === 'instrField' && CITATION_INSTR_RE.test(String(m.attrs.instr ?? '')),
  )

/** the text shown for the body: editable text, and the result of protected field paragraphs */
function visibleText(doc: PmNodeType, parsed: Awaited<ReturnType<typeof parseDocx>>): string {
  const byIndex = new Map(parsed.blocks.map((b) => [b.docxIndex, b]))
  let out = ''
  doc.descendants((node) => {
    if (node.isText) out += node.text
    else if (node.type.name === 'docProtected') {
      const block = byIndex.get(node.attrs.docxIndex)
      const shown = block?.fieldDisplay
      if (shown?.kind === 'text') out += shown.left ?? ''
      else if (shown?.kind === 'tocLine') out += `${shown.left ?? ''}${shown.right ?? ''}`
      out += ' '
      return false
    } else if (node.isBlock) out += ' '
    return true
  })
  return norm(out)
}

/** the protected blocks' visible text of a note part is not checked; note text is compared at save */
function displayProblems(original: Fields, shown: string): string[] {
  const problems: string[] = []
  let at = 0
  for (const field of original['word/document.xml'] ?? []) {
    const want = norm(field.result)
    if (!want) continue
    const found = shown.indexOf(want, at)
    if (found < 0) {
      problems.push(`${citationKind(field.instr)} result not shown`)
      continue
    }
    at = found + want.length
  }
  return problems
}

interface Outcome {
  file: string
  kinds: Record<string, number>
  a: string[]
  b: string[]
  c: string[]
  d: string[] | 'n/a'
  e: string[] | 'n/a'
  protectedCitations: number
  editableCitations: number
}

function openEditor(parsed: Awaited<ReturnType<typeof parseDocx>>): Editor {
  const editor = new Editor({ element: document.createElement('div'), extensions: editorExtensions })
  editor.storage.listNumbering.styles = parsed.styles
  editor.storage.listNumbering.docDefaults = parsed.docDefaults
  editor.storage.listNumbering.defs = parsed.numbering
  editor
    .chain()
    .setMeta(TABLE_TRAILING_SKIP, true)
    .setContent(blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)) as never)
    .run()
  return editor
}

async function save(editor: Editor, parsed: Awaited<ReturnType<typeof parseDocx>>) {
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
  return saveDocx(parsed, plan.saveBlocks)
}

/** position of the n-th citation text node and its field index in the body */
function citationNodes(doc: PmNodeType): Array<{ pos: number; node: PmNodeType; para: number }> {
  const out: Array<{ pos: number; node: PmNodeType; para: number }> = []
  let para = -1
  doc.descendants((node, pos) => {
    if (node.isTextblock) para = pos
    if (node.isText && CITE_MARK(node)) out.push({ pos, node, para })
    return true
  })
  return out
}

/** which body field (by order) holds the text at `pos`: fields before it, counted by instrField id */
function fieldIndexAt(doc: PmNodeType, pos: number): number {
  let index = -1
  let last: unknown = null
  doc.nodesBetween(0, pos + 1, (node, at) => {
    if (!node.isText) return true
    const mark = CITE_MARK(node)
    if (!mark) {
      last = null
      return true
    }
    const key = mark.attrs.fieldId ?? mark
    if (at <= pos && key !== last) index++
    last = key
    return true
  })
  return index
}

async function cliChecks(file: string, original: Entries, was: Fields): Promise<string[]> {
  const problems: string[] = []
  const dir = tempDir()
  const copy = join(dir, 'in.docx')
  copyFileSync(file, copy)
  const read = await run(['docs', 'read', copy, '--full', '--fields', '--json'])
  if (read.code !== 0) return [`cli read failed: ${read.stderr.slice(0, 80)}`]
  const fields = (read.json().detail.fields ?? []) as Array<{ instr?: string; result?: string }>
  const listed = fields.filter((f) => /ADDIN\s/i.test(f.instr ?? '')).length
  const body = (was['word/document.xml'] ?? []).length
  if (listed < body) problems.push(`cli read lists ${listed} of ${body} citations`)
  // findReplace on a word outside every citation, then on one inside a citation
  const text = strFromU8(original['word/document.xml']!)
  const plain = norm(
    [...text.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(' '),
  )
  const results = (was['word/document.xml'] ?? []).map((f) => f.result).join(' ')
  const words = [...new Set(plain.match(/\b[A-Za-z]{7,}\b/g) ?? [])]
  const once = (w: string) => plain.split(w).length === 2
  const outside = words.find((w) => once(w) && !results.includes(w))
  const inside = words.find((w) => once(w) && results.includes(w))
  const apply = async (find: string, target: string) => {
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'findReplace', find, replace: `${find}${MARKER}` }]))
    const r = await run(['docs', 'apply', target, '--ops', ops, '--json'])
    return r
  }
  if (outside) {
    const r = await apply(outside, copy)
    if (r.code !== 0) problems.push(`cli apply outside failed: ${r.stderr.slice(0, 120)}`)
    else {
      const saved = unzipSync(new Uint8Array(readFileSync(copy)))
      problems.push(...fieldProblems(was, fieldsOf(saved)).map((p) => `cli d: ${p}`))
      problems.push(...propProblems(original, saved).map((p) => `cli d: ${p}`))
    }
  }
  if (inside) {
    copyFileSync(file, copy)
    const r = await apply(inside, copy)
    const saved = unzipSync(new Uint8Array(readFileSync(copy)))
    const now = fieldsOf(saved)
    if (r.code !== 0) problems.push(`cli apply inside failed: ${r.stderr.slice(0, 120)}`)
    else {
      const index = (was['word/document.xml'] ?? []).findIndex((f) => f.result.includes(inside))
      const edited = now['word/document.xml']?.[index]
      // a protected paragraph is left as it was: the op finds nothing to replace there
      if (edited && edited.result !== was['word/document.xml']![index]!.result)
        problems.push(
          ...fieldProblems(was, now, { part: 'word/document.xml', index }).map((p) => `cli e: ${p}`),
        )
      else problems.push(...fieldProblems(was, now).map((p) => `cli e: ${p}`))
    }
  }
  // the same edit on a .gladdoc
  const glad = join(dir, 'in.gladdoc')
  const conv = await run(['convert', file, glad, '--json'])
  if (conv.code !== 0) return [...problems, 'cli convert to gladdoc failed']
  if (outside) {
    const r = await apply(outside, glad)
    if (r.code !== 0) problems.push(`cli apply on gladdoc failed: ${r.stderr.slice(0, 120)}`)
    else {
      const back = unzipSync(gladdocToDocx(unpackGladdoc(new Uint8Array(readFileSync(glad)))))
      problems.push(...fieldProblems(was, fieldsOf(back)).map((p) => `cli gladdoc d: ${p}`))
      problems.push(...propProblems(original, back).map((p) => `cli gladdoc d: ${p}`))
    }
  }
  return problems
}

async function check(file: string): Promise<Outcome> {
  const bytes = new Uint8Array(readFileSync(file))
  const original = unzipSync(bytes)
  const was = fieldsOf(original)
  const kinds: Record<string, number> = {}
  for (const list of Object.values(was))
    for (const f of list) kinds[citationKind(f.instr)] = (kinds[citationKind(f.instr)] ?? 0) + 1
  const parsed = await parseDocx(bytes)
  const editor = openEditor(parsed)
  try {
    const nodes = citationNodes(editor.state.doc)
    const editable = new Set(nodes.map((n) => fieldIndexAt(editor.state.doc, n.pos))).size
    const a = displayProblems(was, visibleText(editor.state.doc, parsed))
    const unedited = unzipSync(await save(editor, parsed))
    const b = [...fieldProblems(was, fieldsOf(unedited)), ...propProblems(original, unedited)]
    // c: .gladdoc there and back
    const c: string[] = []
    try {
      const back = unzipSync(gladdocToDocx(docxToGladdoc(bytes)))
      c.push(...fieldProblems(was, fieldsOf(back)).map((p) => `gladdoc: ${p}`))
      c.push(...propProblems(original, back).map((p) => `gladdoc: ${p}`))
    } catch (error) {
      c.push(`gladdoc: ${(error as Error).message.slice(0, 80)}`)
    }
    c.push(...(await cliChecks(file, original, was)))
    let d: Outcome['d'] = 'n/a'
    let e: Outcome['e'] = 'n/a'
    const first = nodes[0]
    if (first) {
      // d: plain text typed at the start of the paragraph that holds the first citation
      const start = editor.state.tr.insert(first.para + 1, editor.schema.text(MARKER))
      const before = editor.state
      editor.view.dispatch(start)
      const saved = unzipSync(await save(editor, parsed))
      d = [...fieldProblems(was, fieldsOf(saved)), ...propProblems(original, saved)]
      editor.view.updateState(before)
      // e: typed inside the first citation's visible text, with its marks (as typing does)
      const inside = first.pos + Math.max(1, Math.floor(first.node.nodeSize / 2))
      const index = fieldIndexAt(editor.state.doc, first.pos)
      editor.view.dispatch(
        editor.state.tr.insert(inside, editor.schema.text(MARKER, first.node.marks)),
      )
      const typed = unzipSync(await save(editor, parsed))
      e = [
        ...fieldProblems(was, fieldsOf(typed), { part: 'word/document.xml', index }),
        ...propProblems(original, typed),
      ]
    }
    const total = (was['word/document.xml'] ?? []).length
    return {
      file,
      kinds,
      a,
      b,
      c,
      d,
      e,
      editableCitations: editable,
      protectedCitations: total - editable,
    }
  } finally {
    editor.destroy()
  }
}

function hasCitations(file: string): boolean {
  try {
    const entries = unzipSync(new Uint8Array(readFileSync(file)))
    return Object.keys(fieldsOf(entries)).length > 0 || Object.keys(propsOf(entries)).length > 0
  } catch {
    return false
  }
}

const files = corpusDirs.length
  ? corpusFiles(/\.(docx|docm|dotx|dotm)$/i).filter(hasCitations)
  : []

describe.skipIf(!corpusDirs.length)('citation corpus', () => {
  it('citation corpus keeps every plugin field', { timeout: 0 }, async () => {
    await ensureDom()
    const outcomes: Outcome[] = []
    const crashes: Array<{ file: string; error: string }> = []
    for (const file of files) {
      noteProgress(file)
      try {
        outcomes.push(await withTimeout(check(file), 900_000))
      } catch (error) {
        crashes.push({ file, error: String((error as Error).message ?? error).slice(0, 200) })
      }
    }
    const failed = (o: Outcome) =>
      [o.a, o.b, o.c, o.d, o.e].some((list) => Array.isArray(list) && list.length > 0)
    writeReport({ format: 'docx citations', files: files.length, outcomes, crashes })
    expect.soft(crashes).toEqual([])
    expect.soft(outcomes.filter(failed).map((o) => o.file)).toEqual([])
  })
})
