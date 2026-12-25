// SPDX-License-Identifier: Apache-2.0
// Accept All and Reject All of the tracked changes the editor does not list, in headers, notes,
// text boxes, sections: they are settled in the file's source, which is read again
// (docs-word-fidelity.md, 10).
import {
  countTrackedChangesXml,
  readSections,
  settleInBody,
  type ParsedDocFull,
  type TableCell,
  type TableModel,
} from '@gladoffice/docx-engine'
import type { Node } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { blocksToPmDoc, type pmDocOptions } from './convert'
import { isTypedIn } from './convert/pm-table-model'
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

type Mode = 'accept' | 'reject'

const isNested = (node: Node) => node.type.name === 'docNestedTable'

/** the nodes of a block, without the nested tables, which are known by their `place` */
const nodesOf = (block: Node) => {
  const nodes = [{ node: block, at: 0 }]
  block.descendants((node, pos) => void (isNested(node) || nodes.push({ node, at: pos + 1 })))
  return nodes
}

/** which cells of a nested table settling leaves, counted through its rows */
function cellsLeft({ rows, rowRevisions }: TableModel, mode: Mode): number[] {
  const goes = (change?: { kind: string; over?: unknown } | null) =>
    mode === 'accept' ? change?.kind === 'del' : change?.kind === 'ins' || !!change?.over
  const stays = rows.flatMap((row, r) =>
    row.map((cell) => !cell.gridGap && !goes(rowRevisions?.[r]) && !goes(cell.cellRevision)),
  )
  return [...stays.keys()].filter((i) => stays[i])
}

/**
 * What a nested table becomes: what its own in the file did, with the cells typed in put back.
 * As it is when its cells cannot be told: Reject after Shift cells down.
 */
function settledTable(live: TableModel, opened: TableModel, next: TableModel, mode: Mode) {
  const left = cellsLeft(opened, mode)
  const [now, was] = [live, opened].map(({ rows }) => rows.flat())
  if (same(live, opened)) return next
  if (next.rows.flat().filter((cell) => !cell.gridGap).length !== left.length) return live
  const settled = (cell: TableCell): TableCell => {
    const at = cell.gridGap ? undefined : left.shift()
    if (at === undefined || same(now![at]!.paras, was![at]!.paras)) return cell
    return { ...cell, paras: now![at]!.paras, richParas: undefined }
  }
  return { ...next, rows: next.rows.map((row) => row.map(settled)) }
}

interface Pair {
  old: Node
  /** undefined: a nested table whose rows all went */
  next?: Node
}
/** the nodes of a block of the file, each beside its own once settled; nested tables go to `nested` */
function pairsOf(pair: Pair, mode: Mode, nested: Map<string, Pair>): Pair[] {
  let i = 0
  const inside = pair.old.children.flatMap((old) => {
    const { model } = old.attrs
    const goes = isNested(old) && !cellsLeft(model, mode).length
    const next =
      !goes && pair.next?.maybeChild(i)?.type === old.type ? pair.next.child(i++) : undefined
    if (!isNested(old)) return pairsOf({ old, next }, mode, nested)
    if (goes || next) nested.set(old.attrs.place, { old, next })
    return []
  })
  return [pair, ...inside]
}

/**
 * The pair of each node the session holds: at its place and as opened, as opened, the next of its
 * type.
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
  mode: Mode,
  options?: (parsed: ParsedDocFull) => ReturnType<typeof pmDocOptions>,
): Transaction {
  tr.setMeta(TRACK_IGNORE, true)
  if (was.internal.documentXml === now.internal.documentXml) return tr
  const [before, after] = [was, now].map((parsed) => {
    const json = blocksToPmDoc(parsed.blocks, readSections(parsed), options?.(parsed))
    const { children } = tr.doc.type.schema.nodeFromJSON(json) as Node
    return new Map(children.map((block) => [block.attrs.docxIndex as number, block]))
  })
  const nested = new Map<string, Pair>()
  tr.doc.forEach((block, offset) => {
    const old = before!.get(block.attrs.docxIndex)
    const next = after!.get(block.attrs.docxIndex)
    if (!old || !next || old.eq(next)) return
    const nodes = nodesOf(block)
    const pairs = pairsFor(
      nodes.map(({ node }) => node),
      pairsOf({ old, next }, mode, nested),
    )
    nodes.forEach(({ node, at }, i) => {
      const pair = pairs[i]
      if (!pair?.next) return
      for (const [name, value] of Object.entries(node.attrs)) {
        const settled = merged(value, pair.old.attrs[name], pair.next.attrs[name])
        if (!same(settled, value)) tr.setNodeAttribute(offset + at, name, settled)
      }
    })
  })
  const gone: number[] = []
  tr.doc.descendants((node, pos) => {
    const pair = isNested(node) && nested.get(node.attrs.place)
    const { model } = node.attrs
    if (!pair || !isTypedIn(model, pair.old.attrs.model)) return
    if (!pair.next) return void gone.push(pos)
    const { model: next, place } = pair.next.attrs
    tr.setNodeAttribute(pos, 'model', settledTable(model, pair.old.attrs.model, next, mode))
    tr.setNodeAttribute(pos, 'place', place)
  })
  // last first: until here attributes alone, which move nothing
  for (const at of gone.reverse()) tr.delete(at, at + 1)
  return tr
}
