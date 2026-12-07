// SPDX-License-Identifier: Apache-2.0
// The fields a block's XML holds, every one (in a text box and its VML copy, a content
// control, a table cell, one in another's result, a locked one, a form field), for the
// whole-document check (docs/spec/docs-source-roundtrip.md, Every field written once). Read
// token by token, so a slice of a part (a member of a content control, closing tags of its
// control included) reads as well as a whole one. A field's result is the shape's to
// compare: the editor shows it as text where it does not model the field (a table cell).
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
 * convertibleHyperlink): the editor holds it as its link, which the save's checks compare
 */
const FOLDED_LINK = /^\s*HYPERLINK\s+"[^"\\]+"\s*(?:\\o\s+"[^"]*"\s*)?$/

/**
 * A block's fields by instruction, as the editor's model compares them (`fieldKey`); a field
 * the editor does not model (in a text box, inside another's result, locked, a form field, a
 * tracked instruction) is marked with `!` and what it is, its instruction in full; one the
 * block does not end with `~`.
 */
export function fieldSignature(xml: string): string[] {
  const out: string[] = []
  const stack: Frame[] = []
  let boxes = 0
  let inCode: false | 'code' | 'deleted' = false
  let form: string[] | null = null
  const open = (simple: boolean, tag: string, instr = ''): Frame => {
    const flags: string[] = []
    if (boxes) flags.push('box')
    if (stack.length) flags.push('nested')
    if (locked(tag)) flags.push('locked')
    return { simple, instr, code: !simple, flags }
  }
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
      // a check box's state is the editor's to set (the writer writes it even when unchanged)
      if (!/^<\/?[\w.-]*:?checked\b/.test(tag))
        form.push(tag.replace(/\s+/g, ' ').replace(/ ?(\/?)>$/, '$1>'))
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
        if (at >= 0) out.push(entry(stack.splice(at, 1)[0]!))
      } else {
        const f = open(true, tag, decode(attributes(tag).get('w:instr') ?? ''))
        if (self) out.push(entry(f))
        else stack.push(f)
      }
    } else if (local === 'fldChar' && !close) {
      const type = attributes(tag).get('w:fldCharType')
      const at = innermost(stack, false)
      if (type === 'begin') stack.push(open(false, tag))
      else if (type === 'separate' && at >= 0) stack[at]!.code = false
      else if (type === 'end' && at >= 0) out.push(entry(stack.splice(at, 1)[0]!))
    } else if (local === 'ffData' && !close && !self) form = []
    else if (local === 'ffData' && close && form) {
      const top = stack[innermost(stack, false)]
      if (top) top.flags.push(`form ${form.join('')}`)
      form = null
    }
  }
  // a field the block does not end (one across paragraphs, one the file never ends): the
  // shape's and the field count's to compare (the writer may end one)
  for (const f of stack) out.push(`~${entry(f)}`)
  return out.filter((field) => !FOLDED_LINK.test(field)).sort()
}

/**
 * the fields of `before` the save may not have written as `after`: those that differ, unless
 * the editor's model of the block changed the same way (a field it removed, made or edited:
 * `modelBefore`, `modelAfter` by `fieldKey`); a field it does not model never changes. Null
 * when every difference is the editor's.
 */
export function fieldChange(
  before: string[],
  after: string[],
  modelBefore: string[],
  modelAfter: string[],
  /** fields that may go with what holds them (a block or a table row the editor deleted) */
  gone: string[] = [],
): string | null {
  const minus = (a: string[], b: string[]) => {
    const left = new Map<string, number>()
    for (const x of b) left.set(x, (left.get(x) ?? 0) + 1)
    return a.filter((x) => {
      const n = left.get(x) ?? 0
      if (n > 0) left.set(x, n - 1)
      return n === 0
    })
  }
  const ended = (list: string[]) => list.filter((x) => !x.startsWith('~'))
  const open = before.filter((x) => x.startsWith('~')).map((x) => x.slice(1))
  const removed = minus(minus(ended(before), ended(after)), gone)
  // a field the file never ended, ended by the writer
  const added = minus(minus(ended(after), ended(before)), open)
  if (!removed.length && !added.length) return null
  // a locked field the editor deleted (it shows it as any field): its removal is the model's
  const dropped = minus(modelBefore, modelAfter)
  const unexplained = removed.map((x) => {
    const m = /^!locked\|(.*)$/.exec(x)
    const key = m && fieldKey(m[1]!)
    if (!key || !dropped.includes(key)) return x
    dropped.splice(dropped.indexOf(key), 1)
    return null
  })
  const strange = [...unexplained, ...added].find((x) => x?.startsWith('!'))
  if (strange) return `a field the editor does not show changed: ${strange.slice(0, 80)}`
  const lost = minus(
    unexplained.filter((x): x is string => x !== null),
    dropped,
  )
  if (lost.length) return `a field lost or changed: ${lost[0]!.slice(0, 80)}`
  const made = minus(added, minus(modelAfter, modelBefore))
  if (made.length) return `a field written that the editor did not make: ${made[0]!.slice(0, 80)}`
  return null
}
