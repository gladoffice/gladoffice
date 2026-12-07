// SPDX-License-Identifier: Apache-2.0
// What the editor's model shows of fields, for the save's field checks (field-check.ts,
// around-check.ts; docs/spec/docs-source-roundtrip.md, Every field written once): small and
// plain, so the save worker gets it in place of the whole document.
import type { PmNode } from '../convert'
import { fieldKey, linkKey } from './field-signature'
import { tableRowSignatures } from './pm-table-model'

/** the marks a field's pieces carry */
const FIELD_MARKS = new Set(['instrField', 'refField'])
/** the blocks the editor holds as text */
const TEXTBLOCKS = new Set(['docParagraph', 'docHeading', 'docListItem'])

/** a block of the body as the model holds it, in order */
export interface ModelBlock {
  /** the file's block it holds (docxIndex), or null for one the editor made */
  index: number | null
  /** its fields (`fieldKey`) and links (`linkKey`) */
  shown: string[]
  /** the markup it is written as, made again (a table of contents line, an equation) */
  xml: string | null
  /** a table's rows of the file the editor deleted, by their place in the file */
  deletedRows: number[]
}

export interface FieldModel {
  blocks: ModelBlock[]
  /** the note references, in order: the file's note id, or null for a new note */
  notes: { footnote: (string | null)[]; endnote: (string | null)[] }
}

/**
 * The fields and links the model shows in `nodes`: a field's pieces side by side are one
 * field, a citation's pieces across paragraphs (one `fieldId`) one too; an index entry
 * marked; a link's text side by side one link.
 */
function shownIn(nodes: PmNode[]): string[] {
  const out: string[] = []
  const links: [string, string][] = []
  const spans = new Set<number>()
  const block = (node: PmNode) => {
    let open: string | null = null
    let link: string | null = null
    for (const child of node.content ?? []) {
      const href = child.marks?.find((m) => m.type === 'link')?.attrs?.href
      const now = typeof href === 'string' ? href : null
      if (now !== null && now !== link) links.push([now, ''])
      if (now !== null) links.at(-1)![1] += child.text ?? ''
      link = now
      if (child.type === 'docXeMark') {
        out.push(fieldKey(`XE "${String(child.attrs?.term ?? '')}"`))
        open = null
        continue
      }
      const mark = child.marks?.find((m) => FIELD_MARKS.has(m.type))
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
    else node.content?.forEach(visit)
  }
  nodes.forEach(visit)
  return [...out, ...links.map(([href, text]) => linkKey(href, text))]
}

/**
 * the rows of the file a table node no longer holds, when every row it holds is one of them,
 * in order, by its text
 */
function deletedRows(node: PmNode): number[] {
  const original = node.attrs?.originalRows as string[] | null | undefined
  if (!original || !node.content || node.content.length >= original.length) return []
  const text = (signature: string) => JSON.stringify((JSON.parse(signature) as unknown[])[2])
  const now = tableRowSignatures(node).map(text)
  const gone: number[] = []
  original.forEach((row, i) => text(row) !== now[i - gone.length] && gone.push(i))
  return gone.length + now.length === original.length ? gone : []
}

/** what the model `doc` shows of fields */
export function fieldModel(doc: PmNode): FieldModel {
  const blocks: ModelBlock[] = []
  const notes: FieldModel['notes'] = { footnote: [], endnote: [] }
  const refs = (node: PmNode) => {
    if (node.type === 'docNoteRef') {
      const kind = node.attrs?.kind === 'endnote' ? 'endnote' : 'footnote'
      const id = node.attrs?.id
      notes[kind].push(typeof id === 'string' ? id : null)
    }
    node.content?.forEach(refs)
  }
  // the nodes of a block; one the editor split (Enter) is one block, where it first is
  const nodes = new Map<ModelBlock, PmNode[]>()
  const byIndex = new Map<number, ModelBlock>()
  const visit = (node: PmNode) => {
    const index = node.attrs?.docxIndex
    const held = typeof index === 'number'
    if (!held && !TEXTBLOCKS.has(node.type) && node.content) return node.content.forEach(visit)
    const xml = typeof node.attrs?.genXml === 'string' ? node.attrs.genXml : null
    const same = held && xml === null ? byIndex.get(index) : undefined
    if (same) return nodes.get(same)!.push(node)
    const block: ModelBlock = {
      index: held ? index : null,
      shown: [],
      xml,
      deletedRows: held ? deletedRows(node) : [],
    }
    if (held && xml === null) byIndex.set(index, block)
    nodes.set(block, [node])
    blocks.push(block)
  }
  ;(doc.content ?? []).forEach(visit)
  for (const [block, list] of nodes) block.shown = shownIn(list)
  refs(doc)
  return { blocks, notes }
}
