// SPDX-License-Identifier: Apache-2.0
// Random ordinary edits of a Word document (tools/roundtrip/README.md, Random edits): what a
// person does with the keyboard and the ribbon, through the editor's own commands. What must
// hold: the saved file opens as the document the editor showed.
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { TextSelection, type Command } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import type { Random } from './random'

/* eslint-disable @typescript-eslint/no-explicit-any -- the checked checkout's modules are loaded by path */
type Any = any

export async function loadEdits(repo: string) {
  const core = `${repo}/packages/docs-core/src/editor`
  const tables: Any = await import(/* @vite-ignore */ `${core}/table-ops.ts`)
  const merged: Any = await import(/* @vite-ignore */ `${core}/merged-cells.ts`)
  const move: Any = await import(/* @vite-ignore */ `${core}/move-block.ts`)
  const breaks: Any = await import(/* @vite-ignore */ `${core}/page-break.ts`)
  const cases: Any = await import(/* @vite-ignore */ `${core}/case-transform.ts`)
  return { tables, merged, move, breaks, cases }
}
type Edits = Awaited<ReturnType<typeof loadEdits>>

interface Text {
  pos: number
  node: PmNode
  parent: PmNode
}

/** the text blocks a person can type in */
function textBlocks(doc: PmNode): Text[] {
  const found: Text[] = []
  doc.descendants((node, pos, parent) => {
    if (node.isTextblock) found.push({ pos, node, parent: parent! })
    return !node.isTextblock
  })
  return found
}

const run = (editor: Editor, command: Command) => command(editor.state, editor.view.dispatch)

/** the caret, a range in one paragraph or a range over some, by `kind` */
function select(editor: Editor, r: Random, kind: 'caret' | 'range' | 'across' | 'start'): boolean {
  const blocks = textBlocks(editor.state.doc)
  if (!blocks.length) return false
  const at = r.int(blocks.length)
  const { pos, node, parent } = blocks[at]!
  // a caret never stands inside a character
  const inside = (block: Text) => {
    const at = block.pos + 1 + r.int(block.node.content.size + 1)
    const { nodeBefore, nodeAfter } = editor.state.doc.resolve(at)
    const halves =
      /[\ud800-\udbff]$/.test(nodeBefore?.text ?? '') &&
      /^[\udc00-\udfff]/.test(nodeAfter?.text ?? '')
    return halves ? at - 1 : at
  }
  let from = inside({ pos, node, parent })
  let to = from
  if (kind === 'start') from = to = pos + 1
  if (kind === 'range') to = inside({ pos, node, parent })
  if (kind === 'across') {
    const last = blocks[Math.min(blocks.length - 1, at + 1 + r.int(3))]!
    if (last.parent !== parent) return false
    to = inside(last)
  }
  if (kind !== 'caret' && kind !== 'start' && from === to) return false
  const { doc, tr } = editor.state
  editor.view.dispatch(
    tr.setSelection(TextSelection.create(doc, Math.min(from, to), Math.max(from, to))),
  )
  return true
}

/** the caret in a random cell, or some cells beside each other selected */
function selectCells(editor: Editor, r: Random, some = false): boolean {
  const { doc, tr } = editor.state
  const tables: number[] = []
  doc.descendants((node, pos) => {
    if (node.type.spec.tableRole === 'table') tables.push(pos)
  })
  if (!tables.length) return false
  const start = r.pick(tables)
  const cells: number[] = []
  doc.nodeAt(start)!.descendants((node, pos) => {
    if (['cell', 'header_cell'].includes(node.type.spec.tableRole)) cells.push(start + 1 + pos)
    return !['cell', 'header_cell'].includes(node.type.spec.tableRole)
  })
  if (!cells.length) return false
  const at = r.int(cells.length)
  if (some) {
    const other = cells[Math.min(cells.length - 1, at + 1)]!
    editor.view.dispatch(tr.setSelection(CellSelection.create(doc, cells[at]!, other)))
  } else editor.view.dispatch(tr.setSelection(TextSelection.near(doc.resolve(cells[at]! + 1))))
  return true
}

const PARAGRAPHS = ['docParagraph', 'docHeading', 'docListItem']
const paragraphs = (editor: Editor, attrs: Record<string, unknown>) =>
  PARAGRAPHS.map((name) => editor.commands.updateAttributes(name, attrs)).some(Boolean)

const WORDS = ['word ', 'Größe', '漢字', 'a & b < c', ' x', 'שלום', '“q”', '\u00a0', 'e\u0301 ']

/** every edit answers false when the document has no place for it */
export const EDITS: Record<string, (editor: Editor, r: Random, by: Edits) => boolean> = {
  type: (editor, r) =>
    select(editor, r, 'caret') &&
    (editor.view.dispatch(editor.state.tr.insertText(r.pick(WORDS))), true),
  replace: (editor, r) =>
    select(editor, r, 'range') &&
    (editor.view.dispatch(editor.state.tr.insertText(r.pick(WORDS))), true),
  enter: (editor, r) => select(editor, r, 'caret') && editor.commands.keyboardShortcut('Enter'),
  lineBreak: (editor, r) =>
    select(editor, r, 'caret') && editor.commands.keyboardShortcut('Shift-Enter'),
  tab: (editor, r) => select(editor, r, 'caret') && editor.commands.keyboardShortcut('Tab'),
  backspace: (editor, r) =>
    select(editor, r, 'start') && editor.commands.keyboardShortcut('Backspace'),
  delete: (editor, r) => select(editor, r, 'range') && editor.commands.deleteSelection(),
  deleteAcross: (editor, r) => select(editor, r, 'across') && editor.commands.deleteSelection(),
  deleteBlock: (editor, r) => {
    const { doc, tr } = editor.state
    if (doc.childCount < 2) return false
    const at = r.int(doc.childCount)
    let pos = 0
    for (let i = 0; i < at; i++) pos += doc.child(i).nodeSize
    editor.view.dispatch(tr.delete(pos, pos + doc.child(at).nodeSize))
    return true
  },
  moveBlock: (editor, r, { move }) =>
    select(editor, r, 'caret') && move.moveBlocks(editor, r.pick([-1, 1])),
  format: (editor, r) =>
    select(editor, r, r.pick(['range', 'across'])) &&
    editor.commands.toggleMark(r.pick(['bold', 'italic', 'underline', 'strike'])),
  font: (editor, r) =>
    select(editor, r, r.pick(['range', 'across'])) &&
    editor.commands.setMark(
      'docTextStyle',
      r.pick<Any>([
        { sizeHalfPoints: 30 },
        { color: 'C00000' },
        { vertAlign: 'superscript' },
        { font: 'Georgia' },
      ]),
    ),
  letterCase: (editor, r, { cases }) =>
    select(editor, r, 'range') && cases.applyCase(editor, r.pick(['upper', 'lower'])),
  align: (editor, r) =>
    select(editor, r, r.pick(['caret', 'across'])) &&
    paragraphs(editor, { align: r.pick(['center', 'right', 'justify']) }),
  spacing: (editor, r) =>
    select(editor, r, 'caret') &&
    paragraphs(editor, r.pick<Any>([{ spaceBefore: 240 }, { spaceAfter: 0 }, { indentLeft: 720 }])),
  pageBreak: (editor, r, { breaks }) =>
    select(editor, r, 'caret') && breaks.insertPageBreak(editor),
  row: (editor, r, { tables }) =>
    selectCells(editor, r) &&
    run(editor, tables.insertRowsOrColumns(1, r.pick(['above', 'below']), 600)),
  column: (editor, r, { tables }) =>
    selectCells(editor, r) &&
    run(editor, tables.insertRowsOrColumns(1, r.pick(['left', 'right']), 600)),
  deleteCells: (editor, r, { tables }) =>
    selectCells(editor, r) &&
    run(editor, tables.deleteCells(r.pick(['row', 'column', 'shiftLeft', 'shiftUp']))),
  mergeCells: (editor, r, { merged }) =>
    selectCells(editor, r, true) && run(editor, merged.mergeCells),
  splitCell: (editor, r, { tables }) =>
    selectCells(editor, r) && run(editor, tables.splitCellsInto(1, 2, false)),
  splitTable: (editor, r, { tables }) =>
    selectCells(editor, r) && run(editor, tables.splitTableAtSelection()),
  cellAlign: (editor, r, { tables }) =>
    selectCells(editor, r) && run(editor, tables.setCellAlignment('center', 'right')),
}

/** One to three edits, some of them recorded as tracked changes; what was done. */
export function editAtRandom(editor: Editor, r: Random, by: Edits): string[] {
  const done: string[] = []
  const names = Object.keys(EDITS)
  const recorder = (editor.storage as Any).trackChanges
  if (recorder && r.chance(0.25)) {
    Object.assign(recorder, { enabled: true, author: 'Round trip' })
    done.push('recording')
  }
  const wanted = 1 + r.int(3)
  let made = 0
  for (let tries = 0; made < wanted && tries < 12; tries++) {
    const name = r.pick(names)
    const before = editor.state.doc
    if (!EDITS[name]!(editor, r, by) || editor.state.doc.eq(before)) continue
    made += 1
    done.push(name)
  }
  return made ? done : []
}

/** What names a block's place in the file it came from, or only how it came to be. */
const SOURCE = new Set([
  'docxIndex',
  'copyOf',
  'cellSource',
  'rowSource',
  'originalStructure',
  'originalFormatting',
  'originalRows',
  'cellPlace',
  'cellMerged',
  'cellBefore',
  'tcPrEdited',
  // numbers counted anew by each open
  'fieldId',
  'place',
  'key',
  'z',
  // the file's own XML, beside the fields the editor reads from it
  'rawRPr',
  'rawTcPr',
  'rawTrPr',
  // a bookmark both halves of a split paragraph name until the save writes it once
  'bookmarks',
  'hiddenBookmarks',
  // read from the text, the theme or the table's grid again
  'bidiInferred',
  'csFont',
  'eastAsiaFont',
  'fontAscii',
  'colWidthsTwips',
  'colwidth',
  'colWidthsPct',
  'widthPct',
  'widthPx',
  'tblFloatWidthPx',
  'tblFixedLayout',
  'clipHeightTwips',
  'caretMarks',
  // the font of an empty line, which a save with new settings of the paragraph leaves out
  'emptyRunFont',
  'emptyRunSize',
  'aiChanged',
  // said once for the file, another way after it is read again: a new table's mark goes to its
  // rows, a comment whose words were deleted becomes a point, a box of page 1 is pinned there
  'blockRevision',
  'cantSplitEdited',
  'commentStarts',
  'commentEnds',
  'textboxes',
  // the first block left of a control over several blocks opens it
  'sdtShell',
])

type Json = Any
/** a tracked change without its number, which each save counts anew */
function withoutId(value: Json): Json {
  // a moved picture or a copied control gets a number of its own
  if (typeof value === 'string' && value.startsWith('<w:'))
    return value.replace(/(<wp:docPr id=")\d+/g, '$1').replace(/<w:id w:val="-?\d+"\/>/g, '')
  const revision = typeof value === 'string' && value.startsWith('{"') ? JSON.parse(value) : value
  if (!revision?.author) return value
  const { id: _id, ...rest } = revision
  const { format, type: _type, ...old } = rest.old ?? {}
  return { ...rest, old: plain({ attrs: { ...old, ...format } }).attrs }
}
/** a document as the reader sees it: no defaults, no places in the file, neighbouring runs joined */
export function plain(json: Json): Json {
  const attrsOf = (attrs: Json = {}) =>
    Object.fromEntries(
      Object.entries(attrs)
        .filter(([key, value]) => value != null && value !== false && !SOURCE.has(key))
        .filter(([key, value]) => key !== 'vAlign' || value !== 'top')
        .map(([key, value]): [string, unknown] => [
          key,
          key === 'old' ? plain({ attrs: value }).attrs : withoutId(value),
        ])
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    )
  const marksOf = (marks: Json[] = []) =>
    marks
      .map((mark) => {
        const { id, ...attrs } = attrsOf(mark.attrs)
        // a revision's number is counted anew
        return {
          type: mark.type,
          attrs: ['ins', 'del', 'rprChange'].includes(mark.type) ? attrs : { id, ...attrs },
        }
      })
      .filter(
        ({ type, attrs }) =>
          type !== 'docTextStyle' || Object.values(attrs).some((v) => v !== undefined),
      )
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  const content: Json[] = []
  // the place behind a shorter row (`w:gridAfter`) holds nothing
  for (const child of json.attrs?.gridGap ? [] : (json.content ?? [])) {
    const next = plain(child)
    const last = content.at(-1)
    if (
      next.text !== undefined &&
      last?.text !== undefined &&
      JSON.stringify(last.marks) === JSON.stringify(next.marks)
    )
      last.text += next.text
    else content.push(next)
  }
  // a table's first row is read as its header row by its look, a cell's side from its paragraphs
  const cell = ['docTableHeader', 'docTableCell'].includes(json.type)
  const { align, ...attrs } = attrsOf(json.attrs)
  return {
    type: cell ? 'docTableCell' : json.type,
    ...(json.text !== undefined ? { text: json.text } : {}),
    attrs: align === undefined || cell ? attrs : { align, ...attrs },
    marks: marksOf(json.marks),
    ...(content.length ? { content } : {}),
  }
}

/** The first place two plain documents differ in, named by its path of node types. */
function firstDifference(a: Json, b: Json, path: string): string {
  if (a?.type !== b?.type) return `${path}: ${a?.type ?? 'nothing'} → ${b?.type ?? 'nothing'}`
  const here = `${path}/${a.type}`
  if (a.text !== b.text) return `${here}: text`
  const attrs = [...new Set([...Object.keys(a.attrs), ...Object.keys(b.attrs)])].filter(
    (key) => JSON.stringify(a.attrs[key]) !== JSON.stringify(b.attrs[key]),
  )
  // the values are the document's own: only where the saves are kept to look at
  const values = process.env.RT_KEEP
    ? attrs.map((key) => ` ⟨${JSON.stringify(a.attrs[key])} → ${JSON.stringify(b.attrs[key])}⟩`)
    : []
  if (attrs.length) return `${here}: ${attrs.join(', ')}${values.join('')}`
  if (JSON.stringify(a.marks) !== JSON.stringify(b.marks)) {
    const names = (json: Json) => json.marks.map((mark: Json) => mark.type).join('+') || 'none'
    if (names(a) !== names(b)) return `${here}: marks ${names(a)} → ${names(b)}`
    const at = a.marks.findIndex((mark: Json, i: number) => {
      return JSON.stringify(mark) !== JSON.stringify(b.marks[i])
    })
    return firstDifference(
      { ...a.marks[at], marks: [] },
      { ...b.marks[at], marks: [] },
      `${here} mark`,
    )
  }
  const [x, y] = [a.content ?? [], b.content ?? []]
  for (let i = 0; i < Math.max(x.length, y.length); i++)
    if (JSON.stringify(x[i]) !== JSON.stringify(y[i])) return firstDifference(x[i], y[i], here)
  return here
}

function bookmarks(json: Json, names = new Set<string>()): Set<string> {
  for (const key of ['bookmarks', 'hiddenBookmarks'])
    for (const name of json.attrs?.[key] ?? []) names.add(name)
  json.content?.forEach((child: Json) => bookmarks(child, names))
  return names
}

/**
 * How the reopened document differs from the edited one, block by block: `before` is the
 * document as opened, whose blocks the edit left must come back exactly.
 */
export function differences(before: PmNode, edited: PmNode, reopened: Json): string[] {
  const names = bookmarks(reopened)
  const gone = [...bookmarks(edited.toJSON())].filter((name) => !names.has(name))
  const lost = gone.length ? [`bookmark lost: ${gone.length}`] : []
  const left = new Set<PmNode>()
  before.forEach((node) => void left.add(node))
  const was: { json: string; plain: Json; left: boolean }[] = []
  edited.forEach((node) => {
    const json = plain(node.toJSON())
    was.push({ json: JSON.stringify(json), plain: json, left: left.has(node) })
  })
  const now = (reopened.content ?? []).map((node: Json) => {
    const json = plain(node)
    return { json: JSON.stringify(json), plain: json }
  })
  let start = 0
  while (start < was.length && start < now.length && was[start]!.json === now[start].json) start++
  let end = 0
  while (
    end < was.length - start &&
    end < now.length - start &&
    was[was.length - 1 - end]!.json === now[now.length - 1 - end].json
  )
    end++
  const old = was.slice(start, was.length - end)
  const got = now.slice(start, now.length - end)
  if (old.length !== got.length) return [...lost, `reopened blocks: ${old.length} → ${got.length}`]
  return [
    ...lost,
    ...new Set(
      old.flatMap((block, i) =>
        block.json === got[i].json
          ? []
          : [
              `reopened ${block.left ? 'untouched' : 'edited'} block: ${firstDifference(block.plain, got[i].plain, '')}`,
            ],
      ),
    ),
  ]
}
