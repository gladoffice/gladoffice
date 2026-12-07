// SPDX-License-Identifier: Apache-2.0
// The fields a part's XML holds, every one (in a text box and its VML copy, a content
// control, a table cell, one in another's result, a locked one, a form field), for the save's
// field checks (docs/spec/docs-source-roundtrip.md, Every field written once). Read token by
// token, so a slice of a part (a member of a content control, closing tags of its control
// included) reads as well as a whole one. A field's result is not compared: the editor shows
// it as text where it does not model the field (a table cell).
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

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<(?:[^>"']|"[^"]*"|'[^']*')*>/g

/** the elements whose fields the editor does not show in the paragraph (a text box, VML) */
const BOXES = new Set(['txbxContent', 'Fallback', 'pict'])

interface Frame {
  simple: boolean
  instr: string
  code: boolean
  flags: string[]
  at: number
}

/** the place of the innermost frame `simple` or not, or -1 */
const innermost = (stack: Frame[], simple: boolean) => {
  for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.simple === simple) return i
  return -1
}

const locked = (tag: string) => /^(?:true|1|on)$/.test(attributes(tag).get('w:fldLock') ?? '')

/** a field as compared: its instruction (`fieldKey`), or `!` with what the editor does not model */
const entry = (f: Frame) =>
  f.flags.length ? `!${f.flags.join(',')}|${f.instr.trim()}` : fieldKey(f.instr)

/**
 * a HYPERLINK field the reader folds into a link (docx-engine parse-props.ts
 * convertibleHyperlink): the editor holds it as its link, and the writer writes a link
 */
const FOLDED_LINK = /^HYPERLINK\s+"([^"\\]+)"\s*(?:\\o\s+"[^"]*"\s*)?$/

/** the target of a field the reader folds into a link, or null */
export const foldedLink = (field: string): string | null =>
  FOLDED_LINK.exec(field.replace(/^~/, ''))?.[1] ?? null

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

const WORD_NAMESPACE =
  /xmlns:([^\s=:"'<>/]+)\s*=\s*["'](?:http:\/\/schemas\.openxmlformats\.org\/wordprocessingml\/2006\/main|http:\/\/purl\.oclc\.org\/ooxml\/wordprocessingml\/main)["']/g

/**
 * `xml` with every prefix of the Word namespace (Transitional or Strict) read as `w:`, so a
 * field is read whatever its prefix (`wml:`, a second prefix beside `w:`); the length of a
 * prefix other than `w` changes offsets, which then count in the text so rewritten
 */
export function wordPrefixed(xml: string): string {
  const prefixes = new Set([...xml.matchAll(WORD_NAMESPACE)].map((m) => m[1]!))
  prefixes.delete('w')
  for (const p of prefixes) {
    const escaped = p.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')
    xml = xml.replace(new RegExp(`(<\\/?|\\s)${escaped}:`, 'g'), '$1w:')
  }
  return xml
}

/** one field: as compared, and the offset of its start in the XML read */
export interface FieldEntry {
  field: string
  at: number
}

/**
 * Every field of `xml` in the order they end, by instruction as the editor's model compares
 * them (`fieldKey`); a field the editor does not model (in a text box, inside another's
 * result, locked, a form field, a tracked instruction) is marked with `!` and what it is, its
 * instruction in full; one the XML does not end with `~`. Links folded into fields included.
 */
export function fieldEntries(source: string): FieldEntry[] {
  const xml = wordPrefixed(source)
  const out: FieldEntry[] = []
  const stack: Frame[] = []
  let boxes = 0
  let inCode: false | 'code' | 'deleted' = false
  let form: string[] | null = null
  const open = (simple: boolean, tag: string, at: number, instr = ''): Frame => {
    const flags: string[] = []
    if (boxes) flags.push('box')
    if (stack.length) flags.push('nested')
    if (locked(tag)) flags.push('locked')
    return { simple, instr, code: !simple, flags, at }
  }
  const done = (f: Frame, prefix = '') => out.push({ field: prefix + entry(f), at: f.at })
  const code = (s: string) => {
    const top = stack[innermost(stack, false)]
    if (!inCode || !top?.code) return
    top.instr += s
    if (inCode === 'deleted' && !top.flags.includes('tracked')) top.flags.push('tracked')
  }
  let last = 0
  TOKEN.lastIndex = 0
  for (let m = TOKEN.exec(xml); m; m = TOKEN.exec(xml)) {
    if (m.index > last) code(decode(xml.slice(last, m.index)))
    last = m.index + m[0].length
    const tag = m[0]
    if (m[1] !== undefined) {
      code(m[1])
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
    if (BOXES.has(local)) {
      if (!self) boxes += close ? -1 : 1
    } else if (local === 'instrText' || local === 'delInstrText')
      inCode = !close && !self ? (local === 'instrText' ? 'code' : 'deleted') : false
    else if (local === 'fldSimple') {
      if (close) {
        const at = innermost(stack, true)
        if (at >= 0) done(stack.splice(at, 1)[0]!)
      } else {
        const f = open(true, tag, m.index, decode(attributes(tag).get('w:instr') ?? ''))
        if (self) done(f)
        else stack.push(f)
      }
    } else if (local === 'fldChar' && !close) {
      const type = attributes(tag).get('w:fldCharType')
      const at = innermost(stack, false)
      if (type === 'begin') stack.push(open(false, tag, m.index))
      else if (type === 'separate' && at >= 0) stack[at]!.code = false
      else if (type === 'end' && at >= 0) done(stack.splice(at, 1)[0]!)
    } else if (local === 'ffData' && !close && !self) form = []
    else if (local === 'ffData' && close && form) {
      const top = stack[innermost(stack, false)]
      if (top) top.flags.push(`form ${formData(form)}`)
      form = null
    }
  }
  // a field the XML does not end (one across paragraphs, one the file never ends)
  for (const f of stack) done(f, '~')
  return out
}

/** the fields of `xml` as compared (`fieldEntries`), links folded into fields left out, sorted */
export function fieldSignature(xml: string): string[] {
  return fieldEntries(xml)
    .map((e) => e.field)
    .filter((field) => foldedLink(field) === null)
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
 * as the editor's model of the block changed them (`modelBefore`, `modelAfter` by `fieldKey`):
 * a field the model removed goes (a locked one and a form field too: the model shows them), a
 * field it made comes; any other stays as it was. A field the writer ends is compared ended.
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
  return [...kept, ...minus(modelAfter, modelBefore)]
}

/** a field as compared whether or not its XML ends it (the writer may end one) */
export const unended = (field: string) => field.replace(/^~/, '')

/**
 * What differs between the fields expected and those written (both by `fieldEntries`, links
 * folded into fields left out), or null.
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
