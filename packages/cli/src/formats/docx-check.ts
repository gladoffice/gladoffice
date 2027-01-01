// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { strFromU8, unzipSync } from 'fflate'
import {
  PLUGIN_CITATION_FIELD_RE,
  readPageColor,
  type Block,
  type FieldDisplay,
} from '@gladoffice/docx-engine'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { exportedText, headingLevelOf } from '@gladoffice/docs-core/editor/headings'
import { documentLanguage } from '@gladoffice/templates/detect-lang'
import { excerpt, PLACEHOLDER, type IssueDraft } from '../check'
import {
  changesLeft,
  documentBlockIds,
  headerFooterState,
  listComments,
  listRevisions,
  type OpenDocument,
} from './docx'
import { blockFieldSpans, fieldSpanName, listFields } from './docx-access'

export const DOCS_CHECKS = [
  'field_not_evaluated',
  'broken_ref',
  'toc_stale',
  'content_inside_field',
  'missing_image',
  'chart_empty',
  'missing_alt_text',
  'empty_heading',
  'heading_skip',
  'fake_heading',
  'table_header',
  'low_contrast',
  'link_text',
  'no_language',
  'no_title',
  'unresolved_placeholder',
  'pending_revisions',
  'unresolved_comments',
  'plugin_citations',
] as const

const LIST_CAP = 20

interface PmBlock {
  index: number
  text: string
  /** its level, when it is a heading */
  level?: number
  /** a heading with a number of its style, which the text has not */
  numbered?: boolean
  docxIndex?: number
  field?: FieldDisplay
  brokenImage?: boolean
  chart?: { series: { values: (number | null)[] }[] }
}

export function checkDocument(doc: OpenDocument, info: DocInfo = {}): IssueDraft[] {
  const blocks = pmBlocks(doc)
  const issues: IssueDraft[] = []
  const blocksByDocx = new Map<number, number>()
  for (const b of blocks) if (b.docxIndex !== undefined) blocksByDocx.set(b.docxIndex, b.index)
  const parsed = doc.parsed.blocks as Block[]
  const at = (docxIndex: number) => blocksByDocx.get(docxIndex) ?? docxIndex

  checkFields(blocks, parsed, at, issues)
  checkRefs(parsed, at, issues)
  checkToc(blocks, issues)
  checkInsideFields(doc, issues)
  let present: ReadonlySet<string> | undefined
  for (const b of blocks) {
    if (b.brokenImage) {
      present ??= presentTargets(doc.parsed.internal.originalBytes)
      const xml = parsed.find((block) => block.docxIndex === b.docxIndex)?.originalXml
      // an EMF needs a browser to draw it here; Word shows it
      const ids = [...(xml ?? '').matchAll(/\br:(?:embed|link)="([^"]+)"/g)]
      if (ids.length && ids.every(([, id]) => present!.has(id!))) continue
      issues.push(
        issue(
          'missing_image',
          'error',
          b,
          'image part is missing from the package; the block shows nothing',
        ),
      )
    }
    if (b.chart && b.chart.series.every((s) => s.values.every((v) => v === null))) {
      issues.push(issue('chart_empty', 'warning', b, 'chart has no data in any series'))
    }
  }
  issues.push(...accessibility(doc, info))
  checkPlaceholders(doc, blocks, issues)
  const revisions = listRevisions(doc)
  if (revisions.length) {
    const kinds = new Map<string, number>()
    for (const r of revisions) kinds.set(r.kind, (kinds.get(r.kind) ?? 0) + 1)
    issues.push({
      code: 'pending_revisions',
      level: 'info',
      path: `block[${revisions[0]!.blockIndex}]`,
      blockIndex: revisions[0]!.blockIndex,
      message: `${revisions.length} tracked change(s) pending (${[...kinds].map(([k, n]) => `${k} ${n}`).join(', ')}); \`gladoffice docs read --revisions\` lists them`,
    })
  }
  const left = changesLeft(doc)
  if (left.length)
    issues.push({
      code: 'pending_revisions',
      level: 'info',
      path: 'document',
      message: `tracked changes stay in: ${left.join(', ')}; Word settles them, and \`gladoffice clean --remove revisions\` accepts every one`,
    })
  // a reply belongs to its thread, which is resolved or not as a whole
  const open = listComments(doc).filter((c) => !c.done && !c.parentId)
  if (open.length) {
    const first = open.find((c) => c.blockIndex !== undefined)
    issues.push({
      code: 'unresolved_comments',
      level: 'info',
      path: first?.blockIndex !== undefined ? `block[${first.blockIndex}]` : 'comments',
      ...(first?.blockIndex !== undefined ? { blockIndex: first.blockIndex } : {}),
      message: `${open.length} comment thread(s) unresolved; \`gladoffice docs read --comments\` lists them`,
    })
  }
  checkCitations(doc, issues)
  return issues
}

/** the Docs panel's own findings (docs/spec/document-accessibility.md, Part A) */
function accessibility(doc: OpenDocument, { title, language }: DocInfo): IssueDraft[] {
  const ids = documentBlockIds(doc)
  return doc.mods.accessibility
    .checkEditor(doc.editor, {
      title,
      languages: language,
      pageColor: readPageColor(doc.parsed),
      textLanguage: documentLanguage(exportedText(doc.editor.state.doc), '').lang,
    })
    .map(({ rule, message, text, block, picture, fix }) => {
      const id = block === undefined ? undefined : ids[block]
      // an id names one block; a fix for several keeps their numbers
      const several = ((fix?.target as { blockIndexes?: number[] })?.blockIndexes?.length ?? 0) > 1
      return {
        code: rule,
        level: rule === 'empty_heading' ? 'warning' : 'info',
        accessibility: true,
        path: block === undefined ? 'document' : `block[${block}]`,
        ...(block === undefined ? {} : { blockIndex: block }),
        ...(picture === undefined ? {} : { pictureIndex: picture }),
        ...(id ? { blockId: id } : {}),
        message,
        ...(text ? { context: excerpt(text, 80) } : {}),
        ...(fix ? { suggest: { ...fix, ...(id && !several ? { target: { id } } : {}) } } : {}),
      }
    })
}

const PLUGINS: Array<[RegExp, string]> = [
  [/ZOTERO_/i, 'Zotero'],
  [/EN\.(?:CITE|REFLIST)/i, 'EndNote'],
  [/Mendeley|CSL_CITATION/i, 'Mendeley'],
  [/CITAVI/i, 'Citavi'],
  [/PAPERS2_/i, 'Papers'],
  [/RW\.CITE/i, 'RefWorks'],
]

/**
 * Reference-manager citations are kept with their data, but only the plugin refreshes them
 * (docs/spec/docs-citation-fields.md): one note per document, counted per plugin. A
 * bibliography's paragraphs are one field.
 */
function checkCitations(doc: OpenDocument, issues: IssueDraft[]): void {
  const counts = new Map<string, number>()
  let first: number | undefined
  let prev: { instr: string; blockIndex: number } | undefined
  for (const f of listFields(doc)) {
    if (!PLUGIN_CITATION_FIELD_RE.test(f.instr)) {
      prev = undefined
      continue
    }
    const continued =
      prev?.instr === f.instr &&
      f.blockIndex === prev.blockIndex + 1 &&
      /BIBL|REFLIST|Bibliography/i.test(f.instr)
    prev = f
    if (continued) continue
    first ??= f.blockIndex
    const name = PLUGINS.find(([re]) => re.test(f.instr))?.[1] ?? 'a reference manager'
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  if (first === undefined) return
  const total = [...counts.values()].reduce((a, b) => a + b, 0)
  issues.push({
    code: 'plugin_citations',
    level: 'info',
    path: `block[${first}]`,
    blockIndex: first,
    message: `${total} citation or bibliography field(s) from ${[...counts].map(([k, n]) => `${k} (${n})`).join(', ')}; GladOffice keeps them and their data but does not refresh them: refresh them in Word with the plugin after editing`,
  })
}

/**
 * A block between the begin and end of a field that spans blocks (a chart or paragraph
 * inside a table of contents) is lost when Word updates the field. The field's own lines
 * are protected passthrough paragraphs; anything else there is reported.
 */
function checkInsideFields(doc: OpenDocument, issues: IssueDraft[]): void {
  const top = doc.editor.state.doc
  for (const span of blockFieldSpans(doc)) {
    for (let index = span.first + 1; index < span.last; index++) {
      const node = top.child(index)
      if (node.type.name === 'docProtected' && node.attrs.blockType === 'passthrough') continue
      const what = node.type.name === 'docProtected' ? String(node.attrs.blockType) : 'block'
      issues.push({
        code: 'content_inside_field',
        level: 'error',
        path: `block[${index}]`,
        blockIndex: index,
        message: `${what} is inside ${fieldSpanName(span)}; Word drops it when it updates the field. Move it after block ${span.last} or before block ${span.first}.`,
        ...(node.textContent.trim() ? { context: excerpt(node.textContent, 80) } : {}),
      })
    }
  }
}

function pmBlocks(doc: OpenDocument): PmBlock[] {
  const out: PmBlock[] = []
  doc.editor.state.doc.forEach((node, _offset, index) => {
    const attrs = node.attrs as Record<string, unknown>
    const level = headingLevelOf(node.type.name, attrs, doc.parsed.styles)
    out.push({
      index,
      text: node.textContent,
      ...(level ? { level } : {}),
      ...(level && node.type.name === 'docListItem' ? { numbered: true } : {}),
      ...(typeof attrs.docxIndex === 'number' ? { docxIndex: attrs.docxIndex } : {}),
      ...(attrs.fieldDisplay ? { field: attrs.fieldDisplay as FieldDisplay } : {}),
      ...(attrs.brokenImage ? { brokenImage: true } : {}),
      ...(attrs.chartDisplay ? { chart: attrs.chartDisplay as PmBlock['chart'] } : {}),
    })
  })
  return out
}

function issue(
  code: string,
  level: IssueDraft['level'],
  b: PmBlock,
  message: string,
  context?: string,
): IssueDraft {
  return {
    code,
    level,
    path: `block[${b.index}]`,
    blockIndex: b.index,
    message,
    ...(context ? { context: excerpt(context, 80) } : {}),
  }
}

function checkFields(
  blocks: PmBlock[],
  parsed: Block[],
  at: (docxIndex: number) => number,
  issues: IssueDraft[],
): void {
  const toc = blocks.filter((b) => b.field?.kind === 'tocLine' && !b.field.deleted)
  const blank = toc.filter((b) => !(b.field!.right ?? '').trim())
  if (blank.length) {
    issues.push(
      issue(
        'field_not_evaluated',
        'warning',
        blank[0]!,
        `table of contents: ${blank.length} of ${toc.length} entries have no page number; Word computes them on open, or open and save in GladOffice`,
      ),
    )
  }
  parsed.forEach((block, docxIndex) => {
    for (const keyword of emptyFieldResults(block.originalXml)) {
      const index = at(docxIndex)
      issues.push({
        code: 'field_not_evaluated',
        level: 'warning',
        path: `block[${index}]`,
        blockIndex: index,
        message: `${keyword || 'field'} has no cached result; it shows empty until Word updates fields`,
      })
    }
  })
  parsed.forEach((block, docxIndex) => {
    if (block.originalXml && /<w:fldChar\b[^>]*\bw:dirty="(?:true|1)"/.test(block.originalXml)) {
      const index = at(docxIndex)
      issues.push({
        code: 'field_not_evaluated',
        level: 'info',
        path: `block[${index}]`,
        blockIndex: index,
        message: `${fieldKeyword(block.originalXml) || 'field'} is marked dirty; Word recomputes it on open`,
      })
    }
  })
}

const RESULTLESS_FIELDS = new Set(['TOC', 'XE', 'TA', 'INDEX', 'TC', 'PRIVATE', 'RD'])

/** Keywords of complex or simple fields whose result run holds no text (the TOC has its own check). */
function emptyFieldResults(xml: string | null | undefined): string[] {
  if (!xml) return []
  const out: string[] = []
  const keywordOf = (instr: string) => /^\s*\\?\s*([A-Za-z]+)/.exec(instr)?.[1]?.toUpperCase() ?? ''
  for (const m of xml.matchAll(
    /<w:fldSimple\b([^>]*)>([\s\S]*?)<\/w:fldSimple>|<w:fldSimple\b([^>]*)\/>/g,
  )) {
    const instr = /\bw:instr="([^"]*)"/.exec(m[1] ?? m[3] ?? '')?.[1] ?? ''
    const keyword = keywordOf(unescapeAttr(instr))
    if (!RESULTLESS_FIELDS.has(keyword) && !/<w:t\b[^>]*>[^<]*\S/.test(m[2] ?? ''))
      out.push(keyword)
  }
  let instr: string[] | null = null
  let result: string | null = null
  for (const t of xml.matchAll(
    /<w:fldChar\b[^>]*\bw:fldCharType="(begin|separate|end)"|<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>|<w:t\b[^>]*>([^<]*)<\/w:t>/g,
  )) {
    if (t[1] === 'begin') {
      instr = []
      result = null
    } else if (t[1] === 'separate') {
      result = ''
    } else if (t[1] === 'end') {
      if (instr) {
        const keyword = keywordOf(instr.join(''))
        if (!RESULTLESS_FIELDS.has(keyword) && !(result ?? '').trim()) out.push(keyword)
      }
      instr = null
      result = null
    } else if (t[2] !== undefined && instr && result === null) instr.push(t[2])
    else if (t[3] !== undefined && result !== null) result += t[3]
  }
  return out
}

function fieldKeyword(xml: string | null | undefined): string {
  if (!xml) return ''
  const instr =
    /<w:instrText[^>]*>([\s\S]*?)<\/w:instrText>/.exec(xml)?.[1] ??
    /<w:fldSimple[^>]*w:instr="([^"]*)"/.exec(xml)?.[1] ??
    ''
  return /^\s*\\?\s*([A-Za-z]+)/.exec(instr)?.[1]?.toUpperCase() ?? ''
}

/** The relationships of the body whose part is in the file, or that lead out of it. */
function presentTargets(docx: Uint8Array): ReadonlySet<string> {
  const rels = 'word/_rels/document.xml.rels'
  const names = new Set<string>()
  const files = unzipSync(docx, {
    filter: ({ name }) => {
      names.add(name)
      return name === rels
    },
  })
  const present = new Set<string>()
  for (const [tag] of strFromU8(files[rels] ?? new Uint8Array()).matchAll(
    /<Relationship\s[^>]*>/g,
  )) {
    const [id, target] = ['Id', 'Target'].map((n) => new RegExp(`\\s${n}="([^"]*)"`).exec(tag)?.[1])
    const path = target?.startsWith('/') ? target.slice(1) : `word/${target}`
    if (id && (names.has(path) || tag.includes('TargetMode="External"'))) present.add(id)
  }
  return present
}

function checkRefs(parsed: Block[], at: (docxIndex: number) => number, issues: IssueDraft[]): void {
  const bookmarks = new Set<string>()
  for (const b of parsed) {
    for (const name of b.bookmarks ?? []) bookmarks.add(name)
    for (const name of b.hiddenBookmarks ?? []) bookmarks.add(name)
    for (const { rangeMark } of b.runs ?? [])
      if (rangeMark?.bookmark && !rangeMark.end) bookmarks.add(rangeMark.name)
    // a passthrough block (a SEQ caption) keeps its bookmarks in its original XML only
    for (const m of b.originalXml?.matchAll(/<w:bookmarkStart\b[^>]*\bw:name="([^"]+)"/g) ?? [])
      bookmarks.add(unescapeAttr(m[1]!))
  }
  const seen = new Set<string>()
  parsed.forEach((block, docxIndex) => {
    const xml = block.originalXml
    if (!xml) return
    const targets: { kind: string; name: string }[] = []
    for (const instr of fieldInstructions(xml)) {
      const ref = /^(REF|PAGEREF|NOTEREF)\s+"?([^\s"\\]+)/i.exec(instr)
      if (ref) targets.push({ kind: ref[1]!.toUpperCase(), name: ref[2]! })
      // after an address, the place is in that file; \o and \t take a text of their own
      const link =
        /^HYPERLINK\s+(?:\\[ot]\s+(?:"[^"]*"|[^\s"\\]+)\s+|\\[^lot]\s+)*\\l\s+"?([^\s"\\]+)/i.exec(
          instr,
        )
      if (link) targets.push({ kind: 'HYPERLINK', name: link[1]! })
    }
    for (const m of xml.matchAll(/<w:hyperlink\b[^>]*\bw:anchor="([^"]+)"[^>]*/g))
      if (!/\sr:id="[^"]/.test(m[0])) targets.push({ kind: 'hyperlink', name: m[1]! })
    for (const t of targets) {
      if (bookmarks.has(t.name) || seen.has(t.name)) continue
      seen.add(t.name)
      const index = at(docxIndex)
      issues.push({
        code: 'broken_ref',
        level: 'error',
        path: `block[${index}]`,
        blockIndex: index,
        message: `${t.kind} points at bookmark "${t.name}", which does not exist`,
      })
    }
  })
}

/** Field codes, one string per field: Word splits an instruction over several instrText runs. */
function fieldInstructions(xml: string): string[] {
  const out: string[] = []
  for (const m of xml.matchAll(/<w:fldSimple\b[^>]*\bw:instr="([^"]*)"/g)) {
    out.push(unescapeAttr(m[1]!).trim())
  }
  let current: string[] | null = null
  const tokens = xml.matchAll(
    /<w:fldChar\b[^>]*\bw:fldCharType="(begin|separate|end)"|<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>/g,
  )
  for (const t of tokens) {
    if (t[1] === 'begin') current = []
    else if (t[1] === 'separate' || t[1] === 'end') {
      if (current) out.push(current.join('').trim())
      current = null
    } else if (t[2] !== undefined && current) current.push(t[2])
  }
  return out
}

function unescapeAttr(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function checkToc(blocks: PmBlock[], issues: IssueDraft[]): void {
  const toc = blocks.filter((b) => b.field?.kind === 'tocLine' && !b.field.deleted)
  if (!toc.length) return
  const headings = blocks.filter((b) => b.level && b.text.trim())
  const entries = toc.map((b) => (b.field!.left ?? '').trim())
  const pool = headings.map((b) => b.text.trim())
  const numbered = new Set(headings.filter((b) => b.numbered).map((b) => b.text.trim()))
  const unmatched: string[] = []
  for (const e of entries) {
    // Word writes a heading's number into its entry, before the text
    const i = pool.findIndex((text) => e === text || (numbered.has(text) && e.endsWith(text)))
    if (i >= 0) pool.splice(i, 1)
    else unmatched.push(e)
  }
  if (!unmatched.length && !pool.length) return
  const parts: string[] = []
  if (unmatched.length) {
    parts.push(
      `${unmatched.length} entr${unmatched.length === 1 ? 'y' : 'ies'} match no heading (${list(unmatched)})`,
    )
  }
  if (pool.length) parts.push(`${pool.length} heading(s) missing from it (${list(pool)})`)
  issues.push(
    issue(
      'toc_stale',
      'warning',
      toc[0]!,
      `table of contents is out of date: ${parts.join('; ')}; rebuild it with insertToc after deleting the old lines`,
    ),
  )
}

function list(items: readonly string[]): string {
  const shown = items.slice(0, 5).map((t) => `"${excerpt(t, 40)}"`)
  return items.length > 5 ? `${shown.join(', ')}, …` : shown.join(', ')
}

function checkPlaceholders(doc: OpenDocument, blocks: PmBlock[], issues: IssueDraft[]): void {
  const hits = blocks.filter((b) => PLACEHOLDER.test(b.text))
  if (hits.length) {
    issues.push({
      code: 'unresolved_placeholder',
      level: 'warning',
      path: `block[${hits[0]!.index}]`,
      blockIndex: hits[0]!.index,
      message: `${hits.length} block(s) contain placeholder text (template keys, TODO/TBD, lorem ipsum, [insert …])`,
      context:
        hits
          .slice(0, LIST_CAP)
          .map((b) => `#${b.index} "${excerpt(b.text, 40)}"`)
          .join(', ') + (hits.length > LIST_CAP ? ` … (${hits.length} blocks)` : ''),
    })
  }
  const hf = headerFooterState(doc)
  for (const [slot, text] of Object.entries(hf)) {
    if (typeof text === 'string' && PLACEHOLDER.test(text)) {
      issues.push({
        code: 'unresolved_placeholder',
        level: 'warning',
        path: slot,
        message: `${slot} contains placeholder text`,
        context: excerpt(text, 80),
      })
    }
  }
}
