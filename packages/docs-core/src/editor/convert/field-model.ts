// SPDX-License-Identifier: Apache-2.0
// What the editor's model shows of fields, for the save's field checks (field-check.ts,
// around-check.ts; docs/spec/docs-source-roundtrip.md, Every field written once): small and
// plain, so the save worker gets it in place of the whole document.
import type { PmNode } from '../convert'
import { fieldKey } from './field-signature'

/** the marks a field's pieces carry */
const FIELD_MARKS = new Set(['instrField', 'refField'])
/** the blocks the editor holds as text */
const TEXTBLOCKS = new Set(['docParagraph', 'docHeading', 'docListItem'])

/** what the model shows of some blocks: their fields (`fieldKey`) and link targets */
interface Shown {
  fields: string[]
  links: string[]
}

export interface FieldModel {
  /**
   * the blocks of the file the model holds, by docxIndex: what it shows of them, or null for
   * a block it holds as markup made again (a table of contents updated)
   */
  held: [number, Shown | null][]
  /** the fields of the blocks the model made */
  made: string[]
  /** the markup of the blocks the model made, or made again, in order */
  madeXml: string[]
  /** the note references, in order: the file's note id, or null for a new note */
  notes: { footnote: (string | null)[]; endnote: (string | null)[] }
}

/**
 * The fields and links the model shows in `nodes`: a field's pieces side by side are one
 * field, a citation's pieces across paragraphs (one `fieldId`) one too; an index entry
 * marked; a link's text side by side one link.
 */
function shownIn(nodes: readonly PmNode[]): Shown {
  const out: Shown = { fields: [], links: [] }
  const spans = new Set<number>()
  const block = (node: PmNode) => {
    let open: string | null = null
    let link: string | null = null
    for (const child of node.content ?? []) {
      const href = child.marks?.find((m) => m.type === 'link')?.attrs?.href
      const now = typeof href === 'string' ? href : null
      if (now !== null && now !== link) out.links.push(now)
      link = now
      if (child.type === 'docXeMark') {
        out.fields.push(fieldKey(`XE "${String(child.attrs?.term ?? '')}"`))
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
      out.fields.push(fieldKey(instr))
    }
  }
  const visit = (node: PmNode) => {
    if (TEXTBLOCKS.has(node.type)) block(node)
    else node.content?.forEach(visit)
  }
  nodes.forEach(visit)
  return out
}

/** what the model `doc` shows of fields */
export function fieldModel(doc: PmNode): FieldModel {
  const held = new Map<number, PmNode[]>()
  const made: PmNode[] = []
  const madeXml: string[] = []
  const notes: FieldModel['notes'] = { footnote: [], endnote: [] }
  const markup = (node: PmNode) => {
    if (typeof node.attrs?.genXml === 'string') madeXml.push(node.attrs.genXml)
  }
  const refs = (node: PmNode) => {
    if (node.type === 'docNoteRef') {
      const kind = node.attrs?.kind === 'endnote' ? 'endnote' : 'footnote'
      const id = node.attrs?.id
      notes[kind].push(typeof id === 'string' ? id : null)
    }
    node.content?.forEach(refs)
  }
  const visit = (node: PmNode) => {
    const index = node.attrs?.docxIndex
    if (typeof index === 'number') held.set(index, [...(held.get(index) ?? []), node])
    else if (TEXTBLOCKS.has(node.type) || !node.content) made.push(node)
    else node.content.forEach(visit)
    markup(node)
  }
  ;(doc.content ?? []).forEach(visit)
  refs(doc)
  return {
    held: [...held].map(([index, nodes]) => [
      index,
      nodes.some((n) => typeof n.attrs?.genXml === 'string') ? null : shownIn(nodes),
    ]),
    made: shownIn(made).fields,
    madeXml,
    notes,
  }
}
