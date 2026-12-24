// SPDX-License-Identifier: Apache-2.0
// What the run reader (extractRuns) keeps of a field whose instruction the model does not
// know, or whose code is a plugin's: the code as read (Run.fldCodeXml), so an edit of its
// result writes the field back (docs/spec/docs-citation-fields.md).
import { RESULT_FORMAT_SKIP } from '../parse'
import { NO_FIELD_RESULT } from '../parse-props'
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
  if (kids.filter((k) => nameOf(k) === 'w:fldChar').length < 2) return null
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

/** a field's result `cached`, or what the page shows when the file holds none */
export const resultOr = (cached: string, standIn: string): Pick<Run, 'text' | 'fldStandIn'> =>
  cached ? { text: cached } : { text: standIn, fldStandIn: standIn }

/** the text of a result run without what the reader made up for it: the file gets only what
 * the file had or the user typed */
export function ownText({ text, fldStandIn }: Run): string {
  if (!fldStandIn) return text
  // half a merge field's name, as formatting cuts it, is still made up
  if (text === fldStandIn || (fldStandIn.startsWith('«') && fldStandIn.includes(text))) return ''
  if (text.startsWith(fldStandIn)) return text.slice(fldStandIn.length)
  return text.endsWith(fldStandIn) ? text.slice(0, -fldStandIn.length) : text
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

/** a SET without its bookmark in its result: Word does not draw it, and it goes back as read */
export function hiddenSet(instr: string, nodes: XNode[]): Partial<Run> {
  if (!/^\s*SET\b/.test(instr) || !codeOf(nodes)) return {}
  return { text: NO_FIELD_RESULT, fldCodeXml: nodes.slice(0, -1).map(serializeXNode).join('') }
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
    ...resultOr(cached.map((r) => r.text).join(''), ' '),
    instrField: instr.trim(),
    fldSimple: fldSimpleAttrs(node),
    ...(dirty ? { fldDirty: true } : {}),
  }
}
