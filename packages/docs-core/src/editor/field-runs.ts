// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Mark, Node as PmNode } from '@tiptap/pm/model'
import { keptRun } from './convert/run-kept'
import { fieldMarks, hasFieldFlag } from './field-codes'

/** marks that never carry over onto an inserted field result */
const NO_INHERIT = new Set([
  'instrField',
  'refField',
  'comment',
  'bookmark',
  'ins',
  'del',
  'link',
  'docSym',
  'ctrlCheckbox',
  'inlineSdt',
  'docPtab',
  'revisionOriginal',
  'rprChange',
])

export function inheritedMarks(doc: PmNode, pos: number): readonly Mark[] {
  const $pos = doc.resolve(pos)
  const neighbour = $pos.nodeBefore ?? $pos.nodeAfter
  if (!neighbour?.isText) return []
  return neighbour.marks.filter((m) => !NO_INHERIT.has(m.type.name))
}

export interface FieldRun {
  pos: number
  end: number
  text: string
  marks: readonly Mark[]
  /** the result spans several text nodes (formatting applied to part of it) */
  split: boolean
  instr: Mark | undefined
  ref: Mark | undefined
  locked: boolean
}

/**
 * one entry per field: adjacent text nodes carrying an equal field mark are the same field. A
 * tracked deletion is no part of it: it stays for Reject, and Word does not count it.
 */
export function fieldRuns(doc: PmNode): FieldRun[] {
  const out: FieldRun[] = []
  doc.descendants((node, pos) => {
    const empty = !node.isText
    const own = fieldMarks(node)
    // a w:fldSimple without a result has no run, so no format of its own
    const plain = empty && own.length && !keptRun(node.attrs).fldFormat
    const marks = plain ? [...inheritedMarks(doc, pos), ...own] : own
    const instr = marks.find((m) => m.type.name === 'instrField')
    const ref = marks.find((m) => m.type.name === 'refField')
    const mark = instr ?? ref
    if (!mark || node.marks.some((m) => m.type.name === 'del')) return true
    const prev = out[out.length - 1]
    if (prev && !empty && prev.end === pos && (prev.instr ?? prev.ref)!.eq(mark)) {
      prev.end += node.nodeSize
      prev.text += node.text ?? ''
      prev.split = true
    } else {
      out.push({
        pos,
        end: pos + node.nodeSize,
        text: node.text ?? '',
        marks,
        split: false,
        instr,
        ref,
        locked: [mark.attrs.code, mark.attrs.simple, keptRun(node.attrs).fldXml].some((xml) =>
          hasFieldFlag(xml, 'fldLock'),
        ),
      })
    }
    return true
  })
  return out
}
