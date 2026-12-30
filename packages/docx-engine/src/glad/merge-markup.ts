// SPDX-License-Identifier: Apache-2.0
// What a mail merge changes in a part's markup before its text is filled (docs/spec/cli-merge.md):
// Word's fields become text, a table's rows repeat, one label becomes a sheet of them.
import { cellRunContentXml } from '../generate'
import { decodeEntities } from '../parse-xml-text'
import { ancestorsOf, applyEdits, attrOf, scan, type El } from '../revision-xml'
import { withoutEmptiedTables } from './rows'
import { replaceInPart, type FindHits } from './replace-text'

const RUN_HEAD = /^<w:r\b[^>]*>(?:\s*(<w:rPr>[^]*?<\/w:rPr>(?!\s*<\/w:rPrChange>)))?/

/** a second copy of some content: what has a name or an id of its own stays with the first */
const copied = (xml: string) =>
  xml
    .replace(/\sw14:(?:paraId|textId)="[^"]*"/g, '')
    .replace(/<w:bookmark(?:Start|End)\b[^>]*\/>/g, '')

interface Field {
  /** the run of its first mark */
  begin: El
  mark: El
  code: string
  result?: boolean
  /** the first run of its result */
  shown?: El
  /** nothing but runs in it */
  plain: boolean
}

/**
 * The part with each field `textFor` knows written as that text, in the format of the field's
 * result. A field inside another field, or with more than runs in it, stays.
 */
export function fieldsAsText(
  xml: string,
  textFor: (instruction: string) => string | undefined,
): string {
  const els = scan(xml)
  const edits: { start: number; end: number; text: string }[] = []
  const put = (start: number, end: number, run: El | undefined, instruction: string) => {
    const text = textFor(decodeEntities(instruction).trim())
    if (text === undefined) return undefined
    const format = run && RUN_HEAD.exec(xml.slice(run.start, run.end))?.[1]
    const edit = {
      start,
      end,
      text: `<w:r>${format ?? ''}${cellRunContentXml(text)}</w:r>`,
    }
    edits.push(edit)
    return edit
  }
  /** the same for a field from mark to mark: what its first and last runs have beside it stays */
  const putMarks = ({ begin, mark, shown, code }: Field, end: El, last: El) => {
    const headOf = (run: El) => RUN_HEAD.exec(xml.slice(run.start, run.end))![0]
    const before = begin.start + headOf(begin).length < mark.start
    const after = end.end < last.innerEnd
    const from = before ? mark.start : begin.start
    const edit = put(from, after ? end.end : last.end, shown ?? begin, code)
    if (edit) edit.text = `${before ? '</w:r>' : ''}${edit.text}${after ? headOf(last) : ''}`
  }
  let depth = 0
  let field: Field | undefined
  els.forEach((el, i) => {
    const run = els[el.parent]
    const mark = el.name === 'w:fldChar' && attrOf(el, 'w:fldCharType')
    if (el.name === 'w:fldSimple' && !depth) {
      const first = els[i + 1]
      put(el.start, el.end, first?.name === 'w:r' ? first : undefined, attrOf(el, 'w:instr') ?? '')
    } else if (mark === 'begin') {
      if (!depth++) field = run && { begin: run, mark: el, code: '', plain: true }
      else if (field) field.plain = false
    } else if (mark === 'separate' && depth === 1 && field) field.result = true
    else if (mark === 'end') {
      if (depth === 1 && field?.plain && run?.parent === field.begin.parent)
        putMarks(field, el, run)
      if (depth) depth--
    } else if (depth && field) {
      if (el.name === 'w:instrText') field.code += xml.slice(el.innerStart, el.innerEnd)
      else if (el.name === 'w:t' && field.result) field.shown ??= run
      else if (/^w:(?:bookmark|comment)/.test(el.name)) field.plain = false
    }
  })
  return applyEdits(xml, edits)
}

/**
 * The part with every table row for which `times` gives a number (from the row's lines of text,
 * and the part before it) written so often, the text of each copy as `mark` changes it. A row
 * around a table stays.
 */
export function repeatRows(
  xml: string,
  times: (lines: string[], before: string) => number | undefined,
  mark: (line: string, copy: number) => ReturnType<FindHits>,
): string {
  const edits = scan(xml).flatMap(({ name, start, end }) => {
    const row = name === 'w:tr' ? xml.slice(start, end) : ''
    if (!row || row.includes('<w:tbl>')) return []
    const lines: string[] = []
    replaceInPart(row, (line) => (lines.push(line), []))
    const count = times(lines, xml.slice(0, start))
    if (count === undefined) return []
    const copies = Array.from(
      { length: count },
      (_, i) => replaceInPart(i ? copied(row) : row, (line) => mark(line, i)).xml,
    )
    return [{ start, end, text: copies.join('') }]
  })
  return withoutEmptiedTables(applyEdits(xml, edits))
}

/**
 * The part with the first cell of its first table written into the table's other cells of that
 * width (a narrower one is the space between labels), `next` before each, so that they hold
 * `count` labels; the cells after those are empty.
 */
export function labelSheet(xml: string, next: string, count: number): string {
  const els = scan(xml)
  const table = els.find(({ name }) => name === 'w:tbl')
  const cells = els
    .filter(
      (el) =>
        el.name === 'w:tc' && ancestorsOf(els, el).find(({ name }) => name === 'w:tbl') === table,
    )
    .map(({ start, end }) => {
      const cell = xml.slice(start, end)
      const head = /^<w:tc\b[^>]*>(?:\s*<w:tcPr>[^]*?<\/w:tcPr>)?/.exec(cell)![0]
      return { start, end, head, width: /<w:tcW\b[^>]*\bw:w="(\d+)"/.exec(head)?.[1], cell }
    })
  const [first, ...rest] = cells
  if (!first) return xml
  const label = copied(first.cell.slice(first.head.length))
  const inner = scan(label)
  const paragraph = inner.find((el) => el.name === 'w:p' && !el.selfClosing)
  const format = inner.find((el) => el.name === 'w:pPr' && inner[el.parent] === paragraph)
  const at = format?.end ?? paragraph?.innerStart ?? 0
  const blank = `${paragraph ? label.slice(paragraph.start, at) : '<w:p>'}</w:p></w:tc>`
  const content = `${label.slice(0, at)}${paragraph ? `<w:r><w:t>${next}</w:t></w:r>` : ''}${label.slice(at)}`
  const edits = rest
    .filter(({ width }) => width === first.width)
    .map(({ start, end, head }, i) => ({
      start,
      end,
      text: head + (i + 1 < count ? content : blank),
    }))
  return applyEdits(xml, edits)
}
