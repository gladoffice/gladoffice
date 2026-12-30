// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { liveMatches } from './doc-utils'
import { addBookmark, bookmarkRanges, userBookmarks } from '../editor/bookmarks'
import type { Mark, Node as PmNode } from '@tiptap/pm/model'
import type { Op, OpResult, RunEnv, Target, TopBlock } from './ops'
import type { MoreOpRun } from './more-op-catalog'
import { FIELD_UPDATE } from '../editor/control-locks'
import { dateResult, switchOf } from '../editor/date-field'
import { toBase26Letters, toRoman } from '@gladoffice/i18n/numbering'
import { newFieldId } from '../editor/convert/to-pm-inline'
import { keptRun } from '../editor/convert/run-kept'
import { fieldMarks, hasFieldFlag } from '../editor/field-codes'
import { posAfterText } from './after-text'
import { blockNumber } from './block-numbers'
import { validateShape } from './ops/validate'
import { markChanged, matchTarget } from './ops/targets'

/**
 * Word field ops: insert an inline field with a locally computed (or given)
 * result, bookmark a paragraph for REF / PAGEREF, and refresh the fields the
 * editor can compute. What only Word can compute (page numbers, document
 * properties) is written with the begin fldChar marked dirty, so Word
 * refreshes it on open. Loaded on use with the other more-ops (more-op-catalog.ts).
 */

const TEXT_BLOCKS = new Set(['docParagraph', 'docHeading', 'docListItem'])
const BLOCKED: Record<string, string> = {
  TOC: 'use insertToc',
  INDEX: 'index fields are not supported',
  XE: 'index entries are not supported',
  HYPERLINK: 'use setFont with link',
  INCLUDEPICTURE: 'use insert_image',
  INCLUDETEXT: 'use insert_content',
  EMBED: 'embedded objects are not supported',
  FORMCHECKBOX: 'form fields are not supported',
  FORMTEXT: 'form fields are not supported',
  FORMDROPDOWN: 'form fields are not supported',
  ADDIN: 'add-in fields are not supported',
}
/** result defaults to "1" and Word recomputes on open */
const COUNTER_FIELDS = new Set([
  'PAGE',
  'NUMPAGES',
  'SECTIONPAGES',
  'SECTION',
  'NUMWORDS',
  'NUMCHARS',
  'PAGEREF',
])
/** marks that never carry over onto an inserted field result */
const NO_INHERIT = new Set([
  'instrField',
  'refField',
  'comment',
  'bookmark',
  'ins',
  'del',
  'link',
  'docSym',
  'ctrlCheckbox',
  'inlineSdt',
  'docPtab',
  'revisionOriginal',
  'rprChange',
])
const BOOKMARK_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/
const SCOPES = ['all', 'SEQ', 'REF', 'DATE'] as const

interface Resolved {
  instr: string
  result: string
  dirty: boolean
  /** REF fields become refField marks (the editor's cross-reference run) */
  refName?: string
}

function tokens(args: string): string[] {
  return tokensWithQuotes(args).map((t) => t.text)
}

interface Tok {
  text: string
  quoted: boolean
}

function tokensWithQuotes(args: string): Tok[] {
  return [...args.matchAll(/"([^"]*)"|(\S+)/g)].map((m) =>
    m[1] !== undefined ? { text: m[1], quoted: true } : { text: m[2]!, quoted: false },
  )
}

function hasSwitch(args: string, letter: string): boolean {
  return new RegExp(`\\\\${letter}(?=\\s|$)`).test(args)
}

export function formatSeqNumber(n: number, format: string | undefined): string {
  switch (format) {
    // Word shows nothing for a Roman zero (SEQ \r 0)
    case 'ROMAN':
      return n < 1 ? '' : toRoman(n).toUpperCase()
    case 'roman':
      return n < 1 ? '' : toRoman(n)
    case 'ALPHABETIC':
      return toBase26Letters(n)
    case 'alphabetic':
      return toBase26Letters(n).toLowerCase()
    default:
      return String(n)
  }
}

const REF_HEAD_RE = /^\s*(?:REF\s+)?(?:"[^"]+"|[^\s\\]+)/
/** only \h and \* formatting switches leave the result as the bookmark text we can compute here */
function plainRefSwitches(switches: string): boolean {
  return switches.replace(/\\h\b|\\\*\s+\S+/g, '').trim() === ''
}

/**
 * IF a op b "then" "else" with literal operands; undefined when it needs Word.
 * Measured against Word: unquoted numbers compare as numbers, quoted operands as
 * case-sensitive text in alphabetical order, and with = / <> the second operand
 * may hold ? and * wildcards.
 */
export function evaluateIf(args: string): string | undefined {
  const parts = tokensWithQuotes(args)
  if (parts.length < 5) return undefined
  const [ta, top, tb, tyes, tno] = parts as [Tok, Tok, Tok, Tok, Tok]
  const [a, op, b, yes, no] = [ta.text, top.text, tb.text, tyes.text, tno.text]
  const na = Number(a)
  const nb = Number(b)
  const numeric =
    !ta.quoted && !tb.quoted && a !== '' && b !== '' && !Number.isNaN(na) && !Number.isNaN(nb)
  const wildcard = (op === '=' || op === '<>') && /[?*]/.test(b)
  const cmp = numeric ? na - nb : a.localeCompare(b, 'en')
  const matches = wildcard
    ? new RegExp(
        `^${b
          .replace(/[.+^${}()|[\]\\]/g, '\\$&')
          .replace(/\*/g, '.*')
          .replace(/\?/g, '.')}$`,
      ).test(a)
    : cmp === 0
  let hit: boolean
  switch (op) {
    case '=':
      hit = matches
      break
    case '<>':
      hit = !matches
      break
    case '<':
      hit = cmp < 0
      break
    case '>':
      hit = cmp > 0
      break
    case '<=':
      hit = cmp <= 0
      break
    case '>=':
      hit = cmp >= 0
      break
    default:
      return undefined
  }
  return hit ? yes : no
}

/** bookmark text as shown, minus deleted runs and REF results that point back at `excludeRef` (a REF inside its own bookmark would otherwise grow on every refresh) */
function liveTextOf(doc: PmNode, excludeRef: string): string | undefined {
  const range = bookmarkRanges(doc).get(excludeRef)
  if (!range) return
  const node = range.inline ? doc.cut(range.from, range.to) : doc.nodeAt(range.pos)!
  let out = ''
  let inSeq = false
  let done = false
  // a user bookmark on a caption ends after its first visible SEQ (generateParagraphXml), so
  // Word's REF shows "Table 1"; Word's own _Toc/_Ref bookmarks enclose the whole paragraph
  const caption = node.attrs.bookmarks?.includes(excludeRef)
  node.descendants((child) => {
    if (child.isTextblock && out) out += ' '
    if (done || !child.isText) return !done
    const seq =
      caption &&
      child.marks.some(
        (m) =>
          m.type.name === 'instrField' &&
          keywordOf(String(m.attrs.instr)) === 'SEQ' &&
          !/\\h\b/i.test(String(m.attrs.instr)),
      )
    if (inSeq && !seq) {
      done = true
      return false
    }
    inSeq = seq
    const skip = child.marks.some(
      (m) =>
        m.type.name === 'del' ||
        m.attrs.vanish ||
        (m.type.name === 'refField' && m.attrs.name === excludeRef),
    )
    if (!skip) out += child.text ?? ''
    return true
  })
  return out
}

function seqIdentifier(args: string): string | undefined {
  return tokens(args.replace(/\\\S+(?:\s+"[^"]*"|\s+\S+)?/g, ' '))[0]
}

function keywordOf(instr: string): string {
  return /^\s*([A-Za-z]+)/.exec(instr)?.[1]?.toUpperCase() ?? ''
}

function argsOf(instr: string): string {
  return instr.replace(/^\s*[A-Za-z]+\s*/, '')
}

function seqValue(args: string, previous: number | undefined): number {
  const restart = switchOf(args, 'r')
  if (restart !== undefined) return Number(restart)
  return hasSwitch(args, 'c') ? (previous ?? 1) : (previous ?? 0) + 1
}

function seqBefore(doc: PmNode, id: string, beforePos: number): number | undefined {
  let value: number | undefined
  for (const run of fieldRuns(doc)) {
    if (run.pos >= beforePos) break
    if (!run.instr) continue
    const instr = String(run.instr.attrs.instr)
    if (keywordOf(instr) !== 'SEQ') continue
    const args = argsOf(instr)
    if (seqIdentifier(args) === id) value = seqValue(args, value)
  }
  return value
}

function resolveField(op: Op, doc: PmNode, pos: number, lang: string | undefined): Resolved {
  const type = String(op.type).toUpperCase()
  const args = typeof op.args === 'string' ? op.args.trim() : ''
  const given = typeof op.result === 'string' ? op.result : undefined
  const instr = args ? `${type} ${args}` : type
  const needsResult = (): string => {
    if (given !== undefined) return given
    throw new Error(
      `insertField: ${type} cannot be computed here; pass result (the text Word shows until it updates the field)`,
    )
  }
  if (type === 'SEQ') {
    const id = seqIdentifier(args)
    if (!id)
      throw new Error('insertField: SEQ needs an identifier in args, e.g. "Figure \\* ARABIC"')
    const number = seqValue(args, seqBefore(doc, id, pos))
    return {
      instr,
      result: given ?? formatSeqNumber(number, switchOf(args, '*')),
      dirty: true,
    }
  }
  if (type === 'REF' || type === 'PAGEREF') {
    const name = tokens(args)[0]
    if (!name || name.startsWith('\\'))
      throw new Error(`insertField: ${type} needs a bookmark name in args`)
    const target = liveTextOf(doc, name)
    if (target === undefined) {
      const known = userBookmarks(doc)
      throw new Error(
        `insertField: no bookmark named "${name}"${known.length ? `; bookmarks in the document: ${known.slice(0, 20).join(', ')}` : '; the document has no bookmarks (insertBookmark adds one)'}`,
      )
    }
    if (type === 'PAGEREF') return { instr, result: given ?? '1', dirty: true }
    const plainRef = plainRefSwitches(args.replace(REF_HEAD_RE, ''))
    const text = given ?? (target.trim() || name)
    return plainRef
      ? { instr, result: text, dirty: false, refName: name }
      : { instr, result: text, dirty: true }
  }
  if (type === 'DATE' || type === 'TIME') {
    const result = given ?? (dateResult(type, args, new Date(), lang) || needsResult())
    return { instr, result, dirty: false }
  }
  if (type === 'MERGEFIELD') {
    const name = tokens(args)[0]
    if (!name) throw new Error('insertField: MERGEFIELD needs the merge field name in args')
    return { instr, result: given ?? `«${name}»`, dirty: false }
  }
  if (type === 'IF') {
    const value = evaluateIf(args)
    if (value !== undefined && given === undefined) return { instr, result: value, dirty: false }
    return { instr, result: needsResult(), dirty: true }
  }
  if (COUNTER_FIELDS.has(type)) return { instr, result: given ?? '1', dirty: true }
  return { instr, result: needsResult(), dirty: true }
}

/** position inside the block where the field goes: end, start, or right after `afterText` */
function insertionPos(b: TopBlock, op: Op, doc: PmNode): number {
  const contentStart = b.pos + 1
  const contentEnd = b.pos + b.node.nodeSize - 1
  if (typeof op.afterText !== 'string') return op.position === 'start' ? contentStart : contentEnd
  const name = `block ${blockNumber(doc, b.index)}`
  const where = posAfterText(b.node, contentStart, op.afterText, name)
  if ('error' in where) throw new Error(`insertField: ${where.error}`)
  return where.pos
}

function inheritedMarks(doc: PmNode, pos: number): readonly Mark[] {
  const $pos = doc.resolve(pos)
  const neighbour = $pos.nodeBefore ?? $pos.nodeAfter
  if (!neighbour?.isText) return []
  return neighbour.marks.filter((m) => !NO_INHERIT.has(m.type.name))
}

function singleTextBlock(op: Op, env: RunEnv, name: string): TopBlock {
  const blocks = matchTarget(env.tr.doc, op.target as Target, env.sel)
  if (blocks.length !== 1) {
    throw new Error(
      `${name}: target must match exactly one paragraph (matched ${blocks.length}); use blockIndexes`,
    )
  }
  const b = blocks[0]!
  if (!TEXT_BLOCKS.has(b.node.type.name)) {
    throw new Error(
      `${name}: block ${blockNumber(env.tr.doc, b.index)} is ${b.node.type.name === 'docProtected' ? 'protected' : `a ${b.node.type.name}`}; target a paragraph, heading or list item`,
    )
  }
  return b
}

function runInsertField(op: Op, env: RunEnv): OpResult {
  const { tr, schema } = env
  const b = singleTextBlock(op, env, 'insertField')
  const pos = insertionPos(b, op, tr.doc)
  const r = resolveField(op, tr.doc, pos, env.ctx.styles?.lang)
  const fieldMark = r.refName
    ? schema.marks.refField!.create({ name: r.refName, instr: ` ${r.instr.trim()} `, dirty: false })
    : schema.marks.instrField!.create({ instr: r.instr, dirty: r.dirty, fieldId: newFieldId() })
  // an empty result is legal for a field but not for a text node: Word's own convention is a space
  tr.insert(pos, schema.text(r.result || ' ', [...inheritedMarks(tr.doc, pos), fieldMark]))
  markChanged(tr, b.pos, env.ctx)
  return {
    op: 'insertField',
    matched: 1,
    changed: 1,
    skippedProtected: 0,
    detail: `{ ${r.instr} } = "${r.result}"${r.dirty ? ' (Word recomputes on open)' : ''}`,
  }
}

function runInsertBookmark(op: Op, env: RunEnv): OpResult {
  const { tr } = env
  const name = String(op.name)
  const b = singleTextBlock(op, env, 'insertBookmark')
  if (bookmarkRanges(tr.doc).has(name))
    throw new Error(`insertBookmark: bookmark "${name}" already exists`)
  const at = b.pos + 1
  if (typeof op.text === 'string') {
    const hits = liveMatches(b.node, op.text)
    if (hits.length > 1 && op.occurrence === undefined)
      throw new Error(`insertBookmark: set occurrence (1-${hits.length}) to choose one match`)
    const hit = hits[Number(op.occurrence ?? 1) - 1]
    if (!hit || hit.from < 0)
      throw new Error(
        'insertBookmark: check the exact text and occurrence in the target paragraph and choose plain text',
      )
    addBookmark(tr, at + hit.from, at + hit.to, name)
  } else addBookmark(tr, at, at + b.node.content.size, name)
  markChanged(tr, b.pos, env.ctx)
  return { op: 'insertBookmark', matched: 1, changed: 1, skippedProtected: 0, detail: name }
}

interface FieldRun {
  pos: number
  end: number
  text: string
  marks: readonly Mark[]
  /** the result spans several text nodes (formatting applied to part of it) */
  split: boolean
  instr: Mark | undefined
  ref: Mark | undefined
  locked: boolean
}

/**
 * one entry per field: adjacent text nodes carrying an equal field mark are the same field. A
 * tracked deletion is no part of it: it stays for Reject, and Word does not count it.
 */
export function fieldRuns(doc: PmNode): FieldRun[] {
  const out: FieldRun[] = []
  doc.descendants((node, pos) => {
    const empty = !node.isText
    const own = fieldMarks(node)
    // a w:fldSimple without a result has no run, so no format of its own
    const plain = empty && own.length && !keptRun(node.attrs).fldFormat
    const marks = plain ? [...inheritedMarks(doc, pos), ...own] : own
    const instr = marks.find((m) => m.type.name === 'instrField')
    const ref = marks.find((m) => m.type.name === 'refField')
    const mark = instr ?? ref
    if (!mark || node.marks.some((m) => m.type.name === 'del')) return true
    const prev = out[out.length - 1]
    if (prev && !empty && prev.end === pos && (prev.instr ?? prev.ref)!.eq(mark)) {
      prev.end += node.nodeSize
      prev.text += node.text ?? ''
      prev.split = true
    } else {
      out.push({
        pos,
        end: pos + node.nodeSize,
        text: node.text ?? '',
        marks,
        split: false,
        instr,
        ref,
        locked: [mark.attrs.code, mark.attrs.simple, keptRun(node.attrs).fldXml].some((xml) =>
          hasFieldFlag(xml, 'fldLock'),
        ),
      })
    }
    return true
  })
  return out
}

function runUpdateFields(op: Op, env: RunEnv): OpResult {
  const { tr, schema } = env
  tr.setMeta(FIELD_UPDATE, true)
  const now = new Date()
  const scope = (op.scope as (typeof SCOPES)[number] | undefined) ?? 'all'
  const mapStart = tr.mapping.maps.length
  const runs = fieldRuns(tr.doc)
  // A forward REF needs the new caption number. Keep SEQ fields in document order.
  runs.sort((a, b) => Number(!a.instr) - Number(!b.instr))
  const seq = new Map<string, number>()
  // counted afresh under each heading, which only Word does
  const byHeading = new Set(
    runs.map(({ instr }) => {
      const code = String(instr?.attrs.instr ?? '')
      const args = argsOf(code)
      return keywordOf(code) === 'SEQ' && hasSwitch(args, 's') ? seqIdentifier(args) : undefined
    }),
  )
  let recomputed = 0
  let dirtied = 0
  let missing = 0
  const unread: string[] = []
  const retag = (marks: readonly Mark[], dirty: boolean | null) =>
    marks.map((m) =>
      (m.type.name === 'instrField' || m.type.name === 'refField') && dirty !== null
        ? m.type.create({ ...m.attrs, dirty })
        : m,
    )
  const rewrite = (run: FieldRun, value: string, dirty: boolean | null) => {
    if (!value && !run.text) return
    const text = value || ' '
    const mapping = tr.mapping.slice(mapStart)
    const from = mapping.map(run.pos)
    const to = mapping.map(run.end)
    const wasDirty = (run.instr ?? run.ref)!.attrs.dirty === true
    if (text === run.text) {
      if (dirty === null || dirty === wasDirty) return
      // same result: flip the flag on every node so formatting applied to part of it stays put
      const nodes: Array<{ pos: number; node: PmNode }> = []
      tr.doc.nodesBetween(from, to, (node, pos) => {
        if (node.isText) nodes.push({ pos, node })
      })
      for (const { pos, node } of nodes)
        tr.replaceWith(pos, pos + node.nodeSize, schema.text(node.text!, retag(node.marks, dirty)))
    } else {
      tr.replaceWith(from, to, schema.text(text, retag(run.marks, dirty)))
    }
    markChanged(tr, tr.doc.resolve(from).before(1), env.ctx)
  }
  for (const run of runs) {
    if (run.ref && !run.instr) {
      if (scope !== 'all' && scope !== 'REF') continue
      const name = String(run.ref.attrs.name)
      const instr = run.ref.attrs.instr as string | null
      if (instr && !plainRefSwitches(instr.replace(REF_HEAD_RE, ''))) {
        // \p / \n / \r … results are Word's: keep the cached text, make sure Word refreshes it
        if (run.ref.attrs.dirty !== true) {
          rewrite(run, run.text, true)
          dirtied++
        }
        continue
      }
      const target = liveTextOf(tr.doc, name)
      if (target === undefined) {
        missing++
        continue
      }
      rewrite(run, target.trim() || run.text, false)
      recomputed++
      continue
    }
    const instr = String(run.instr!.attrs.instr)
    const keyword = keywordOf(instr)
    const args = argsOf(instr)
    if (keyword === 'SEQ') {
      const id = seqIdentifier(args)
      if (!id || byHeading.has(id)) continue
      const value = seqValue(args, seq.get(id))
      seq.set(id, value)
      if ((scope !== 'all' && scope !== 'SEQ') || run.locked) continue
      // \h counts without showing its number, unless a format says how
      if (hasSwitch(args, 'h') && !switchOf(args, '*')) continue
      // a code kept as read is written so, its number being known
      const dirty = run.instr!.attrs.code ? null : true
      rewrite(run, formatSeqNumber(value, switchOf(args, '*')), dirty)
      recomputed++
    } else if (keyword === 'DATE' || keyword === 'TIME') {
      if (scope !== 'all' && scope !== 'DATE') continue
      const result = dateResult(keyword, args, now, env.ctx.styles?.lang)
      if (!result) {
        unread.push(switchOf(args, '@')!)
        continue
      }
      rewrite(run, result, false)
      recomputed++
    } else if (
      scope === 'all' &&
      keyword !== 'MERGEFIELD' &&
      !/^(?:ADDIN|FORMCHECKBOX)$/.test(keyword) &&
      run.instr!.attrs.dirty !== true &&
      !run.instr!.attrs.beginXml
    ) {
      rewrite(run, run.text, true)
      dirtied++
    }
  }
  const parts = [`${recomputed} recomputed`]
  if (dirtied) parts.push(`${dirtied} marked for Word to recompute on open`)
  if (missing) parts.push(`${missing} REF field(s) point at a missing bookmark`)
  if (unread.length)
    parts.push(
      `${unread.length} DATE/TIME field(s) keep their old text, as only Word can write their picture (${[...new Set(unread)].join(', ')})`,
    )
  return {
    op: 'updateFields',
    matched: runs.length,
    changed: recomputed + dirtied,
    skippedProtected: 0,
    detail: parts.join(', '),
  }
}

export const FIELD_OP_SIGNATURES: Record<string, string> = {
  insertField:
    '{ op: "insertField", target, type: "SEQ"|"REF"|"PAGEREF"|"DATE"|"TIME"|"MERGEFIELD"|"IF"|"PAGE"|"NUMPAGES"|"AUTHOR"|..., args?: string, result?: string, position?: "start"|"end", afterText?: string }  // insert a Word field into exactly one paragraph, at its end unless position or afterText says otherwise; args is the instruction after the keyword ({ SEQ Figure \\* ARABIC } = type "SEQ", args "Figure \\* ARABIC"). Computed here: SEQ (visible fields with that identifier so far + 1), REF/PAGEREF (the bookmarked text; insertBookmark creates one), DATE/TIME (now, \\@ picture), MERGEFIELD («Name»), IF with literal operands; PAGE/NUMPAGES show "1"; anything else needs result, the text shown until Word updates it. Fields only Word can compute are marked dirty and refresh when the file opens in Word',
  insertBookmark:
    '{ op: "insertBookmark", target, name, text?, occurrence? }  // bookmark one paragraph or exact text in it (choose a 1-based occurrence for repeated text) (name: letters, digits, underscore, up to 40 characters, unique) so REF / PAGEREF fields can point at it',
  updateFields:
    '{ op: "updateFields", scope?: "all"|"SEQ"|"REF"|"DATE" }  // recompute the inline fields the editor can: SEQ numbering in document order, REF results from their bookmarks, DATE/TIME to now; with scope "all" every other field (PAGE, NUMPAGES, AUTHOR...) is marked dirty so Word recomputes it on open. For an existing table of contents use the editor tool update_toc',
}

/** checks and changes of the field ops (their catalog entries: more-op-catalog.ts) */
export const FIELD_OP_RUNS: Record<string, MoreOpRun> = {
  insertField: {
    validate(op, where) {
      const shape = validateShape(op, this, where)
      if (shape) return shape
      if (typeof op.type !== 'string' || !/^[A-Za-z]+$/.test(op.type))
        return `${where}: type must be a field keyword such as SEQ, REF or DATE`
      const blocked = BLOCKED[op.type.toUpperCase()]
      if (blocked)
        return `${where}: ${op.type.toUpperCase()} fields cannot be inserted this way; ${blocked}`
      if (op.args !== undefined && typeof op.args !== 'string')
        return `${where}: args must be a string`
      if (op.result !== undefined && (typeof op.result !== 'string' || op.result === ''))
        return `${where}: result must be a non-empty string`
      if (op.position !== undefined && op.position !== 'start' && op.position !== 'end')
        return `${where}: position must be "start" or "end"`
      if (op.afterText !== undefined && (typeof op.afterText !== 'string' || op.afterText === ''))
        return `${where}: afterText must be a non-empty string`
      if (op.afterText !== undefined && op.position !== undefined)
        return `${where}: give either position or afterText, not both`
      return null
    },
    apply: runInsertField,
  },
  insertBookmark: {
    validate(op, where) {
      const shape = validateShape(op, this, where)
      if (shape) return shape
      if (typeof op.name !== 'string' || !BOOKMARK_NAME.test(op.name))
        return `${where}: name must start with a letter or underscore and use only letters, digits and underscores (max 40)`
      if (op.text !== undefined && (typeof op.text !== 'string' || !op.text))
        return `${where}: text must be a non-empty string`
      if (
        op.occurrence !== undefined &&
        (!op.text || !Number.isInteger(op.occurrence) || Number(op.occurrence) < 1)
      )
        return `${where}: give text and a positive integer occurrence`
      return null
    },
    apply: runInsertBookmark,
  },
  updateFields: {
    validate(op, where) {
      const shape = validateShape(op, this, where)
      if (shape) return shape
      if (op.scope !== undefined && !SCOPES.includes(op.scope as (typeof SCOPES)[number]))
        return `${where}: scope must be one of ${SCOPES.join(', ')}`
      return null
    },
    apply: runUpdateFields,
  },
}
