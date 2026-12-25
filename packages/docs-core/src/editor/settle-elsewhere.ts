// SPDX-License-Identifier: Apache-2.0
// Accept All and Reject All of the tracked changes the editor does not list, in headers, notes,
// text boxes, sections: they are settled in the file's source, which is read again
// (docs-word-fidelity.md, 10).
import {
  countTrackedChangesXml,
  readSections,
  settleInBody,
  type ParsedDocFull,
} from '@gladoffice/docx-engine'
import type { Node } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { blocksToPmDoc, type pmDocOptions } from './convert'
import { TRACK_IGNORE } from './revision-fields'

/** how many changes the source holds that the editor does not list, by place */
export function changesElsewhere({ changesOutsideBody, internal }: ParsedDocFull) {
  const { documentXml } = internal
  const all = countTrackedChangesXml(documentXml)
  const rest = all && countTrackedChangesXml(settleInBody(documentXml, 'accept'))
  const body = all - rest
  return Object.entries({ ...changesOutsideBody, ...(body && { body }) })
}

export const holdsElsewhere = (parsed: ParsedDocFull) => changesElsewhere(parsed).length > 0

/** the places edited in the text itself: a new section break holds a copy of what it was cut from */
export function editedInText(doc: Node): string[] {
  const made = doc.children.some(({ attrs }) => attrs.genXml?.includes('<w:sectPr'))
  const strips = doc.children.some(({ attrs }) => attrs.cut?.strips)
  return [...(made ? ['sections'] : []), ...(strips ? ['header footer'] : [])]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** `next` wherever `live` still holds what `old` did */
function merged(live: unknown, old: unknown, next: unknown): unknown {
  if (same(live, old)) return next
  if (![live, old, next].every((value) => value && typeof value === 'object')) return live
  const [from, to, now] = [old, next, live] as Record<string, unknown>[]
  if (!same(Object.keys(now!), Object.keys(to!))) return live
  const entries = Object.entries(now!).map(([key, value]) => [
    key,
    merged(value, from![key], to![key]),
  ])
  return Array.isArray(live) ? entries.map(([, value]) => value) : Object.fromEntries(entries)
}

const nodesOf = (block: Node) => {
  const nodes = [{ node: block, at: 0 }]
  block.descendants((node, pos) => void nodes.push({ node, at: pos + 1 }))
  return nodes
}

interface Pair {
  old: Node
  /** undefined: a nested table whose rows all went */
  next?: Node
}
/** the nodes of a block of the file, each beside its own once settled */
function pairsOf(old: Node, next?: Node): Pair[] {
  let i = 0
  return [
    { old, next },
    ...old.children.flatMap((child) => {
      const own = next?.maybeChild(i)?.type === child.type ? next.child(i++) : undefined
      return pairsOf(child, own)
    }),
  ]
}

const cellsOf = (table: Node): string[] =>
  table.attrs.model?.rows.flat().map((cell: unknown) => JSON.stringify(cell)) ?? []

/**
 * The pair of each node the session holds: at its place and as opened, as opened, the next of its
 * type; for a nested table the one it shares most cells with, as one with changes takes no typing.
 */
function pairsFor(nodes: Node[], pairs: Pair[]): (Pair | undefined)[] {
  const key = (node: Node) => node.type.name + JSON.stringify(node.attrs)
  const live = nodes.map(key)
  const free = new Map(pairs.map((pair) => [pair, key(pair.old)]))
  const found = pairs.slice(0, live.length).map((pair, i) => {
    if (free.get(pair) !== live[i]) return undefined
    free.delete(pair)
    return pair
  })
  const take = (i: number, fits: (pair: Pair, opened: string) => boolean) => {
    if (!found[i]) found[i] = [...free].find((entry) => fits(...entry))?.[0]
    if (found[i]) free.delete(found[i])
  }
  live.forEach((is, i) => take(i, (_, opened) => opened === is))
  nodes.forEach((node, i) => {
    const cells = found[i] ? [] : cellsOf(node)
    const shares = ({ old }: Pair) => cellsOf(old).filter((cell) => cells.includes(cell)).length
    const most = cells.length && Math.max(...[...free.keys()].map(shares))
    take(i, (pair) => pair.old.type === node.type && shares(pair) === most)
  })
  return found
}

/**
 * Gives the text boxes, nested tables and tables of the document what the settled source holds,
 * where they still hold what they were opened with. `options`: those the host opened it with.
 */
export function takeSettled(
  tr: Transaction,
  was: ParsedDocFull,
  now: ParsedDocFull,
  options?: (parsed: ParsedDocFull) => ReturnType<typeof pmDocOptions>,
): Transaction {
  tr.setMeta(TRACK_IGNORE, true)
  if (was.internal.documentXml === now.internal.documentXml) return tr
  const [before, after] = [was, now].map((parsed) => {
    const json = blocksToPmDoc(parsed.blocks, readSections(parsed), options?.(parsed))
    const { children } = tr.doc.type.schema.nodeFromJSON(json) as Node
    return new Map(children.map((block) => [block.attrs.docxIndex as number, block]))
  })
  const gone: number[] = []
  tr.doc.forEach((block, offset) => {
    const old = before!.get(block.attrs.docxIndex)
    const next = after!.get(block.attrs.docxIndex)
    if (!old || !next || old.eq(next)) return
    const nodes = nodesOf(block)
    const pairs = pairsFor(
      nodes.map(({ node }) => node),
      pairsOf(old, next),
    )
    nodes.forEach(({ node, at }, i) => {
      const pair = pairs[i]
      if (!pair?.next) {
        // one that was edited since stays: it may be another's
        if (pair && node.type.name === 'docNestedTable' && same(node.attrs, pair.old.attrs))
          gone.push(offset + at)
        return
      }
      for (const [name, value] of Object.entries(node.attrs)) {
        const settled = merged(value, pair.old.attrs[name], pair.next.attrs[name])
        if (!same(settled, value)) tr.setNodeAttribute(offset + at, name, settled)
      }
    })
  })
  // last first: until here attributes alone, which move nothing
  for (const at of gone.reverse()) tr.delete(at, at + 1)
  return tr
}
