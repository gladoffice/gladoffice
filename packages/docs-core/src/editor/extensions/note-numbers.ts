// SPDX-License-Identifier: Apache-2.0
// The notes keep counting when a mark is put in, moved or taken out, whatever the command
// (docs-word-fidelity.md, 5, Numbers).
import { Extension } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import {
  readSections,
  sectionSettingsFromXml,
  type Block,
  type ParsedDoc,
  type Run,
  type SectionSettings,
} from '@gladoffice/docx-engine'
import type { NoteKind } from '../../note-format'
import { TRACK_IGNORE } from '../revision-fields'
import { PHASED_APPEND } from '../streaming-tail-guard'

/** on the transaction that writes the numbers */
export const NOTE_NUMBERS = 'noteNumbers'

interface NoteNumbersStorage {
  /** the opened file: its sections say where the numbers start, and start again */
  file: ParsedDoc | null
  /** a mark changed since the file was opened: what is still to load has other numbers than read */
  edited: boolean
}

declare module '@tiptap/core' {
  interface Storage {
    noteNumbers: NoteNumbersStorage
  }
}

type NoteRef = Pick<NonNullable<Run['noteRef']>, 'kind' | 'id' | 'customMark'>

/** the marks of a block whose model has no runs, such as the caption beside a kept picture */
const refsIn = (xml: string): NoteRef[] =>
  [...xml.matchAll(/<w:(footnote|endnote)Reference\b[^>]*>/g)].flatMap(([tag, kind]) => {
    const id = /\bw:id=["']([^"']+)/.exec(tag)?.[1]
    const own = /\bw:customMarkFollows=["'](?:1|true|on)["']/.test(tag)
    return id ? { kind: kind as NoteKind, id, ...(own && { customMark: '' }) } : []
  })

/** the note references of a block that is drawn as read, or of a table in a cell */
export function noteRefsOf(block: Pick<Block, 'runs' | 'table'> & Partial<Block>): NoteRef[] {
  const { runs, table, originalXml } = block
  if (!runs && !table) return refsIn(originalXml ?? '')
  const all: Run[] = [...(runs ?? [])]
  const walk = (inner: typeof table): void => {
    for (const cell of inner?.rows.flat() ?? []) {
      for (const p of cell.richParas ?? []) all.push(...p.runs)
      cell.nestedTables?.forEach(walk)
    }
  }
  walk(table)
  return all.flatMap(({ noteRef }) => noteRef ?? [])
}

/** whether an edit puts in or takes out a mark, a section's end or a block drawn as read; a document that is loaded has its numbers as read */
function changesMarks(tr: Transaction): boolean {
  if (tr.getMeta('addToHistory') === false) return false
  // set by setContent alone
  if (tr.getMeta('preventUpdate') !== undefined) return false
  let found = false
  const look = (doc: PmNode, from: number, to: number) =>
    doc.nodesBetween(from, to, ({ type, attrs, nodeSize }, pos) => {
      const whole = from <= pos || to >= pos + nodeSize
      found ||=
        type.name === 'docNoteRef' ||
        (whole && (type.name === 'docProtected' || !!attrs.sectionBreak))
      return !found
    })
  tr.steps.forEach((step, i) =>
    step.getMap().forEach((oldFrom, oldTo, from, to) => {
      look(tr.docs[i]!, oldFrom, oldTo)
      look(tr.docs[i + 1] ?? tr.doc, from, to)
    }),
  )
  return found
}

/** Numbers the marks as the reader does (noteNumbersOf in docx-engine): from the start number of
 *  their section, anew where it says so, and a note marked twice once. */
function numbered({ doc, tr, storedMarks }: EditorState, file: ParsedDoc | null) {
  const sections = file ? readSections(file) : []
  const breaks = new Map(sections.slice(0, -1).map((s) => [s.lastBlockIndex, s.settings]))
  const blocks = new Map(file?.blocks.map((block) => [block.docxIndex, block]))
  const count = { footnote: 0, endnote: 0 }
  const numbers = new Map<string, number>()
  // a section's properties stand at its end
  let open: { kind: NoteKind; id: string; pos?: number }[] = []
  const close = (settings?: SectionSettings) => {
    for (const kind of ['footnote', 'endnote'] as const) {
      const props = { ...file?.settingsNoteProps?.[kind], ...settings?.[`${kind}Pr`] }
      if (props.numRestart === 'eachSect') count[kind] = 0
      for (const { id, pos, kind: own } of open) {
        if (own !== kind) continue
        const key = `${kind}:${id}`
        const num = numbers.get(key) ?? (props.numStart ?? 1) + count[kind]++
        numbers.set(key, num)
        if (pos === undefined) continue
        const { attrs } = doc.nodeAt(pos)!
        if (attrs.num !== num) tr.setNodeMarkup(pos, undefined, { ...attrs, num })
      }
    }
    open = []
  }
  const kept = (block?: Parameters<typeof noteRefsOf>[0]) => {
    for (const { kind, id, customMark } of block ? noteRefsOf(block) : [])
      if (customMark === undefined) open.push({ kind, id })
  }
  const read = ({ type, attrs }: PmNode, pos: number) => {
    if (type.name === 'docProtected') kept(blocks.get(attrs.docxIndex ?? attrs.copyOf))
    else if (type.name === 'docNestedTable') kept({ table: attrs.model })
    // a label: a mark of its own, or of a note the file lacks
    else if (type.name === 'docNoteRef' && attrs.label === null)
      open.push({ kind: attrs.kind, id: String(attrs.id), pos })
  }
  doc.forEach((block, offset) => {
    read(block, offset)
    block.descendants((node, pos) => read(node, offset + 1 + pos))
    const { docxIndex, sectionBreak, genXml } = block.attrs
    if (!sectionBreak && block.type.name !== 'docProtected') return
    if (breaks.has(docxIndex)) close(breaks.get(docxIndex))
    else if (genXml?.includes('<w:sectPr')) close(sectionSettingsFromXml(genXml))
  })
  close(sections.at(-1)?.settings)
  if (!tr.docChanged) return null
  if (storedMarks) tr.setStoredMarks(storedMarks)
  return tr.setMeta(TRACK_IGNORE, true).setMeta(NOTE_NUMBERS, true)
}

export const NoteNumbers = Extension.create<object, NoteNumbersStorage>({
  name: 'noteNumbers',
  // after Track Changes, which puts deleted marks back
  priority: 40,
  addStorage: () => ({ file: null, edited: false }),
  addProseMirrorPlugins() {
    const { storage } = this
    return [
      new Plugin({
        appendTransaction: (transactions, _old, state) => {
          const has = (meta: string) => transactions.some((tr) => tr.getMeta(meta) !== undefined)
          if (has('preventUpdate')) storage.edited = false
          const changed = transactions.some(changesMarks)
          storage.edited ||= changed
          // Undo gives back the numbers of what was there, not of what came later
          const late = storage.edited && (has(PHASED_APPEND) || has('history$'))
          const tr = changed || late ? numbered(state, storage.file) : null
          // else the tail's guard refuses a number in the last block, and nothing follows it
          return tr && has(PHASED_APPEND) ? tr.setMeta(PHASED_APPEND, true) : tr
        },
      }),
    ]
  },
})
