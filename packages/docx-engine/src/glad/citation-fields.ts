// SPDX-License-Identifier: Apache-2.0
/**
 * Reference-manager citation fields (docs/spec/docs-citation-fields.md). Zotero, EndNote,
 * Mendeley, Citavi and others keep each citation and bibliography as a complex field
 * (`ADDIN ZOTERO_ITEM CSL_CITATION {json}`, `ADDIN EN.CITE` with a nested `ADDIN
 * EN.CITE.DATA` whose begin character carries the record in w:fldData, ...). The result
 * is the visible text and stays editable; the field code (begin through separate) is
 * the plugin's data: the parser keeps its runs as read (Run.fldCodeXml) and the writer
 * writes them back.
 */

import { decodeEntities } from '../parse-xml-text'

/** The instruction of a citation or bibliography field of a reference manager. */
export const PLUGIN_CITATION_FIELD_RE =
  /^\s*(?:ADDIN\s+)?(?:(?:ZOTERO_|CSL_)(?:ITEM|BIBL|TEMP)\b|CSL_CITATION\b|EN\.CITE\b|EN\.REFLIST\b|Mendeley\s|CITAVI|PAPERS2_|RW\.CITE)/i

/**
 * The fields whose runs belong together by an id in the editor (Run.zoteroFieldId): one that
 * keeps its result's runs, Word's own CITATION too, or two mail-merge rules side by side would
 * else be written as other fields than they were.
 */
export const RUN_GROUP_FIELD_RE = new RegExp(
  `${PLUGIN_CITATION_FIELD_RE.source}|` +
    /^\s*(?:CITATION\s+\S|(?:NEXT|NEXTIF|SKIPIF|MERGEREC|MERGESEQ|ASK|FILLIN|SET)(?=\s|$))/.source,
  'i',
)

const TOKEN_RE =
  /<w:fldChar\b[^>]*?\bw:fldCharType=["'](begin|separate|end)["'][^>]*>|<w:instrText\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:instrText>)/g

/**
 * The code of every outermost citation field whose separate character lies in `xml` (a
 * paragraph), in document order: its own instruction joined across its w:instrText runs
 * (nested fields left out) and the offsets of its begin and separate characters.
 */
export function citationFieldSpans(
  xml: string,
): Array<{ instr: string; start: number; end: number }> {
  const out: Array<{ instr: string; start: number; end: number }> = []
  let depth = 0
  let field: { instr: string; begin: number; separated: boolean } | null = null
  for (const m of xml.matchAll(TOKEN_RE)) {
    if (m[1] === undefined) {
      if (field && depth === 1 && !field.separated) field.instr += decodeEntities(m[2] ?? '')
      continue
    }
    if (m[1] === 'begin') {
      if (++depth === 1) field = { instr: '', begin: m.index, separated: false }
    } else if (m[1] === 'separate') {
      if (depth === 1 && field && !field.separated) {
        field.separated = true
        if (PLUGIN_CITATION_FIELD_RE.test(field.instr))
          out.push({ instr: field.instr, start: field.begin, end: m.index })
      }
    } else if (depth > 0 && --depth === 0) field = null
  }
  return out
}

/** Whether a citation of `instrs` (the fields of `xml`) has no separate character here: there
 * is no whole code to keep, so the paragraph stays as it was read. */
export const codelessPluginCitation = (xml: string, instrs: string[]): boolean =>
  instrs.some((instr) => PLUGIN_CITATION_FIELD_RE.test(instr)) &&
  citationFieldSpans(xml).length === 0
