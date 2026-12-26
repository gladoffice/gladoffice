// SPDX-License-Identifier: Apache-2.0
/**
 * Whole paragraphs and tables tracked as inserted or deleted, in the form Word writes them:
 * every run wrapped in w:ins / w:del (deleted text as w:delText) plus a marker on
 * the paragraph mark (w:pPr/w:rPr/w:ins|w:del) and on each table row
 * (w:trPr/w:ins|w:del). A w:ins / w:del element wrapped around a whole w:p or w:tbl is not valid WordprocessingML; Word reports the file as
 * damaged and LibreOffice drops the content without a revision.
 */
import { splitXmlChildren } from '../generate'
import { decodeEntities } from '../parse-xml-text'
import type { RevisionInfo } from '../types'
import { escapeXmlAttr } from '../xml-utils'

export interface BlockRevisionMark extends RevisionInfo {
  kind: 'ins' | 'del'
  /** another author's insertion this deletes: both are written */
  over?: BlockRevisionMark
}

/** Elements whose children are runs (walked for runs to wrap or unwrap). */
const RUN_CONTAINERS = new Set([
  'w:hyperlink',
  'w:smartTag',
  'w:customXml',
  'w:fldSimple',
  'w:dir',
  'w:bdo',
  'w:sdt',
  'w:sdtContent',
])

/** the empty w:ins or w:del of a paragraph mark or row, an open tag's text otherwise */
export function markerXml(mark: BlockRevisionMark): string {
  return (
    `<w:${mark.kind} w:id="${escapeXmlAttr(mark.id ?? '0')}"` +
    ` w:author="${escapeXmlAttr(mark.author ?? '')}"` +
    (mark.date ? ` w:date="${escapeXmlAttr(mark.date)}"` : '') +
    (mark.dateUtc ? ` w16du:dateUtc="${escapeXmlAttr(mark.dateUtc)}"` : '') +
    '/>'
  )
}

/** the revision a w:ins / w:del tag states */
function markOf(kind: 'ins' | 'del', tag: string): BlockRevisionMark {
  const attrs = attrsOfTag(tag)
  const mark: BlockRevisionMark = { kind, author: attrs['w:author'] ?? '' }
  if (attrs['w:date']) mark.date = attrs['w:date']
  if (attrs['w16du:dateUtc']) mark.dateUtc = attrs['w16du:dateUtc']
  if (attrs['w:id']) mark.id = attrs['w:id']
  return mark
}

/** End of the markup at `start`: a comment, CDATA, PI or a tag (a quoted '>' is text). */
function markupEnd(xml: string, start: number): number {
  for (const [open, close] of [
    ['<!--', '-->'],
    ['<![CDATA[', ']]>'],
    ['<?', '?>'],
  ]) {
    if (!xml.startsWith(open, start)) continue
    const end = xml.indexOf(close, start + open.length)
    return end < 0 ? xml.length : end + close.length
  }
  let quote = ''
  for (let i = start + 1; i < xml.length; i++) {
    const c = xml[i]
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '>') return i + 1
  }
  return xml.length
}

interface Token {
  kind: 'open' | 'close' | 'empty' | 'misc' | 'text'
  name: string
  start: number
  end: number
}

/** The markup of a fragment in order: tags, comments/CDATA/PIs (`misc`) and the text between. */
export function tokens(xml: string): Token[] {
  const out: Token[] = []
  let at = 0
  while (at < xml.length) {
    const lt = xml.indexOf('<', at)
    if (lt !== at) {
      const end = lt < 0 ? xml.length : lt
      out.push({ kind: 'text', name: '#text', start: at, end })
      at = end
      continue
    }
    const end = markupEnd(xml, at)
    const tag = xml.slice(at, end)
    if (/^<[!?]/.test(tag)) out.push({ kind: 'misc', name: '#misc', start: at, end })
    else
      out.push({
        kind: tag.startsWith('</') ? 'close' : tag.endsWith('/>') ? 'empty' : 'open',
        name: /^<\/?([^\s/>]+)/.exec(tag)?.[1] ?? '',
        start: at,
        end,
      })
    at = end
  }
  return out
}

/** The token that closes the element opened at `i` (`i` for an empty one); -1 when unclosed. */
export function closeOf(toks: Token[], i: number): number {
  if (toks[i]!.kind !== 'open') return i
  let depth = 0
  for (let j = i; j < toks.length; j++) {
    if (toks[j]!.kind === 'open') depth++
    else if (toks[j]!.kind === 'close' && --depth === 0) return j
  }
  return -1
}

/** Open tag, inner xml and close tag of one element (null for a self-closing one). */
export function splitElement(xml: string): { open: string; inner: string; close: string } | null {
  if (/\/>$/.test(xml) && markupEnd(xml, 0) === xml.length) return null
  const openEnd = markupEnd(xml, 0)
  const closeStart = xml.lastIndexOf('</')
  if (openEnd <= 0 || closeStart < openEnd) return null
  return {
    open: xml.slice(0, openEnd),
    inner: xml.slice(openEnd, closeStart),
    close: xml.slice(closeStart),
  }
}

/** Rename the run's own w:t / w:instrText children (not text inside a text box). */
function renameRunText(runXml: string, toDeleted: boolean): string {
  const parts = splitElement(runXml)
  if (!parts) return runXml
  const [from, to] = toDeleted ? ['t', 'delText'] : ['delText', 't']
  const [fromInstr, toInstr] = toDeleted
    ? ['instrText', 'delInstrText']
    : ['delInstrText', 'instrText']
  const rename = (child: string, a: string, b: string) =>
    child
      .replace(new RegExp(`^<w:${a}(?=[\\s/>])`), `<w:${b}`)
      .replace(new RegExp(`</w:${a}>$`), `</w:${b}>`)
  const inner = splitXmlChildren(parts.inner)
    .map((child) =>
      child.name === `w:${from}`
        ? rename(child.xml, from, to)
        : child.name === `w:${fromInstr}`
          ? rename(child.xml, fromInstr, toInstr)
          : child.xml,
    )
    .join('')
  return parts.open + inner + parts.close
}

const RANGE_MARKERS = new Set([
  'w:commentRangeStart',
  'w:commentRangeEnd',
  'w:bookmarkStart',
  'w:bookmarkEnd',
  'w:proofErr',
  'w:permStart',
  'w:permEnd',
])

/** the elements a block-level content control's member can be */
const BLOCKS = new Set(['w:p', 'w:tbl', 'w:ins', 'w:del'])

function wrapRuns(innerXml: string, mark: BlockRevisionMark, nextId?: () => string): string {
  // consecutive runs, and the range markers between them, share one wrapper as Word writes
  // them; markers after the last run of a stretch stay outside it
  let runs: string[] = []
  let between: string[] = []
  const flush = () => {
    const open = markerXml(nextId ? { ...mark, id: nextId() } : mark).replace(/\/>$/, '>')
    const out = runs.length ? `${open}${runs.join('')}</w:${mark.kind}>` : ''
    const rest = between.join('')
    runs = []
    between = []
    return out + rest
  }
  const other = (child: { name: string; xml: string }) => {
    // runs already inside a revision of the same kind stay as they are; a
    // deleted insertion nests the deletion inside the insertion (Word's form)
    if (child.name === `w:${mark.kind}`) return child.xml
    if (child.name === 'w:ins' || child.name === 'w:del' || RUN_CONTAINERS.has(child.name)) {
      const parts = splitElement(child.xml)
      return parts ? parts.open + wrapRuns(parts.inner, mark, nextId) + parts.close : child.xml
    }
    return child.xml
  }
  const out = splitXmlChildren(innerXml)
    .map((child) => {
      if (child.name === 'w:r') {
        runs.push(...between, mark.kind === 'del' ? renameRunText(child.xml, true) : child.xml)
        between = []
        return ''
      }
      if (runs.length && RANGE_MARKERS.has(child.name)) {
        between.push(child.xml)
        return ''
      }
      return flush() + other(child)
    })
    .join('')
  return out + flush()
}

/** Add the paragraph-mark marker as the first child of w:pPr/w:rPr (schema order). */
function markParagraphMark(pInner: string, mark: BlockRevisionMark): string {
  const children = splitXmlChildren(pInner)
  const marker = markerXml(mark)
  const pPrIndex = children.findIndex((c) => c.name === 'w:pPr')
  if (pPrIndex < 0) return `<w:pPr><w:rPr>${marker}</w:rPr></w:pPr>${pInner}`
  const pPr = children[pPrIndex]
  const parts = splitElement(pPr.xml)
  let pPrXml: string
  if (!parts) {
    pPrXml = `<w:pPr><w:rPr>${marker}</w:rPr></w:pPr>`
  } else {
    const pPrChildren = splitXmlChildren(parts.inner)
    const rPrIndex = pPrChildren.findIndex((c) => c.name === 'w:rPr')
    if (rPrIndex >= 0) {
      const rPr = splitElement(pPrChildren[rPrIndex].xml)
      const held = splitXmlChildren(rPr?.inner ?? '')
      // a mark someone else already tracks this way stays theirs; w:ins comes before w:del
      if (held.some((c) => c.name === `w:${mark.kind}`)) return pInner
      held.splice(held[0]?.name === 'w:ins' ? 1 : 0, 0, { name: '', xml: marker })
      const inner = held.map((c) => c.xml).join('')
      pPrChildren[rPrIndex] = {
        name: 'w:rPr',
        xml: rPr ? rPr.open + inner + rPr.close : `<w:rPr>${inner}</w:rPr>`,
      }
    } else {
      // w:rPr comes before w:sectPr and w:pPrChange
      const at = pPrChildren.findIndex((c) => c.name === 'w:sectPr' || c.name === 'w:pPrChange')
      const entry = { name: 'w:rPr', xml: `<w:rPr>${marker}</w:rPr>` }
      if (at < 0) pPrChildren.push(entry)
      else pPrChildren.splice(at, 0, entry)
    }
    pPrXml = parts.open + pPrChildren.map((c) => c.xml).join('') + parts.close
  }
  return children.map((c, i) => (i === pPrIndex ? pPrXml : c.xml)).join('')
}

const MARK_TAGS = { ins: ['w:ins', 'w:moveTo'], del: ['w:del', 'w:moveFrom'] }

/**
 * A paragraph's w:pPr ('' without one) with the tracked changes its mark has: null takes one
 * away, undefined leaves it. A change that is there already keeps its bytes; the save gives a
 * new one its id.
 */
export function setMarkRevisions(
  pPr: string,
  marks: { ins?: RevisionInfo | null; del?: RevisionInfo | null },
): string {
  let out = pPr
  for (const kind of ['ins', 'del'] as const) {
    const info = marks[kind]
    if (info === undefined) continue
    let held = false
    const settled = editChild(out, 'w:pPr', (inner) =>
      editChild(inner, 'w:rPr', (rPr) =>
        splitXmlChildren(rPr)
          .filter(({ name, xml }) => {
            if (!MARK_TAGS[kind].includes(name)) return true
            const attrs = attrsOfTag(xml)
            const same =
              (attrs['w:author'] ?? '') === info?.author && attrs['w:date'] === info?.date
            held ||= same
            return same
          })
          .map(({ xml }) => xml)
          .join(''),
      ),
    )
    out = info && !held ? markParagraphMark(settled, { ...info, kind, id: info.id ?? '' }) : settled
  }
  return out
}

/**
 * Write a whole paragraph as tracked inserted or deleted, Word's way. Returns
 * null for anything that is not a single w:p element (a table: tableRevisionXml). The paragraph mark keeps mark.id; given nextId, each run wrapper
 * takes a fresh id from it (revision ids are unique within the part).
 */
export function paragraphRevisionXml(
  xml: string,
  mark: BlockRevisionMark,
  nextId?: () => string,
): string | null {
  if (!/^<w:p[\s>/]/.test(xml)) return null
  if (/^<w:p\b[^>]*\/>$/.test(xml)) {
    const open = xml.replace(/\/>$/, '>')
    return `${open}${markParagraphMark('', mark)}</w:p>`
  }
  const parts = splitElement(xml)
  if (!parts) return null
  return parts.open + markParagraphMark(wrapRuns(parts.inner, mark, nextId), mark) + parts.close
}

/** what holds a table's rows, cells and their paragraphs, at any depth */
const TABLE_PARTS = new Set(['w:tbl', 'w:tr', 'w:tc', 'w:sdt', 'w:sdtContent', 'w:customXml'])

/** The table with `row` applied to the content of each row and `paragraph` to each paragraph. */
function editTable(
  xml: string,
  row: (inner: string) => string,
  paragraph: (xml: string) => string,
): string {
  const parts = splitElement(xml)
  if (!parts) return xml
  const inner = splitXmlChildren(parts.inner)
    .map((child) => {
      if (child.name === 'w:p') return paragraph(child.xml)
      return TABLE_PARTS.has(child.name) ? editTable(child.xml, row, paragraph) : child.xml
    })
    .join('')
  return parts.open + (/^<w:tr[\s>]/.test(parts.open) ? row(inner) : inner) + parts.close
}

/** Write a whole table as tracked inserted or deleted, Word's way. */
export function tableRevisionXml(
  xml: string,
  mark: BlockRevisionMark,
  nextId: () => string,
): string {
  const markRow = (inner: string) => {
    const children = splitXmlChildren(inner)
    const at = children.findIndex((c) => c.name === 'w:trPr')
    const props = at < 0 ? [] : splitXmlChildren(splitElement(children[at]!.xml)?.inner ?? '')
    if (props.some((c) => c.name === `w:${mark.kind}`)) return inner
    // schema order: the row's own properties, w:ins, w:del, w:trPrChange
    const later = props.findIndex((c) => c.name === 'w:trPrChange' || c.name === 'w:del')
    const marker = { name: '', xml: markerXml({ ...mark, id: nextId() }) }
    props.splice(later < 0 ? props.length : later, 0, marker)
    const trPr = { name: 'w:trPr', xml: `<w:trPr>${props.map((c) => c.xml).join('')}</w:trPr>` }
    if (at < 0) children.splice(children[0]?.name === 'w:tblPrEx' ? 1 : 0, 0, trPr)
    else children[at] = trPr
    return children.map((c) => c.xml).join('')
  }
  const table = editTable(
    xml,
    markRow,
    (p) => paragraphRevisionXml(p, { ...mark, id: nextId() }, nextId) ?? p,
  )
  if (!mark.move) return table
  const side = mark.kind === 'del' ? 'moveFrom' : 'moveTo'
  const id = nextId()
  const start = markerXml({ ...mark, id })
    .replace(`w:${mark.kind}`, `w:${side}RangeStart`)
    .replace('/>', ` w:name="${escapeXmlAttr(mark.move)}"/>`)
  return table
    .replace(/<w:(?:tr|sdt|customXml)\b/, (tag) => start + tag)
    .replace(/<\/w:tbl>$/, `<w:${side}RangeEnd w:id="${id}"/></w:tbl>`)
}

/**
 * Split a block's XML into the content-control tags it starts or ends with and the
 * block inside them: patched original bytes of a control's first (or last) member carry
 * the control's open (or close) tags, and a revision belongs on the block inside them.
 */
export function splitSdtShell(xml: string): { head: string; inner: string; tail: string } {
  // Outside the block only control markup may stand, at any depth and in any order (the
  // w:sdt and w:sdtContent tags of the controls it opens, closes or sits between, with
  // whitespace and comments between them, as an indenting writer leaves them), each
  // control's w:sdtPr / w:sdtEndPr and range markers, which stay outside its revision.
  // Exactly one paragraph or table (or a table's revision wrapper) is the block.
  const none = { head: '', inner: xml, tail: '' }
  const toks = tokens(xml)
  let core: [number, number] | null = null
  let shell = false
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!
    if (t.kind === 'misc') continue
    if (t.kind === 'text') {
      if (xml.slice(t.start, t.end).trim()) return none
      continue
    }
    if (['w:sdt', 'w:sdtContent', 'w:customXml'].includes(t.name) && t.kind !== 'empty') {
      shell = true
      continue
    }
    if (t.kind === 'close') return none
    const j = closeOf(toks, i)
    if (j < 0) return none
    // a control inserted or deleted with Track Changes has w:customXmlInsRangeEnd and the like
    // beside its content
    const outside =
      t.name === 'w:sdtPr' ||
      t.name === 'w:sdtEndPr' ||
      t.name === 'w:customXmlPr' ||
      RANGE_MARKERS.has(t.name) ||
      /Range(?:Start|End)$/.test(t.name)
    if (!outside) {
      if (core || !BLOCKS.has(t.name)) return none
      core = [t.start, toks[j]!.end]
    }
    i = j
  }
  // without a control's tags the block is left whole
  if (!core || !shell) return none
  return { head: xml.slice(0, core[0]), inner: xml.slice(...core), tail: xml.slice(core[1]) }
}

function wrapper(xml: string) {
  const kind = /^<w:(ins|del)[\s>]/.exec(xml)?.[1]
  return kind && xml.endsWith(`</w:${kind}>`) && splitElement(xml)
}

export function rewriteWrappedTable(xml: string, nextId: () => string): string | null {
  if (!/<\/w:tbl>\s*<\/w:(?:ins|del)>/.test(xml)) return null
  const { head, inner, tail } = splitSdtShell(xml)
  const held = wrapper(inner)
  if (!held) return null
  const mark = markOf(inner.startsWith('<w:ins') ? 'ins' : 'del', held.open)
  return head + tableRevisionXml(held.inner.trim(), mark, nextId) + tail
}

/**
 * A block's XML without its whole-block revision: Word's paragraph or table form, or the
 * w:ins / w:del around a table that GladOffice wrote before dev.5, found inside any content-control tags the block carries.
 */
export function unwrapBlockRevision(xml: string): string {
  const { head, inner, tail } = splitSdtShell(xml)
  const parts = wrapper(inner)
  if (parts) return head + parts.inner + tail
  const read = readParagraphRevision(inner) ?? readTableRevision(inner)
  return head + (read?.plainXml ?? inner) + tail
}

/** Attribute values of a raw tag, references decoded (escaped again on write). */
export function attrsOfTag(tag: string): Record<string, string> {
  const out: Record<string, string> = {}
  const open = tag.slice(0, markupEnd(tag, 0))
  for (const m of open.matchAll(/([A-Za-z0-9:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
    out[m[1]] = decodeEntities(m[2] ?? m[3])
  return out
}

/**
 * Every run (at any run-container depth) sits inside a w:<kind> wrapper by `author`:
 * runs another reviewer inserted or deleted stay their own revisions.
 */
function allRunsWrapped(innerXml: string, kind: 'ins' | 'del', author: string): boolean {
  return splitXmlChildren(innerXml).every((child) => {
    if (child.name === 'w:r') return false
    if (child.name === `w:${kind}`) return (attrsOfTag(child.xml)['w:author'] ?? '') === author
    if (child.name === 'w:ins' || child.name === 'w:del' || RUN_CONTAINERS.has(child.name)) {
      const parts = splitElement(child.xml)
      return !parts || allRunsWrapped(parts.inner, kind, author)
    }
    return true
  })
}

/** The author's marks of this kind: another reviewer's in the same table stay theirs. */
const isMarkBy = (el: { name: string; xml: string }, kind: 'ins' | 'del', author: string) =>
  el.name === `w:${kind}` && (attrsOfTag(el.xml)['w:author'] ?? '') === author

function unwrapRuns(innerXml: string, kind: 'ins' | 'del', author: string): string {
  return splitXmlChildren(innerXml)
    .map((child) => {
      const parts = splitElement(child.xml)
      if (isMarkBy(child, kind, author)) {
        if (!parts) return ''
        const inner = splitXmlChildren(parts.inner)
          .map((run) =>
            run.name === 'w:r' && kind === 'del' ? renameRunText(run.xml, false) : run.xml,
          )
          .join('')
        return unwrapRuns(inner, kind, author)
      }
      if (
        parts &&
        (child.name === 'w:ins' || child.name === 'w:del' || RUN_CONTAINERS.has(child.name))
      )
        return parts.open + unwrapRuns(parts.inner, kind, author) + parts.close
      return child.xml
    })
    .join('')
}

/** The content with `edit` applied to what its `name` child holds; a child left empty goes. */
const editChild = (innerXml: string, name: string, edit: (inner: string) => string): string =>
  splitXmlChildren(innerXml)
    .map((child) => {
      const parts = child.name === name ? splitElement(child.xml) : null
      const inner = parts && edit(parts.inner)
      return parts ? inner && parts.open + inner + parts.close : child.xml
    })
    .join('')

/** The paragraph without the author's marks of this kind on its runs and its paragraph mark. */
function unmarkParagraph(xml: string, kind: 'ins' | 'del', author: string): string {
  const parts = splitElement(xml)
  if (!parts) return xml
  const inner = editChild(parts.inner, 'w:pPr', (pPr) =>
    editChild(pPr, 'w:rPr', (rPr) => withoutMarks(rPr, kind, author)),
  )
  return parts.open + unwrapRuns(inner, kind, author) + parts.close
}

const withoutMarks = (innerXml: string, kind: 'ins' | 'del', author: string): string =>
  splitXmlChildren(innerXml)
    .map((c) => (isMarkBy(c, kind, author) ? '' : c.xml))
    .join('')

interface BlockRevision {
  mark: BlockRevisionMark
  plainXml: string
}

const rowsOf = (innerXml: string): string[] =>
  splitXmlChildren(innerXml).flatMap(({ name, xml }) => {
    const inner = name === 'w:tr' || TABLE_PARTS.has(name) ? splitElement(xml)?.inner : undefined
    return inner === undefined ? [] : name === 'w:tr' ? [inner] : rowsOf(inner)
  })

/** A table whose every row one author inserted, or deleted: the revision, and the table without it. */
export function readTableRevision(xml: string): BlockRevision | null {
  if (!/^<w:tbl[\s>]/.test(xml) || !/<w:(?:ins|del)\s[^>]*\/>/.test(xml)) return null
  const rows = rowsOf(splitElement(xml)?.inner ?? '').map((row) =>
    splitXmlChildren(
      splitElement(splitXmlChildren(row).find((c) => c.name === 'w:trPr')?.xml ?? '')?.inner ?? '',
    ),
  )
  // an inserted table that was deleted later is a deletion of rows still marked inserted
  for (const kind of ['del', 'ins'] as const) {
    const first = rows[0]?.find((c) => c.name === `w:${kind}`)
    if (!first) continue
    const mark = markOf(kind, first.xml)
    const { author } = mark
    if (!rows.every((row) => row.some((c) => isMarkBy(c, kind, author)))) continue
    const side = kind === 'del' ? 'moveFrom' : 'moveTo'
    const range = new RegExp(
      `<w:${side}RangeStart w:id="(\\d+)"[^>]+/>([^]*)<w:${side}RangeEnd w:id="\\1"/></w:tbl>$`,
    )
    const plainXml = editTable(
      xml.replace(range, (whole, _, body) => {
        mark.move = attrsOfTag(whole)['w:name']
        return body + '</w:tbl>'
      }),
      (row) => editChild(row, 'w:trPr', (trPr) => withoutMarks(trPr, kind, author)),
      (p) => unmarkParagraph(p, kind, author),
    )
    return overInsertion({ mark, plainXml }, readTableRevision)
  }
  return null
}

/** A deletion of what another author inserted holds that insertion, which `read` finds under it. */
function overInsertion(
  { mark, plainXml }: BlockRevision,
  read: (xml: string) => BlockRevision | null,
): BlockRevision {
  const under = mark.kind === 'del' ? read(plainXml) : null
  if (under?.mark.kind !== 'ins') return { mark, plainXml }
  return { mark: { ...mark, over: under.mark }, plainXml: under.plainXml }
}

/**
 * Recognise a tracked paragraph: written by paragraphRevisionXml (or by Word), or one
 * whose only content is a tracked equation, which the editor holds as a block. Returns
 * the revision and the paragraph without it, else null.
 */
export function readParagraphRevision(xml: string): BlockRevision | null {
  return readMarkedParagraph(xml) ?? readEquationRevision(xml)
}

/** One w:ins or w:del with equations alone in it, and nothing else but properties and range
 * markers; the paragraph mark is not tracked, and stays so. */
function readEquationRevision(xml: string): BlockRevision | null {
  if (!xml.includes('<m:oMath') || !/^<w:p[\s>]/.test(xml)) return null
  const parts = splitElement(xml)
  if (!parts) return null
  const children = splitXmlChildren(parts.inner)
  const content = children.filter((c) => c.name !== 'w:pPr' && !RANGE_MARKERS.has(c.name))
  const [only] = content
  if (content.length !== 1 || !only || !/^w:(?:ins|del)$/.test(only.name)) return null
  const inner = splitElement(only.xml)?.inner ?? ''
  const held = splitXmlChildren(inner)
  if (!held.length || held.some((c) => c.name !== 'm:oMath' && c.name !== 'm:oMathPara'))
    return null
  return {
    mark: markOf(only.name === 'w:ins' ? 'ins' : 'del', only.xml),
    plainXml: parts.open + children.map((c) => (c === only ? inner : c.xml)).join('') + parts.close,
  }
}

/** The paragraph mark carries w:ins / w:del and every run is wrapped in the same kind. */
function readMarkedParagraph(xml: string): BlockRevision | null {
  if (!/^<w:p[\s>]/.test(xml)) return null
  const parts = splitElement(xml)
  if (!parts) return null
  const children = splitXmlChildren(parts.inner)
  const pPr = children.find((c) => c.name === 'w:pPr')
  const pPrParts = pPr ? splitElement(pPr.xml) : null
  if (!pPrParts) return null
  const pPrChildren = splitXmlChildren(pPrParts.inner)
  const rPr = pPrChildren.find((c) => c.name === 'w:rPr')
  const rPrParts = rPr ? splitElement(rPr.xml) : null
  if (!rPrParts) return null
  const rPrChildren = splitXmlChildren(rPrParts.inner)
  const deleted = rPrChildren.find((c) => c.name === 'w:del')
  const marker = deleted ?? rPrChildren.find((c) => c.name === 'w:ins')
  if (!marker) return null
  const kind = deleted ? 'del' : 'ins'
  const runContent = children
    .filter((c) => c.name !== 'w:pPr')
    .map((c) => c.xml)
    .join('')
  const mark = markOf(kind, marker.xml)
  if (!allRunsWrapped(runContent, kind, mark.author)) return null
  const plainXml = unmarkParagraph(xml, kind, mark.author)
  return overInsertion({ mark, plainXml }, readMarkedParagraph)
}
