// SPDX-License-Identifier: Apache-2.0
// Does the written file have the fields the document holds? (docs/spec/docs-source-roundtrip.md,
// Every field written once). The check only reads; a save that lost one refuses. What the person
// deleted, the document no longer holds.
import {
  convertibleHyperlink,
  decodeEntities as decode,
  type HeaderFooter,
  PAGE_MARK,
  type Run,
  type SaveOptions,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import { sameBytes } from '@gladoffice/platform/same-bytes'
import { strFromU8, unzipSync } from 'fflate'
import type { PmNode } from '../convert'
import { keptRun } from './run-kept'
import { fieldRefusal } from './field-refusal'

/** the header and footer reader keeps page numbers and running heads; any other field is text */
const HF_MODELED = /^(?:PAGE|NUMPAGES|STYLEREF|DATE|TIME)\b/i
const PAGE = /^(?:locked )?PAGE\b/i

/** a field's markup, and the text its result shows */
const MARK =
  /<(?:[\w.-]+:)?(instrText|delInstrText|t)\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[\w.-]+:)?\1>)|<(\/?)(?:[\w.-]+:)?(fldChar|fldSimple)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g

const attr = (attrs: string, name: string) =>
  new RegExp(`(?:^|\\s)(?:[\\w.-]+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs)

const valueOf = (attrs: string, name: string) => {
  const m = attr(attrs, name)
  return m ? decode(m[1] ?? m[2] ?? '') : undefined
}

interface Field {
  /** its instruction, `locked ` before that of a locked one; a link as its target alone */
  code: string
  /** the text of its result */
  text: string
}
interface Open extends Field {
  simple: boolean
  /** before its separate mark: what comes is its instruction */
  inCode: boolean
  locked: boolean
}

const linkCode = (href: unknown) => `HYPERLINK "${String(href)}"`

/** an instruction as it is compared: white space collapsed outside quotes only, as a quoted
 * target keeps its own; without the merge fields in a rule, which the editor holds as «Name» */
function codeKey(instr: string, locked?: boolean): string {
  const code = instr
    .replace(/«[^»]*»/g, '')
    .trim()
    .replace(/("[^"]*")|\s+/g, (_, quoted?: string) => quoted ?? ' ')
  const link = convertibleHyperlink(code)
  return code && (locked ? 'locked ' : '') + (link ? linkCode(link.href) : code)
}

/** the fields of a part, in the order they end, and its text outside of them */
export function readFields(xml: string): { fields: Field[]; loose: string } {
  const out: Field[] = []
  let loose = ''
  const stack: Open[] = []
  const end = (at: number) => {
    const { code, text, locked } = stack.splice(at, 1)[0]!
    const key = codeKey(decode(code), locked)
    if (key) out.push({ code: key, text })
  }
  const innermost = (simple: boolean) => stack.map((f) => f.simple).lastIndexOf(simple)
  for (const [, name, text = '', close, field, attrs = ''] of xml.matchAll(MARK)) {
    if (name === 't') {
      if (!stack.length) loose += text
      for (const f of stack) if (!f.inCode) f.text += text
      continue
    }
    if (name) {
      const top = stack.at(-1)
      if (top?.inCode) top.code += text
      continue
    }
    const locked = /^(?:true|1|on)$/.test(valueOf(attrs, 'fldLock') ?? '')
    if (field === 'fldSimple') {
      if (!close)
        stack.push({
          simple: true,
          inCode: false,
          code: valueOf(attrs, 'instr') ?? '',
          locked,
          text: '',
        })
      if (close || attrs.trimEnd().endsWith('/')) {
        const at = innermost(true)
        if (at >= 0) end(at)
      }
      continue
    }
    const type = valueOf(attrs, 'fldCharType')
    const at = innermost(false)
    if (type === 'begin') stack.push({ simple: false, inCode: true, code: '', locked, text: '' })
    else if (type === 'separate' && at >= 0) stack[at]!.inCode = false
    else if (type === 'end' && at >= 0) end(at)
  }
  // a field the part never ends counts as one
  while (stack.length) end(stack.length - 1)
  return { fields: out, loose }
}

/** the links a part's `w:hyperlink` elements go to (its relationships `rels`), as `codeKey` */
function writtenLinks(xml: string, rels: string): string[] {
  const targets = new Map<string, string>()
  for (const [tag] of rels.matchAll(/<(?:[\w.-]+:)?Relationship\b[^>]*>/g))
    targets.set(valueOf(tag, 'Id') ?? '', valueOf(tag, 'Target') ?? '')
  return [...xml.matchAll(/<(?:[\w.-]+:)?hyperlink\b([^>]*)>/g)].flatMap(([, attrs]) => {
    // a link within the document (`HYPERLINK "#x"`) is written as `w:anchor="x"`
    const anchor = valueOf(attrs!, 'anchor')
    const target =
      targets.get(valueOf(attrs!, 'id') ?? '') ?? (anchor === undefined ? undefined : '')
    if (target === undefined) return []
    return [linkCode(`${target}${anchor === undefined ? '' : `#${anchor}`}`)]
  })
}

/** the codes of the fields each part's text holds in the editor, by the part's name; `numbered`: the
 * kinds, header or footer, of which no edit took a page number out */
export type HeldFields = Partial<Record<string, string[]>>

/** one field in several runs is those with its id, or without one those with its code */
function codeOf(run: Partial<Run>, seen = new Set<unknown>()): string[] {
  const ref = run.refField && `REF ${run.refField} \\h`
  const code = run.link?.field
    ? linkCode(run.link.href)
    : codeKey(run.instrField ?? run.refInstr ?? ref ?? '', run.fldLock)
  const id = run.zoteroFieldId ?? code
  // a check box typed over goes, as in Word
  const typedOver = /^FORMCHECKBOX\b/.test(code) && !/[☐☒]/.test(run.text ?? '')
  if (!code || typedOver || seen.has(id)) return []
  seen.add(id)
  // kept as read: the fields in its code too
  const read = run.fldCodeXml ?? run.fldXml
  return read ? readFields(read).fields.map((f) => f.code) : [code]
}

function bodyCodes(node: PmNode, seen: Set<unknown>): string[] {
  const { text } = node
  const runs = (node.marks ?? []).map(({ type, attrs = {} }): Partial<Run> => {
    if (type === 'link') return { link: attrs as unknown as Run['link'] }
    if (!/^(?:instr|ref)Field$/.test(type)) return {}
    const code = attrs.instr ?? `REF ${String(attrs.name)} \\h`
    const zoteroFieldId = (attrs.fieldId as number | null) ?? undefined
    const fldCodeXml = attrs.code as string | undefined
    return { ...keptRun(attrs), text, instrField: String(code), fldCodeXml, zoteroFieldId }
  })
  const boxes = (node.attrs?.textboxes ?? node.attrs?.boxes ?? []) as TextboxDisplay[]
  runs.push(...boxes.flatMap((box) => box.paras.flatMap((para) => para.runs)))
  return [
    ...codeOf(keptRun(node.attrs)),
    ...runs.flatMap((run) => codeOf(run, seen)),
    ...(node.content ?? []).flatMap((child) => bodyCodes(child, seen)),
  ]
}

/** what the document holds at a save with `options` */
export function heldFields(doc: PmNode, options: SaveOptions = {}): HeldFields {
  const notes = (list: SaveOptions['footnotes']) => {
    const seen = new Set<unknown>()
    return list?.flatMap((n) => (n.richParas ?? []).flat().flatMap((run) => codeOf(run, seen)))
  }
  return {
    document: bodyCodes(doc, new Set()),
    footnotes: notes(options.footnotes),
    endnotes: notes(options.endnotes),
    numbered: (['header', 'footer'] as const).filter((kind) => {
      const edits = [options[kind], options[`${kind}First`], options[`${kind}Even`]]
      for (const edit of options.sectionHf ?? []) if (edit.kind === kind) edits.push(edit.hf)
      return edits.every((hf) => hf === undefined || keepsNumber(hf))
    }),
  }
}

/** an accepted or rejected change may have taken a number that the edited lines still show */
const keepsNumber = (hf: HeaderFooter): boolean =>
  !hf.revisionsResolved?.length &&
  (!!hf.pageNumber || JSON.stringify([hf.text, hf.paras]).includes(PAGE_MARK))

const FIELD_MARKUP = ['fldChar', 'fldSimple', 'instrText']
const relsOf = (part: string) => part.replace(/([^/]*)$/, '_rels/$1.rels')

/**
 * Refuses `written` (the writer's bytes for a save of the file `source`, as opened) when a part
 * has fewer of a code of the file's than the document `held` there. The editor holds the fields
 * of a header, a footer, a comment and an edited note as their text alone: there a field is lost
 * when that text has come to stand outside a field.
 */
export function checkFields(source: Uint8Array, written: Uint8Array, held: HeldFields): void {
  // the writer's unchanged-file path returns the file as it was
  if (sameBytes(source, written)) return
  const before = unzipSync(source, { filter: (f) => /\.xml$/i.test(f.name) })
  const parts = new Map<string, string>()
  for (const [name, bytes] of Object.entries(before)) {
    const xml = strFromU8(bytes)
    if (FIELD_MARKUP.some((mark) => xml.includes(mark))) parts.set(name, xml)
  }
  if (!parts.size) return
  const wanted = new Set([...parts.keys()].flatMap((name) => [name, relsOf(name)]))
  const after = unzipSync(written, { filter: (f) => wanted.has(f.name) })
  const text = (name: string) => (after[name] ? strFromU8(after[name]) : '')
  for (const [name, xml] of parts) {
    const out = text(name)
    if (out === xml) continue
    const had = readFields(xml)
    const has = readFields(out)
    const written = [...has.fields.map((f) => f.code), ...writtenLinks(out, text(relsOf(name)))]
    const lost = (codes: string[]) => {
      const left = new Map<string, number>()
      for (const code of written) left.set(code, (left.get(code) ?? 0) + 1)
      return codes.filter((code) => {
        const n = left.get(code) ?? 0
        left.set(code, n - 1)
        return n <= 0
      })
    }
    const codes = had.fields.map((f) => f.code)
    const known = new Set(codes)
    const kind = /^word\/([a-z]+)\d*\.xml$/i.exec(name)?.[1]?.toLowerCase() ?? ''
    const gone = lost((held[kind] ?? []).filter((code) => known.has(code)))
    // of several numbers the person may have taken one out, and its digit alone says nothing
    const number = codes.find((code) => PAGE.test(code))
    if (out && number && held.numbered?.includes(kind) && !written.some((code) => PAGE.test(code)))
      gone.push(number)
    if (kind !== 'document') {
      const missing = new Set(lost(codes).filter((code) => !HF_MODELED.test(code)))
      const times = (s: string, part: string) => s.split(part).length
      // a field without text shows nobody its loss: a header that still has text lost it
      const asText = ({ text }: Field) =>
        text
          ? times(has.loose, text) > times(had.loose, text)
          : /^(?:header|footer)$/.test(kind) && has.loose
      gone.push(...had.fields.filter((f) => missing.has(f.code) && asText(f)).map((f) => f.code))
    }
    if (gone[0]) throw fieldRefusal(`${name}: ${gone[0].slice(0, 80)}`)
  }
}
