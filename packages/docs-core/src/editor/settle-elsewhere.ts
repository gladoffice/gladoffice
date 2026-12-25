// SPDX-License-Identifier: Apache-2.0
// Accept All and Reject All of the tracked changes the editor does not list, in headers, notes,
// text boxes, sections: they are settled in the file's source, which is read again
// (docs-word-fidelity.md, 10).
import {
  countTrackedChangesXml,
  readSections,
  settleInBody,
  type FindHits,
  type ParsedDocFull,
  type Run,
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

/** How many hits the text boxes and nested tables of `was` held that are replaced in `now`. */
export function takenHits(was: Node, now: Node, hits: FindHits): number {
  const inValue = (old: unknown, next: unknown): number => {
    if (same(old, next) || ![old, next].every((value) => value && typeof value === 'object'))
      return 0
    if (!Array.isArray(old) || typeof old[0]?.text !== 'string')
      return Object.entries(old!).reduce(
        (sum, [key, value]) => sum + inValue(value, (next as Record<string, unknown>)[key]),
        0,
      )
    const [before, after] = [old, next].map((runs) => hits(liveLine(runs as Run[])))
    // a field, a lock or another's insertion keeps its own; a new text that holds the old is no rest
    const again = before!.some(({ text }) => hits(text).length)
    return before!.length - (again ? 0 : after!.length)
  }
  let count = 0
  was.descendants((node, pos) => {
    count += inValue(node.attrs, now.nodeAt(pos)!.attrs)
  })
  return count
}
/** a line of a text box or nested table, without what is struck */
export const liveLine = (runs: Run[]) => runs.map((run) => (run.del ? '' : run.text)).join('')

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

/** the pair of each node the session holds: at its place and as opened, as opened, the next of its type */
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
  nodes.forEach(({ type }, i) => take(i, ({ old }) => old.type === type))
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
