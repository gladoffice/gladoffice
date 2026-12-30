// SPDX-License-Identifier: Apache-2.0
// Accept All and Reject All of the tracked changes the editor does not list, in headers, notes,
// text boxes, sections: they are settled in the file's source, which is read again
// (docs-word-fidelity.md, 10).
import {
  countChanges,
  readSections,
  settledNested,
  settleInBody,
  type ParsedDocFull,
  type TableCell,
  type TableModel,
} from '@gladoffice/docx-engine'
import type { Node } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { blocksToPmDoc, type pmDocOptions } from './convert'
import { isTypedIn, withoutPictures } from './convert/pm-table-model'
import { nestedIn } from './convert/save-patches'
import { TRACK_IGNORE } from './revision-fields'

/** the paragraphs held as a whole, as one with a list form field or a caption, that the file settles:
 *  not one whose text was changed in `doc` since, which would lose the change or bring it back */
export function heldWhole({ blocks }: ParsedDocFull, doc?: Node): ReadonlySet<string> {
  const held = blocks.filter(({ type }) => type === 'passthrough')
  const whole = new Set(held.map(({ originalXml }) => originalXml ?? ''))
  const live = new Map(doc?.children.map(({ attrs }) => [attrs.docxIndex, attrs.fieldDisplay]))
  for (const { docxIndex, originalXml, fieldDisplay } of held)
    if (!same(live.get(docxIndex) ?? fieldDisplay, fieldDisplay)) whole.delete(originalXml ?? '')
  return whole
}

/** how many changes the source holds that the editor does not list, by place */
export function changesElsewhere(parsed: ParsedDocFull) {
  const { documentXml } = parsed.internal
  const all = countChanges(documentXml)
  const rest = all && countChanges(settleInBody(documentXml, 'accept', '', heldWhole(parsed)))
  const body = all - rest
  return Object.entries({ ...parsed.changesOutsideBody, ...(body && { body }) })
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

type Mode = 'accept' | 'reject'
type Settled = { place: string; cells: number[]; of: number }

const isNested = (node: Node) => node.type.name === 'docNestedTable'

/** the nodes of a block, without the nested tables, which are known by their `place` */
const nodesOf = (block: Node) => {
  const nodes = [{ node: block, at: 0 }]
  block.descendants((node, pos) => void (isNested(node) || nodes.push({ node, at: pos + 1 })))
  return nodes
}

const nestedOf = (block: Node) => {
  const models = new Map<string, TableModel>()
  block.descendants(({ attrs }) => void (attrs.model && models.set(attrs.place, attrs.model)))
  return models
}

/** where the runs with a picture stand among all of a cell */
const picturesIn = ({ richParas = [] }: TableCell) =>
  richParas.flatMap(({ runs }) => runs).flatMap(({ image }, i) => (image ? [i] : []))

/** where the paragraphs of a cell are once those whose marks `mode` takes away are joined */
function placesOf({ richParas = [] }: TableCell, mode: Mode | null): number[] {
  let next = 0
  return richParas.map(({ paraMarkIns, paraMarkDel }) =>
    (mode === 'accept' && paraMarkDel) || (mode === 'reject' && paraMarkIns) ? next : next++,
  )
}

/** the cells typed in, or less a picture, since a nested table was opened, put into what its own in
 *  the file became */
function withTyped(
  live: TableModel,
  opened: TableModel,
  next: TableModel,
  { cells, of }: Pick<Settled, 'cells' | 'of'>,
  mode: Mode | null,
): TableModel | null {
  const [now, was, then] = [live, opened, next].map(({ rows }) =>
    rows.flat().filter((cell) => !cell.gridGap),
  )
  const isTyped = now!.map(
    ({ paras, lineSources, typedRuns }, i) =>
      !!lineSources || !!typedRuns || !same(paras, was![i]!.paras),
  )
  if (!isTyped.includes(true) && !now!.some((cell) => cell.gonePictures)) return next
  if (was!.length !== of || then!.length !== cells.length) return null
  const from = new Map(then!.map((cell, i) => [cell, cells[i]!]))
  // a picture that was settled away, or paragraphs joined in another way: no telling which is which
  const isUnsure = (cell: TableCell, i: number) =>
    now![i]!.typedRuns
      ? cell.richParas?.length !== placesOf(was![i]!, mode).at(-1)! + 1
      : now![i]!.gonePictures && picturesIn(cell).length !== picturesIn(was![i]!).length
  if (then!.some((cell, at) => isUnsure(cell, cells[at]!))) return null
  const settled = (cell: TableCell): TableCell => {
    const i = from.get(cell)
    if (i === undefined) return cell
    const { typedRuns, paras, richParas } = now![i]!
    if (typedRuns) {
      const places = placesOf(was![i]!, mode)
      const moved = richParas!.map((p) => ({ ...p, source: places[p.source ?? -1] }))
      return { ...cell, typedRuns, paras, richParas: moved }
    }
    const pictures = picturesIn(was![i]!)
    const gonePictures = now![i]!.gonePictures?.map((at) => picturesIn(cell)[pictures.indexOf(at)]!)
    const left = gonePictures
      ? { ...cell, gonePictures, richParas: withoutPictures(cell.richParas, gonePictures) }
      : cell
    if (!isTyped[i]) return left
    // as a cell is typed in on the page: its pictures stay after the text
    return {
      ...left,
      paras: now![i]!.paras,
      lineSources: now![i]!.lineSources,
      richParas: undefined,
      typedOver: left.richParas,
    }
  }
  return { ...next, rows: next.rows.map((row) => row.map(settled)) }
}

interface Pair {
  old: Node
  next?: Node
}
/** the nodes of a block of the file but its nested tables, each beside its own once settled */
function pairsOf(old: Node, next?: Node): Pair[] {
  const then = next?.children.filter((child) => !isNested(child)) ?? []
  const inside = old.children
    .filter((child) => !isNested(child))
    .flatMap((child, i) => pairsOf(child, then[i]?.type === child.type ? then[i] : undefined))
  return [{ old, next }, ...inside]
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
  /** null: nothing was settled, the texts alone are other */
  mode: Mode | null,
  options?: (parsed: ParsedDocFull) => ReturnType<typeof pmDocOptions>,
): Transaction {
  tr.setMeta(TRACK_IGNORE, true)
  if (was.internal.documentXml === now.internal.documentXml) return tr
  const [before, after] = [was, now].map((parsed) => {
    const json = blocksToPmDoc(parsed.blocks, readSections(parsed), options?.(parsed))
    const { children } = tr.doc.type.schema.nodeFromJSON(json) as Node
    return new Map(children.map((block) => [block.attrs.docxIndex as number, block]))
  })
  const last: (() => void)[] = []
  tr.doc.forEach((block, offset) => {
    const old = before!.get(block.attrs.docxIndex)
    const next = after!.get(block.attrs.docxIndex)
    if (!old || !next || old.eq(next)) return
    // held as a whole for its field or box alone, which went
    if (old.isAtom && !next.isAtom)
      return void last.unshift(() => tr.replaceWith(offset, offset + block.nodeSize, next))
    const nodes = nodesOf(block)
    const pairs = pairsFor(
      nodes.map(({ node }) => node),
      pairsOf(old, next),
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
  for (const replace of last) replace()
  // by place: what it was, and what it became; without `next` its rows all went
  const nested = new Map<string, { opened: TableModel; next?: TableModel; to?: Settled }>()
  for (const block of was.blocks) {
    const index = block.docxIndex as number
    const [old, next] = [before!.get(index), after!.get(index)]
    if (!old || !next || old.eq(next)) continue
    const file = nestedIn(block)
    if (!file) continue
    const then = nestedOf(next)
    const settled = settledNested(block.originalXml!, mode)
    file.models.forEach((opened, i) => {
      const at = settled.findIndex((table) => table.was === i)
      const place = `${index}.${at}`
      const became = at < 0 ? {} : { next: then.get(place), to: { ...settled[at]!, place } }
      nested.set(`${index}.${i}`, { opened, ...became })
    })
  }
  const gone: number[] = []
  tr.doc.descendants((node, pos) => {
    const own = isNested(node) && nested.get(node.attrs.place)
    if (!own) return
    const { model } = node.attrs
    const { opened, next, to } = own
    const isOwn = isTypedIn(model, opened)
    if (isOwn && !to) return void gone.push(pos)
    const settled = isOwn && next ? withTyped(model, opened, next, to!, mode) : null
    // one that is not told stays as the page shows it, and is saved so: it has no place any more
    if (settled) tr.setNodeAttribute(pos, 'model', settled)
    tr.setNodeAttribute(pos, 'place', settled ? to!.place : null)
  })
  // last first: until here attributes alone, which move nothing
  for (const at of gone.reverse()) tr.delete(at, at + 1)
  return tr
}
