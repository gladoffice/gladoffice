// SPDX-License-Identifier: Apache-2.0
// The fields a part's XML holds, every one (in a text box and its VML copy, a content
// control, a table cell, one in another's result, a locked one, a form field), for the save's
// field checks (docs/spec/docs-source-roundtrip.md, Every field written once). Read token by
// token, so a slice of a part (a member of a content control, closing tags of its control
// included) reads as well as a whole one, and under any prefix of the Word namespace. A
// field's result is not compared (the editor shows it as text where it does not model the
// field: a table cell), but a link's text is.
import { attributes, decode, instruction } from '@gladoffice/ooxml-repair/word-xml'

/**
 * a field's instruction as compared (`instruction`: white space outside quotes spaced alike);
 * a cross-reference without the hyperlink switch (`\h`), which the writer adds to one the
 * editor inserts
 */
export function fieldKey(instr: string): string {
  const own = instruction(instr)
  return /^REF\s/i.test(own) ? own.replace(/ \\h(?= |$)/gi, '') : own
}

/** a link as the checks compare it: its target and its text, white space left out */
export const linkKey = (target: string, text: string) => `→${target} ${text.replace(/\s+/g, '')}`

/** whether a field as compared is a link (`linkKey`) */
export const isLink = (field: string) => /^~?→/.test(field)

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<(?:[^>"']|"[^"]*"|'[^']*')*>/g

/** the elements whose fields the editor does not show in the paragraph (a text box, VML) */
const BOXES = new Set(['txbxContent', 'Fallback', 'pict'])

/**
 * a HYPERLINK field the reader folds into a link (docx-engine parse-props.ts
 * convertibleHyperlink): the editor holds it as its link, and the writer may write a link
 */
const FOLDED_LINK = /^HYPERLINK\s+"([^"\\]+)"\s*(?:\\o\s+"[^"]*"\s*)?$/

/** a field (or a link by relationship: `@` and its id) and where it is */
interface Frame {
  field: string
  simple: boolean
  instr: string
  code: boolean
  flags: string[]
  /** the text it shows */
  result: string
  /** the offsets of its begin and its end (its begin when the XML does not end it) */
  at: number
  end: number
  /** the outermost paragraph or table it begins in (its offset, or -1) and its row there */
  top: number
  row: number
  /** the outermost field it is in */
  root?: Frame
}

/** the place of the innermost frame `simple` or not, or -1 */
const innermost = (stack: Frame[], simple: boolean) => {
  for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.simple === simple) return i
  return -1
}

/** an attribute's value by its local name, whatever the prefix of the Word namespace */
function attr(tag: string, local: string): string | undefined {
  for (const [name, raw] of attributes(tag))
    if (name.slice(name.indexOf(':') + 1) === local) return decode(raw)
  return undefined
}

/**
 * a field as compared: its instruction (`fieldKey`), a link folded into it as a link
 * (`linkKey`), or `!` with what the editor does not model
 */
function entry(f: Frame): string {
  if (f.flags.length) return `!${f.flags.join(',')}|${f.instr.trim()}`
  const key = fieldKey(f.instr)
  const target = FOLDED_LINK.exec(key)?.[1]
  return target === undefined ? key : linkKey(target, f.result)
}

/** form-field data as compared: empty elements written either way, a check box's state left out */
function formData(tags: string[]): string {
  return (
    tags
      // a check box's state is the editor's to set (the writer writes it even when unchanged)
      .filter((tag) => !/^<\/?[\w.-]*:?checked\b/.test(tag))
      .map((tag) => tag.replace(/\s+/g, ' ').replace(/ ?(\/?)>$/, '$1>'))
      .join('')
      .replace(/<([^\s/>]+)((?: [^>]*)?)><\/\1>/g, '<$1$2/>')
  )
}

/**
 * Every field of `xml`, by instruction as the editor's model compares them (`fieldKey`); a
 * field the editor does not model (in a text box, inside another's result, locked, a form
 * field, a tracked instruction) is marked with `!` and what it is, its instruction in full;
 * one the XML does not end with `~`.
 */
export function fieldEntries(xml: string): Frame[] {
  const out: Frame[] = []
  const stack: Frame[] = []
  let boxes = 0
  let inCode: false | 'code' | 'deleted' = false
  let inText = false
  let form: string[] | null = null
  let link: { f: Frame; id: string } | null = null
  let depth = 0
  let top = -1
  let row = -1
  const open = (simple: boolean, tag: string, at: number, instr = ''): Frame => {
    const flags: string[] = []
    if (boxes) flags.push('box')
    if (stack.length) flags.push('nested')
    if (/^(?:true|1|on)$/.test(attr(tag, 'fldLock') ?? '')) flags.push('locked')
    const [code, root] = [!simple, stack[0]]
    return { field: '', simple, instr, code, flags, result: '', at, end: at, top, row, root }
  }
  const done = (f: Frame, end: number, field?: string) => {
    f.end = end
    f.field = field ?? entry(f)
    out.push(f)
  }
  const text = (s: string) => {
    const head = stack[innermost(stack, false)]
    if (inCode && head?.code) {
      head.instr += s
      if (inCode === 'deleted' && !head.flags.includes('tracked')) head.flags.push('tracked')
    }
    if (!inText) return
    for (const f of stack) if (!f.code) f.result += s
    if (link) link.f.result += s
  }
  let last = 0
  TOKEN.lastIndex = 0
  for (let m = TOKEN.exec(xml); m; m = TOKEN.exec(xml)) {
    if (m.index > last) text(decode(xml.slice(last, m.index)))
    last = m.index + m[0].length
    const tag = m[0]
    if (m[1] !== undefined) {
      text(m[1])
      continue
    }
    if (form && !/^<\/[\w.-]*:?ffData\s*>$/.test(tag)) {
      form.push(tag)
      continue
    }
    if (tag[1] === '!' || tag[1] === '?') continue
    const close = tag[1] === '/'
    const self = tag.endsWith('/>')
    const name = /^<\/?([^\s/>]+)/.exec(tag)?.[1] ?? ''
    const local = name.slice(name.indexOf(':') + 1)
    if ((local === 'p' || local === 'tbl') && !self) {
      if (close) depth--
      else if (depth++ === 0) [top, row] = [m.index, -1]
    } else if (local === 'tr' && !close && depth === 1) row++
    else if (local === 't') inText = !close && !self
    else if (BOXES.has(local)) {
      if (!self) boxes += close ? -1 : 1
    } else if (local === 'instrText' || local === 'delInstrText')
      inCode = !close && !self ? (local === 'instrText' ? 'code' : 'deleted') : false
    else if (local === 'fldSimple') {
      if (close) {
        const at = innermost(stack, true)
        if (at >= 0) done(stack.splice(at, 1)[0]!, m.index)
      } else {
        const f = open(true, tag, m.index, attr(tag, 'instr') ?? '')
        if (self) done(f, m.index)
        else stack.push(f)
      }
    } else if (local === 'fldChar' && !close) {
      const type = attr(tag, 'fldCharType')
      const at = innermost(stack, false)
      if (type === 'begin') stack.push(open(false, tag, m.index))
      else if (type === 'separate' && at >= 0) stack[at]!.code = false
      else if (type === 'end' && at >= 0) done(stack.splice(at, 1)[0]!, m.index)
    } else if (local === 'ffData' && !close && !self) form = []
    else if (local === 'ffData' && close && form) {
      const head = stack[innermost(stack, false)]
      if (head) head.flags.push(`form ${formData(form)}`)
      form = null
    } else if (local === 'hyperlink' && !self) {
      const id = close ? undefined : attr(tag, 'id')
      if (link) done(link.f, m.index, `@${link.id}`)
      link = id ? { f: { ...open(true, tag, m.index), root: undefined }, id } : null
    }
  }
  // a field the XML does not end (one across paragraphs, one the file never ends)
  for (const f of stack) done(f, f.at, `~${entry(f)}`)
  return out
}

/** the fields of `xml` as compared (`fieldEntries`; links by relationship left out), sorted */
export function fieldSignature(xml: string): string[] {
  return fieldEntries(xml)
    .map((e) => e.field)
    .filter((field) => !field.startsWith('@'))
    .sort()
}

/** multiset difference */
export function minus(a: readonly string[], b: readonly string[]): string[] {
  const left = new Map<string, number>()
  for (const x of b) left.set(x, (left.get(x) ?? 0) + 1)
  return a.filter((x) => {
    const n = left.get(x) ?? 0
    if (n > 0) left.set(x, n - 1)
    return n === 0
  })
}

/**
 * The fields a block of the file must be written with: `fields` (the block's, `fieldEntries`)
 * as the editor's model of the block changed them (`modelBefore`, `modelAfter` by `fieldKey`,
 * links by `linkKey`): a field or link the model removed goes (a locked field and a form field
 * too: the model shows them), a field it made comes; any other stays as it was. A field the
 * writer ends is compared ended.
 */
export function expectedFields(
  fields: readonly string[],
  modelBefore: readonly string[],
  modelAfter: readonly string[],
): string[] {
  const dropped = minus(modelBefore, modelAfter)
  const kept = fields.map(unended).filter((field) => {
    const m = /^!([^|]*)\|(.*)$/s.exec(field)
    const flags = m?.[1] ?? ''
    // the model does not show a field in a text box, in another's result, or tracked
    const shown = !/^(?:box|nested)\b/.test(flags) && !/(?:^|,)tracked(?:,|$)/.test(flags)
    const key = !m ? field : shown ? fieldKey(m[2]!) : null
    if (key === null) return true
    const at = dropped.indexOf(key)
    if (at < 0) return true
    dropped.splice(at, 1)
    return false
  })
  // a link the editor made is not compared: the writer writes it as a link
  return [...kept, ...minus(modelAfter, modelBefore).filter((f) => !isLink(f))]
}

/** a field as compared whether or not its XML ends it (the writer may end one) */
export const unended = (field: string) => field.replace(/^~/, '')

/**
 * What differs between the fields expected and those written (both by `fieldEntries`, links
 * left out), or null.
 */
export function fieldDifference(expected: string[], written: string[]): string | null {
  const lost = minus(expected, written)
  const made = minus(written, expected)
  const strange = [...lost, ...made].find((x) => x.startsWith('!'))
  if (strange) return `a field the editor does not show changed: ${strange.slice(0, 80)}`
  if (lost.length) return `a field lost or changed: ${lost[0]!.slice(0, 80)}`
  if (made.length) return `a field written that the editor did not make: ${made[0]!.slice(0, 80)}`
  return null
}
