// SPDX-License-Identifier: Apache-2.0
/** A document's own copy pasted back into it (docs/spec/docs-native-clipboard.md). */
import { Fragment, Slice, type Node as PmNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { InlineSdt } from '@gladoffice/docx-engine'
import { mapNodes, namedCopy } from './math-clipboard'

type WithBody = 'footnote' | 'endnote' | 'comment'
type Named = WithBody | 'bookmark' | 'control' | 'inlineControl'
type Rename = (kind: Named, id: string) => string | null
const NO_PLACE = { docxIndex: null, cellSource: null, cellBefore: false, cellSdt: null }

/** keys of pasted copies of inline controls, above those a file's own get (InlineSdt.key) */
let copiedKey = 1e9
const withoutId = (sdtPr: string) => sdtPr.replace(/<w:id\s[^>]*\/>/, '')
const controlOf = (node: PmNode | null) =>
  node?.marks.find((mark) => mark.type.name === 'inlineSdt')?.attrs as InlineSdt | undefined
const controlKeys = (sdt?: InlineSdt): string[] =>
  sdt ? [String(sdt.key), ...controlKeys(sdt.parent)] : []

/**
 * A copied node as a new one: no place in the opened file (a protected block names the block it
 * comes from), no revision ids, and its notes, comments, bookmarks and content controls under
 * what `rename` gives. `inPlace`: it is of a block that keeps its place.
 */
function renewed(node: PmNode, rename: Rename, inPlace = false): PmNode {
  const list = (kind: Named, ids: unknown) => {
    const kept = ((ids as string[] | null) ?? []).flatMap((id) => rename(kind, id) ?? [])
    return kept.length ? kept : null
  }
  // a control in a line whose original the document still holds comes along without its id
  const inline = (sdt: InlineSdt): InlineSdt => {
    const key = Number(rename('inlineControl', String(sdt.key)))
    const pr = key === sdt.key ? sdt.pr : withoutId(sdt.pr)
    return { ...sdt, key, pr, ...(sdt.parent ? { parent: inline(sdt.parent) } : {}) }
  }
  const marks = node.marks.flatMap((mark) => {
    if (mark.type.name === 'inlineSdt') return mark.type.create(inline(mark.attrs as InlineSdt))
    if (mark.type.name === 'ctrlCheckbox')
      return rename('control', mark.attrs.sdtPr)
        ? mark
        : mark.type.create({ sdtPr: withoutId(mark.attrs.sdtPr) })
    if (mark.attrs.id && !inPlace) return mark.type.create({ ...mark.attrs, id: null, move: null })
    if (mark.type.name !== 'comment') return mark
    // a mark holds its ids in text order: 10 before 9
    const ids = list(
      'comment',
      String(mark.attrs.ids)
        .split(' ')
        .sort((a, b) => +a - +b),
    )
    return ids ? mark.type.create({ ids: ids.join(' ') }) : []
  })
  if (node.isText) return node.mark(marks)
  const from = node.attrs
  const noId = (revision: object | null) =>
    revision && !inPlace ? { ...revision, id: undefined } : revision
  const attrs = {
    ...from,
    ...(inPlace ? {} : { ...NO_PLACE, copyOf: from.docxIndex ?? from.copyOf }),
    sdtShell:
      from.sdtShell && !from.sdtShell.includes('"group":')
        ? rename('control', from.sdtShell)
        : null,
    bookmarks: list('bookmark', from.bookmarks),
    hiddenBookmarks: list('bookmark', from.hiddenBookmarks),
    commentStarts: list('comment', from.commentStarts),
    commentEnds: list('comment', from.commentEnds),
    blockRevision: noId(from.blockRevision),
    rowRevision: noId(from.rowRevision),
    pPrChange: from.pPrChange && JSON.stringify(noId(JSON.parse(from.pPrChange))),
  }
  const id = node.type.name === 'docNoteRef' && rename(from.kind, String(from.id))
  return node.type.create(id ? { ...attrs, id } : attrs, node.content, marks)
}

const BOOKMARKS = ['bookmarks', 'hiddenBookmarks'] as const

/** The bookmarks on paragraphs that hold something. */
function filledBookmarks(content: Fragment): Set<string> {
  const names = new Set<string>()
  content.descendants((node) => {
    if (node.isTextblock && node.childCount)
      for (const key of BOOKMARKS) for (const name of node.attrs[key] ?? []) names.add(name)
  })
  return names
}

/**
 * The bookmarks a pasted copy brings follow it, as in Word: they go from the line that cutting
 * the text left empty, and, when the text joined a paragraph (`at` is in it), onto that one.
 */
export function moveBookmarks(tr: Transaction, content: Fragment, at: number): void {
  const moved = filledBookmarks(content)
  if (!moved.size) return
  for (const key of BOOKMARKS) {
    const homeless = new Set<string>(content.firstChild!.attrs[key])
    tr.doc.descendants((node, pos) => {
      const names = node.attrs[key] as string[] | null | undefined
      if (!names) return
      if (node.childCount) names.forEach((name) => homeless.delete(name))
      else if (names.some((name) => moved.has(name))) {
        const rest = names.filter((name) => !moved.has(name))
        tr.setNodeAttribute(pos, key, rest.length ? rest : null)
      }
    })
    const $at = tr.doc.resolve(at)
    if (homeless.size && $at.parent.isTextblock)
      tr.setNodeAttribute($at.before(), key, [...($at.parent.attrs[key] ?? []), ...homeless])
  }
}

/**
 * transformPasted: the editor's own latest copy when the pasted HTML names it and still has its
 * text, else null. Of what the document still holds, a note or comment gets the id `copyBody`
 * gives its copy, and a bookmark or content control stays with the original, unless the
 * bookmark's text was cut (moveBookmarks). A comment on several paragraphs needs both its ends.
 */
export function ownCopy(
  view: EditorView,
  copyBody: (kind: WithBody, id: string, rename: Rename) => string | null,
  tracked: boolean,
): Slice | null {
  const copy = namedCopy(view)
  if (!copy) return null
  const { content, openStart, openEnd } = copy
  const loneEnds = new Set<string>()
  content.descendants(({ attrs }) => {
    for (const id of [...(attrs.commentStarts ?? []), ...(attrs.commentEnds ?? [])])
      if (!loneEnds.delete(id)) loneEnds.add(id)
  })
  const names = new Map<string, string | null>()
  const held = new Set<string>()
  const filled = filledBookmarks(content)
  // what the paste takes the place of is not held; Track Changes keeps it, marked
  const { doc } = tracked ? view.state : view.state.tr.deleteSelection()
  doc.descendants((node) => {
    renewed(node, (kind, name) => {
      const cut = kind === 'bookmark' && !node.childCount && filled.has(name)
      if (!cut) held.add(kind + name)
      return name
    })
  })
  const { $from, $to } = view.state.selection
  // text pasted into the control it was copied from is that control's text
  const after = controlKeys(controlOf($to.nodeAfter))
  const inside = controlKeys(controlOf($from.nodeBefore)).filter((key) => after.includes(key))
  const rename: Rename = (kind, name) => {
    if (kind === 'comment' && loneEnds.has(name)) return null
    if (!held.has(kind + name) || (kind === 'inlineControl' && inside.includes(name))) return name
    if (kind === 'bookmark' || kind === 'control') return null
    if (!names.has(kind + name))
      names.set(
        kind + name,
        kind === 'inlineControl' ? String(++copiedKey) : copyBody(kind, name, rename),
      )
    return names.get(kind + name)!
  }
  const pasted = content.content.map((block) => {
    const { docxIndex, sdtShell } = block.attrs
    // a cut table is still the opened file's, whose bytes hold the controls around its cells'
    // paragraphs; not in another table or list, nor out of a control over several blocks
    const inPlace =
      block.type.name === 'docTable' &&
      $from.depth <= 1 &&
      docxIndex !== null &&
      !doc.children.some(({ attrs }) => attrs.docxIndex === docxIndex) &&
      !sdtShell?.includes('"group":')
    return mapNodes(Fragment.from(block), (node) => renewed(node, rename, inPlace)).firstChild!
  })
  return new Slice(Fragment.from(pasted), openStart, openEnd)
}
