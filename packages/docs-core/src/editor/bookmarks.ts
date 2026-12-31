// SPDX-License-Identifier: Apache-2.0
import type { Node } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'

export function bookmarkNames(node: Node): string[] {
  return node.isInline
    ? (node.marks.find((m) => m.type.name === 'bookmark')?.attrs.names ?? [])
    : [...(node.attrs.bookmarks ?? []), ...(node.attrs.hiddenBookmarks ?? [])]
}

export function markBookmarks(tr: Transaction, from: number, to: number, names: string[]) {
  if (!names.length || from >= to) return
  const type = tr.doc.type.schema.marks.bookmark!
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isInline) return
    const all = [...new Set([...bookmarkNames(node), ...names])]
    tr.addMark(Math.max(from, pos), Math.min(to, pos + node.nodeSize), type.create({ names: all }))
  })
}

export function addBookmark(tr: Transaction, from: number, to: number, name: string) {
  const at = tr.doc.resolve(from)
  if (from !== to && (from !== at.start() || to !== at.end())) {
    markBookmarks(tr, from, to, [name])
    return
  }
  const key = name.startsWith('_') ? 'hiddenBookmarks' : 'bookmarks'
  tr.setNodeAttribute(at.before(), key, [...(at.parent.attrs[key] ?? []), name])
}

type Range = { pos: number; from: number; to: number; inline: boolean }

/** Intermediate paragraphs need no marks. Only the first and last marked positions count. */
export function bookmarkRanges(doc: Node) {
  const found = new Map<string, Range>()
  doc.descendants((node, pos) => {
    for (const name of bookmarkNames(node)) {
      const range = found.get(name)
      const inset = node.isInline ? 0 : 1
      if (!range)
        found.set(name, {
          pos,
          from: pos + inset,
          to: pos + node.nodeSize - inset,
          inline: node.isInline,
        })
      else if (node.isInline) range.to = pos + node.nodeSize
    }
  })
  return found
}

/** Settled changes can leave a mark round a whole paragraph, which the reader gives as its anchor. */
export function anchorWholeParagraphs(tr: Transaction) {
  for (const [name, { from, to, inline }] of bookmarkRanges(tr.doc)) {
    const at = tr.doc.resolve(from)
    if (!inline || from !== at.start() || to !== at.end()) continue
    dropMarks(tr, from, to, name)
    addBookmark(tr, from, to, name)
  }
}

export const userBookmarks = (doc: Node) =>
  [...bookmarkRanges(doc).keys()].filter((name) => !name.startsWith('_'))

function dropMarks(tr: Transaction, from: number, to: number, name: string) {
  const type = tr.doc.type.schema.marks.bookmark!
  tr.doc.nodesBetween(from, to, (node, at) => {
    const names = bookmarkNames(node)
    if (!node.isInline || !names.includes(name)) return
    const rest = names.filter((n) => n !== name)
    if (rest.length) tr.addMark(at, at + node.nodeSize, type.create({ names: rest }))
    else tr.removeMark(at, at + node.nodeSize, type)
  })
}

export function deleteBookmark(tr: Transaction, name: string) {
  const range = bookmarkRanges(tr.doc).get(name)
  if (!range || name.startsWith('_')) return
  const { pos, from, to, inline } = range
  if (!inline) {
    const rest = tr.doc.nodeAt(pos)!.attrs.bookmarks.filter((n: string) => n !== name)
    tr.setNodeAttribute(pos, 'bookmarks', rest.length ? rest : null)
    return pos
  }
  dropMarks(tr, from, to, name)
  return tr.doc.resolve(from).before()
}
