// SPDX-License-Identifier: Apache-2.0
// The body's fields after a save (docs/spec/docs-source-roundtrip.md, Every field written
// once): the writer is not changed, the check only reads. Every field of the file is in the
// bytes written, unless the editor's model removed it (a field deleted, its paragraph, its
// table's row or column deleted); a field the model does not show (in a text box, inside
// another's result, a form field, a tracked instruction) is never lost. Else the save
// refuses: nothing is written, the edits stay in the open tab.
import { readSections, type ParsedDocFull } from '@gladoffice/docx-engine'
import { mainPartName, partText } from '@gladoffice/ooxml-repair/word-xml'
import { unzipSync } from 'fflate'
import { blocksToPmDoc, pmDocOptions, type PmNode } from '../convert'
import { fieldRefusal } from './field-refusal'
import { fieldChange, fieldKey, fieldSignature } from './field-signature'

/** the marks a field's pieces carry */
const FIELD_MARKS = new Set(['instrField', 'refField'])
/** the blocks the editor holds as text */
const TEXTBLOCKS = new Set(['docParagraph', 'docHeading', 'docListItem'])

/**
 * The fields a model shows, by instruction (`fieldKey`): a field's pieces side by side are
 * one field, a citation's pieces across paragraphs (one `fieldId`) one too; an index entry
 * marked. A block the editor holds as its markup (a table of contents, a picture block) is
 * left out, with its fields (`opaque`: its docxIndex, or its markup).
 */
function modelFields(doc: PmNode, opaque: (node: PmNode) => void): string[] {
  const out: string[] = []
  const spans = new Set<number>()
  const block = (node: PmNode) => {
    let open: string | null = null
    for (const child of node.content ?? []) {
      const mark = child.marks?.find((m) => FIELD_MARKS.has(m.type))
      if (child.type === 'docXeMark') {
        out.push(fieldKey(`XE "${String(child.attrs?.term ?? '')}"`))
        open = null
        continue
      }
      if (!mark) {
        open = null
        continue
      }
      const attrs = mark.attrs ?? {}
      const instr = String(
        mark.type === 'refField' ? (attrs.instr ?? `REF ${String(attrs.name)}`) : attrs.instr,
      )
      const id = Number(attrs.fieldId)
      const key = `${mark.type}|${instr}|${String(attrs.beginXml ?? '')}|${id}`
      if (key === open) continue
      open = key
      if (Number.isSafeInteger(id) && id > 0) {
        if (spans.has(id)) continue
        spans.add(id)
      }
      out.push(fieldKey(instr))
    }
  }
  const visit = (node: PmNode) => {
    if (TEXTBLOCKS.has(node.type)) block(node)
    else if (node.content) node.content.forEach(visit)
    else opaque(node)
  }
  ;(doc.content ?? []).forEach(visit)
  return out
}

/** multiset difference */
const minus = (a: readonly string[], b: readonly string[]) => {
  const left = new Map<string, number>()
  for (const x of b) left.set(x, (left.get(x) ?? 0) + 1)
  return a.filter((x) => {
    const n = left.get(x) ?? 0
    if (n > 0) left.set(x, n - 1)
    return n === 0
  })
}

/**
 * Refuse `written` (the writer's bytes for a save of `doc` over the file `parsed` was read
 * from) when it lost a field the editor's model did not remove.
 */
export async function checkBodyFields(
  parsed: ParsedDocFull,
  written: Uint8Array,
  doc: PmNode,
): Promise<void> {
  const source = parsed.internal.documentXml
  const names = new Set<string>()
  const rels = unzipSync(written, {
    filter: (f) => (names.add(f.name), f.name === '_rels/.rels'),
  })['_rels/.rels']
  const main = (rels && mainPartName(partText(rels), (p) => names.has(p))) ?? 'word/document.xml'
  const part = unzipSync(written, { filter: (f) => f.name === main })[main]
  const output = part ? partText(part) : ''
  const before = fieldSignature(source)
  const after = fieldSignature(output)
  if (before.join('\n') === after.join('\n')) return

  const xmlOf = (index: number) => {
    const el = parsed.extras.elements[index]
    return el ? source.slice(el.start, el.end) : ''
  }
  // the blocks the editor holds as their markup: one kept keeps its fields (they are compared
  // as any other); one made or made again (a table of contents updated) writes its markup's,
  // read together: a table of contents is one field over one block per line
  const madeXml: string[] = []
  const kept = new Set<number>()
  const modelAfter = modelFields(doc, (node) => {
    if (typeof node.attrs?.genXml === 'string') madeXml.push(node.attrs.genXml)
    else if (typeof node.attrs?.docxIndex === 'number') kept.add(node.attrs.docxIndex)
  })
  const made = fieldSignature(madeXml.join(''))
  // the blocks the editor no longer holds (deleted, or joined into another) and the tables it
  // took rows or columns from: their fields may go with them
  const held = new Map<number, PmNode>()
  const collect = (node: PmNode) => {
    if (typeof node.attrs?.docxIndex === 'number') held.set(node.attrs.docxIndex, node)
  }
  ;(doc.content ?? []).forEach(collect)
  // read together, in the file's order: a field over several blocks is one
  const goneAt = new Set<number>()
  for (const block of parsed.blocks) {
    if (block.hidden || block.docxIndex === null) continue
    const now = held.get(block.docxIndex)
    const narrowed =
      block.type === 'table' &&
      now?.type === 'docTable' &&
      ((now.content?.length ?? 0) < (block.table?.rows.length ?? 0) ||
        (now.content ?? []).some(
          (row, r) => (row.content?.length ?? 0) < (block.table?.rows[r]?.length ?? 0),
        ))
    if (!now || narrowed) goneAt.add(block.docxIndex)
  }
  // a block the file holds as its markup and the editor made again: its fields may go
  const opened = blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed))
  const modelBefore = modelFields(opened, (node) => {
    const index = node.attrs?.docxIndex
    if (typeof index === 'number' && !kept.has(index) && held.has(index)) goneAt.add(index)
  })
  const gone = fieldSignature(
    [...goneAt]
      .sort((a, b) => a - b)
      .map(xmlOf)
      .join(''),
  )
  const change = fieldChange(before, minus(after, made), modelBefore, modelAfter, gone)
  if (change) throw fieldRefusal(`document: ${change}`)
}
