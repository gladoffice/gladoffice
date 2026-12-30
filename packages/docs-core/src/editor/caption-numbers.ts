// SPDX-License-Identifier: Apache-2.0
// Update Field on the numbers of captions (docs/spec/docs-references-ui.md). A caption in the body
// is a block shown by its fields: its new numbers stand beside its text, for the save to write
// into the fields.
import type { Transaction } from '@tiptap/pm/state'
import {
  parseSeqInstruction,
  patchFieldParagraphXml,
  rewriteSeqResultsXml,
  SeqCounter,
  seqFieldsOfXml,
  type Block,
  type FieldDisplay,
} from '@gladoffice/docx-engine'
import { fieldRuns, isLockedField } from '../ai/field-ops'
import { fieldTextPatch } from './convert/save-patches'
import { xmlOfNode } from './toc-field'

export type FieldNumbers = Array<string | null>

const shownIn = (xml: string) =>
  [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g)]
    .map(([, text]) => text ?? '\t')
    .join('')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')

/** A field paragraph and what the page shows of it with other numbers; null when the two differ. */
export function withFieldNumbers(
  xml: string,
  shown: FieldDisplay,
  numbers: FieldNumbers,
): { xml: string; shown: FieldDisplay } | null {
  let left = shown.left ?? ''
  if (shown.kind !== 'text' || shownIn(xml) !== left) return null
  let runs = shown.runs
  const fields = seqFieldsOfXml(xml)
  const written = fields.map(({ locked, spans, result }, i) => {
    const number = numbers[i] ?? null
    return locked || !spans.length || number === result ? null : number
  })
  for (let i = fields.length - 1; i >= 0; i--) {
    const number = written[i]
    if (number === null) continue
    const at = shownIn(xml.slice(0, fields[i].spans[0][0])).length
    const put = (text: string, from: number) =>
      text.slice(0, from) + number + text.slice(from + fields[i].result.length)
    left = put(left, at)
    let from = 0
    runs = runs?.map((run) => {
      const start = from
      from += run.text.length
      return start <= at && at < from ? { ...run, text: put(run.text, at - start) } : run
    })
  }
  // a number in two looks: the page shows the plain text until the next opening
  if (runs?.map(({ text }) => text).join('') !== left) runs = undefined
  const { runs: _, ...rest } = shown
  return {
    xml: rewriteSeqResultsXml(xml, written),
    shown: { ...rest, left, ...(runs && { runs }) },
  }
}

/**
 * Counts the SEQ fields of the text in order and writes the numbers that changed; how many. A label
 * is left alone where its count cannot be told: a restart at headings, a switch of its own, or a
 * field in a text box, a nested table or an equation.
 */
export function renumberCaptions(tr: Transaction, blocks: Block[]): number {
  const { doc } = tr
  const places: Array<{ pos: number; instrs: string[]; write(numbers: FieldNumbers): boolean }> = []
  const unknown = new Set<string>()
  const leaveAlone = (xml: string) => {
    for (const { instr } of seqFieldsOfXml(xml)) {
      const seq = parseSeqInstruction(instr)
      if (seq) unknown.add(seq.id)
    }
  }
  for (const { pos, end, text, marks, instr } of fieldRuns(doc)) {
    if (!instr || !text) continue
    const write = ([number]: FieldNumbers) => {
      if (!number || number === text || isLockedField(instr)) return false
      tr.replaceWith(pos, end, doc.type.schema.text(number, marks))
      return true
    }
    places.push({ pos, instrs: [String(instr.attrs.instr)], write })
  }
  doc.descendants((node, pos) => {
    const { name } = node.type
    if (name === 'docNestedTable' || name === 'docCellBoxes')
      leaveAlone(xmlOfNode(doc.resolve(pos).node(1), blocks))
    if (name !== 'docProtected') return
    const { genXml, docxIndex, fieldNumbers } = node.attrs
    const display = node.attrs.fieldDisplay as FieldDisplay | null
    const source = xmlOfNode(node, blocks)
    if (display?.kind !== 'text') return leaveAlone(source)
    const fields = seqFieldsOfXml(source)
    if (!fields.length) return
    const write = (numbers: FieldNumbers) => {
      let xml = source
      if (!genXml) {
        let opened = blocks.find((block) => block.docxIndex === docxIndex)?.fieldDisplay
        const numbered = opened && fieldNumbers && withFieldNumbers(xml, opened, fieldNumbers)
        if (numbered) ({ xml, shown: opened } = numbered)
        const typed = fieldTextPatch(node.attrs, opened)
        if (typed) xml = patchFieldParagraphXml(xml, typed)
        if (seqFieldsOfXml(xml).length !== fields.length) return false
      }
      const next = withFieldNumbers(xml, display, numbers)
      if (!next || next.shown.left === display.left) return false
      const now = genXml ? { genXml: next.xml } : { fieldNumbers: numbers }
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...now, fieldDisplay: next.shown })
      return true
    }
    places.push({ pos, instrs: fields.map(({ instr }) => instr), write })
  })
  places.sort((a, b) => a.pos - b.pos)
  const read = places.map(({ instrs, write }) => ({ seqs: instrs.map(parseSeqInstruction), write }))
  for (const seq of read.flatMap(({ seqs }) => seqs))
    if (seq && (seq.unsupported || seq.headingLevel !== null)) unknown.add(seq.id)
  const counter = new SeqCounter()
  const jobs = read.map(({ seqs, write }) => {
    const numbers = seqs.map((seq) => (seq && !unknown.has(seq.id) ? counter.next(seq).text : null))
    return () => write(numbers)
  })
  // from the end, so that the places before stay where they are
  return jobs.reverse().filter((job) => job()).length
}
