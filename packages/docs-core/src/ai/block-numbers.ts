// SPDX-License-Identifier: Apache-2.0
// Block numbers that stay (docs/spec/docs-shared-agent.md, Block numbers): in the app a
// `blockIndex` is the name a block got when an agent first looked, whoever types, adds, moves
// or undoes since; a tracked change's id (r1, r2…) likewise. A document nobody numbered (the
// CLI's) counts from its top.
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { isTrackedDeleted } from './doc-utils'

interface Names {
  /** each block's number, in document order */
  blocks: readonly number[]
  /** the first number no block ever had */
  next: number
  /** each block's last number, also of one that is gone: Undo brings the same node back */
  had: WeakMap<PmNode, number>
  changes: readonly NamedChange[]
  lastChange: number
  /** the last block of each section by the section's number; -1: the last section */
  sections: number[]
}
interface Change {
  from: number
  to: number
  /** all else that tells the change from another at its place */
  key: string
}
type NamedChange = Change & { id: string }

const names = new WeakMap<PmNode, Names>()

function setNames(doc: PmNode, given: Names): void {
  // of a node that stands twice (dragged with Ctrl) the first is found by it
  for (let i = doc.childCount - 1; i >= 0; i--) given.had.set(doc.child(i), given.blocks[i]!)
  names.set(doc, given)
}
/** Numbers the blocks from the top, or as `like` has them (the same document in another editor). */
export function numberBlocks(doc: PmNode, like?: PmNode): void {
  const blocks = doc.children.map((_, index) => index)
  const own = { had: new WeakMap(), changes: [], lastChange: 0, sections: [] }
  setNames(doc, (like && names.get(like)) ?? { blocks, next: blocks.length, ...own })
}
export const isNumbered = (doc: PmNode): boolean => names.has(doc)
/** The number of the block at `index`. */
export const blockNumber = (doc: PmNode, index: number): number =>
  names.get(doc)?.blocks[index] ?? index
/** Where the block with this number is now; -1 when it is gone or never was. */
export const blockAt = (doc: PmNode, number: number): number =>
  names.get(doc)?.blocks.indexOf(number) ?? (number < doc.childCount ? number : -1)
/** The numbers of the blocks at `indexes`, for an answer: "5-10", "0, 7, 8". */
export function numbersOf(doc: PmNode, indexes: readonly number[]): string {
  const all = indexes.map((index) => blockNumber(doc, index))
  const run = all.length > 1 && all.every((number, i) => number === all[0]! + i)
  return run ? `${all[0]}-${all.at(-1)}` : all.join(', ')
}
/** Whether blocks its two numbers do not name stand in a range, or some they name stand outside. */
export function tornRange(doc: PmNode, start: number, end: number): boolean {
  const [a, b] = [blockNumber(doc, start), blockNumber(doc, end)]
  const named = (n: number) => n === a || n === b || (n > a && n < b)
  return doc.children.some((_, i) => named(blockNumber(doc, i)) !== (i >= start && i <= end))
}
/** The numbers of the document's sections, in order: each stays with its section. */
export function sectionNumbers(doc: PmNode, sections: Array<{ lastBlock: number }> = []): number[] {
  const ends = sections.map((s, i) => (sections[i + 1] ? blockNumber(doc, s.lastBlock) : -1))
  const known = names.get(doc)?.sections ?? [...ends]
  known.push(...ends.filter((end) => !known.includes(end)))
  return ends.map((end) => known.indexOf(end))
}
/** What an edit's answer says of the blocks it added. */
export function newNumbers(before: PmNode, after: PmNode): string {
  const old = new Set(names.get(before)?.blocks)
  const added = after.children.flatMap((block, i) =>
    old.has(blockNumber(after, i)) || isTrackedDeleted(block) ? [] : [i],
  )
  return added.length ? `\nNew block indexes, in order: ${numbersOf(after, added)}.` : ''
}

/** Takes the numbers over the transaction's steps from `first` on. */
export function carryNumbers(tr: Transaction, first = 0): void {
  const before = tr.docs[first]
  const after = tr.doc
  const old = before && names.get(before)
  if (!old || names.has(after)) return
  const map = tr.mapping.slice(first)
  const blocks: Array<number | undefined> = after.children.map(() => undefined)
  const given = new Set<number>()
  const give = (index: number, number: number | undefined) => {
    if (index < 0 || number === undefined || given.has(number)) return
    if (blocks[index] !== undefined) return
    blocks[index] = number
    given.add(number)
  }
  // the same node is the same block
  after.children.forEach((block, index) => give(index, old.had.get(block)))
  // one changed inside is where its content went; of two joined, the one that had words first
  const starts = before.children.map((block, index) => ({ block, index, at: 0 }))
  starts.reduce((at, start) => ((start.at = at), at + start.block.nodeSize), 0)
  const changed = starts.filter(({ index }) => !given.has(old.blocks[index]!))
  for (const empty of [false, true])
    for (const { block, index, at } of changed) {
      if (block.isLeaf || (block.content.size === 0) !== empty) continue
      // from its first word: Enter before the words leaves an empty paragraph behind
      const from = map.map(at + 1 + block.textContent.search(/\S|$/), 1)
      const $from = after.resolve(from)
      if ($from.depth && (empty || from < map.map(at + block.nodeSize - 1, -1)))
        give($from.index(0), old.blocks[index])
    }
  // one moved with other attributes has the same words, or without words the same content
  for (const { block, index } of changed)
    if (!given.has(old.blocks[index]!))
      give(
        after.children.findIndex(
          (now, i) =>
            blocks[i] === undefined &&
            now.textContent === block.textContent &&
            (now.textContent || (now.type === block.type && now.content.eq(block.content))),
        ),
        old.blocks[index],
      )
  // one written anew stands after the same block as before
  let { next } = old
  const numbers = blocks.map((number, index) => {
    const place = index ? old.blocks.indexOf(blocks[index - 1]!) : -1
    if (number === undefined && (!index || place >= 0)) give(index, old.blocks[place + 1])
    return (blocks[index] ??= next++)
  })
  const changes = old.changes.map((change) => ({
    ...change,
    from: map.map(change.from, 1),
    to: map.map(change.to, -1),
  }))
  setNames(after, { ...old, blocks: numbers, next, changes })
}

/** The ids of the document's tracked changes, given in order: a change keeps the id it was listed with. */
export function changeIds(doc: PmNode, found: readonly Change[]): string[] {
  const own = names.get(doc)
  if (!own) return found.map((_, index) => `r${index + 1}`)
  const place = ({ from, to, key }: Change) => `${from}:${to}:${key}`
  const known = new Map(own.changes.map((change) => [place(change), change.id]))
  own.changes = found.map((change) => ({
    ...change,
    id: known.get(place(change)) ?? `r${++own.lastChange}`,
  }))
  return own.changes.map(({ id }) => id)
}

type Input = Record<string, unknown>
const FIELD = /^(?:start|end|after)?[bB]lockIndex(?:es)?$|^blockRange$/
/**
 * A tool's or op's input with each block number as the block's index in `doc`; one that no block
 * has is refused. The ops of a batch stay as they are: each looks its numbers up when it runs.
 */
export function atIndexes<T extends object>(input: T, doc: PmNode): T {
  if (!isNumbered(doc)) return input
  const at = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(at)
    const number = typeof value === 'string' && value.trim() ? Number(value) : value
    if (!Number.isInteger(number) || Number(number) < 0) return value
    const index = blockAt(doc, Number(number))
    if (index < 0)
      throw new Error(
        `Block ${value} is no longer in the document. Nothing was changed; find the place again (get_document_context or find_text).`,
      )
    return index
  }
  const { target } = input as Input
  return {
    ...input,
    ...Object.fromEntries(
      Object.entries(input).flatMap(([key, value]) => (FIELD.test(key) ? [[key, at(value)]] : [])),
    ),
    ...(target && typeof target === 'object' ? { target: atIndexes(target, doc) } : {}),
  }
}
