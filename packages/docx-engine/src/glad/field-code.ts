// SPDX-License-Identifier: Apache-2.0
// What the run reader (extractRuns) keeps of a field whose instruction the model does not
// know, or whose code is a plugin's: the code as read (Run.fldCodeXml), so an edit of its
// result writes the field back (docs/spec/docs-citation-fields.md).
import { REF_INSTR_RE, RESULT_FORMAT_SKIP } from '../parse'
import { MERGEFIELD_INSTR_RE, SIMPLE_INLINE_FIELD_RE } from '../parse-props'
import type { Run } from '../types'
import {
  attrsOf,
  childrenOf,
  escapeXmlAttr,
  findChild,
  nameOf,
  serializeXNode,
  type XNode,
} from '../xml-utils'
import { dropdownResultOf } from './dropdown-text'
import { modeledField } from './markers'

const SEPARATE = '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'

/** a run with several field characters (begin, w:instrText, separate, end as siblings) as one
 * run per child, in order; null for any other run */
export function fieldCharParts(node: XNode): XNode[] | null {
  const kids = childrenOf(node)
  const chars = kids.filter((k) => nameOf(k) === 'w:fldChar').length
  if (chars < 2 && !(chars && kids.some((k) => nameOf(k) === 'w:t'))) return null
  const rPr = kids.filter((k) => nameOf(k) === 'w:rPr')
  return kids
    .filter((k) => nameOf(k) !== 'w:rPr')
    .map((k) => ({ ...node, [nameOf(node)!]: [...rPr, k] }) as XNode)
}

/** header and footer fields kept as fields: the page finds a STYLEREF's text itself, and an edit
 * writes a date back as a field */
export const HF_FIELD_RE = /^\s*(?:STYLEREF|DATE|TIME)\b/

/** whether one field run can hold the header field (`code` to its separate, `result` after it) */
export function heldAsHfField(instr: string, code: string, result: string): boolean {
  if (!HF_FIELD_RE.test(instr) || /<w:t[\s>]/.test(code)) return false
  const shown = result.split('</w:r>').filter((run) => /<w:t[\s>]/.test(run))
  return new Set(shown.map((run) => /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(run)?.[0])).size < 2
}

/** the code, begin through separate, of the field whose runs `nodes` are; `closed` gives a
 * field without a result a separate. Null when the field began in another paragraph. */
function codeOf(nodes: XNode[], closed = false): string | null {
  let depth = 0
  let code = ''
  for (const node of nodes) {
    const type = attrsOf(findChild(node, 'w:fldChar') ?? {})['w:fldCharType']
    if (type === 'begin') depth++
    if (depth === 0) return null
    if (type === 'end' && --depth === 0) return closed ? code + SEPARATE : null
    code += serializeXNode(node)
    if (type === 'separate' && depth === 1) return code
  }
  return null
}

/** the code of the field whose runs `nodes` are, for its result runs */
export function keptCode(nodes: XNode[]): Pick<Run, 'fldCodeXml'> {
  const code = codeOf(nodes)
  return code ? { fldCodeXml: code } : {}
}

/** fields that show something without a result, or that the reader makes something else of */
const SHOWN_WITHOUT_RESULT = /^\s*(?:HYPERLINK|FORMCHECKBOX|FORMDROPDOWN|EQ)\b/i

/** a run without text, in an index entry's slot */
export const MARKER = { text: '', xeTerm: '' }

/** a field that shows no words, as one marker written back as read: one without a result
 * (`cached`: its result runs), and a SET whose result Word does not draw; null for any other */
export function emptyField(instr: string, nodes: XNode[], cached: Run[]): Run | null {
  if (!/^\s*SET\b/.test(instr) && cached.some((r) => r.text || r.image || r.math)) return null
  const simple = nameOf(nodes[0]!) === 'w:fldSimple'
  return !simple && SHOWN_WITHOUT_RESULT.test(instr) ? null : wholeField(instr, nodes)
}

/** a field as one marker written back as read; null for one begun in another paragraph */
export function wholeField(instr: string, nodes: XNode[]): Run | null {
  if (nameOf(nodes[0]!) !== 'w:fldSimple' && !codeOf(nodes, true)) return null
  const fldXml = nodes.map(serializeXNode).join('')
  return { ...MARKER, instrField: instr.trim(), fldXml }
}

/** what the page shows for a field without a result, which is no text; '' for any other run */
export function emptyFieldLabel({ fldXml, instrField = '' }: Partial<Run>): string {
  const merge = fldXml && MERGEFIELD_INSTR_RE.exec(instrField)
  if (merge) return `«${merge[1] ?? merge[2]}»`
  const ref = fldXml && REF_INSTR_RE.exec(instrField)
  return ref ? (ref[1] ?? ref[2]!) : ''
}

/** a legacy dropdown: its chosen entry (Word writes the field without a result), its list in
 * the code as read */
export function dropdownField(
  begin: XNode | null,
  nodes: XNode[],
  cached: string,
): Pick<Run, 'text' | 'fldCodeXml'> {
  const ffData = findChild(findChild(begin ?? {}, 'w:fldChar') ?? {}, 'w:ffData')
  const list = findChild(ffData ?? {}, 'w:ddList')
  const code = codeOf(nodes, true)
  return {
    text: (list && dropdownResultOf(list)) ?? cached,
    ...(code ? { fldCodeXml: code } : {}),
  }
}

/** the result runs of a field that runs on past its paragraph (a form field around a table):
 * the first keeps the code of one the model does not know, and the writer writes no end for a
 * 'begin' part, which stays where the file has it. A result in several revisions keeps none. */
export function openFieldRuns(
  cached: Run[],
  instr: string,
  nodes: XNode[],
  revisions: number,
): Run[] {
  const code = codeOf(nodes)
  const [first, ...rest] = cached
  if (!first || !code || revisions > 1 || modeledField(instr)) return cached
  if (/^\s*(?:TOC|INDEX|BIBLIOGRAPHY)\b/i.test(instr)) return cached
  return [
    { ...first, instrField: instr.trim(), fldCodeXml: code, zoteroFieldPart: 'begin' },
    ...rest,
  ]
}

/** a result in which one run is a tracked deletion and another is not: one run cannot hold it, so
 * a table cell shows its runs as text, and the save that would write them so is refused
 * (field-check.ts); in the body such a paragraph is not edited */
export function partlyDeleted(instr: string, revs: Set<Pick<Run, 'del'> | undefined>): boolean {
  if (revs.size < 2 || SIMPLE_INLINE_FIELD_RE.test(instr)) return false
  const deleted = [...revs].filter((rev) => rev?.del).length
  return deleted > 0 && deleted < revs.size
}

/** a w:fldSimple's attributes but its instruction (w:fldLock...), as read */
export const fldSimpleAttrs = (node: XNode): string =>
  Object.entries(attrsOf(node))
    .filter(([k]) => k !== 'w:instr' && k !== 'w:dirty')
    .map(([k, v]) => ` ${k}="${escapeXmlAttr(v)}"`)
    .join('')

/** a w:fldSimple with an instruction the model does not know as one run, its result `cached`;
 * null when one text run cannot hold that result (INCLUDEPICTURE's picture, a tracked change) */
export function otherSimpleField(
  node: XNode,
  instr: string,
  cached: Run[],
  rev?: Pick<Run, 'ins' | 'del'>,
): Run | null {
  if (!instr.trim()) return null
  if (cached.some((r) => r.image || r.math || r.ins !== rev?.ins || r.del !== rev?.del)) return null
  const dirty = /^(?:true|1)$/.test(attrsOf(node)['w:dirty'] ?? '')
  return {
    ...Object.fromEntries(
      Object.entries(cached[0] ?? {}).filter(([k]) => !RESULT_FORMAT_SKIP.has(k)),
    ),
    text: cached.map((r) => r.text).join('') || ' ',
    instrField: instr.trim(),
    fldSimple: fldSimpleAttrs(node),
    ...(dirty ? { fldDirty: true } : {}),
  }
}
