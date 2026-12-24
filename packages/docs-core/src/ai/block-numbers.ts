// SPDX-License-Identifier: Apache-2.0
// Block numbers that stay (docs/spec/docs-shared-agent.md, Block numbers): in the app a
// `blockIndex` is the name a block got when an agent first looked, whatever is typed, added or
// moved since; a tracked change's id (r1, r2…) likewise. A document nobody numbered (the CLI's)
// counts from its top.
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'

interface Names {
  /** each block's number, in document order */
  blocks: readonly number[]
  /** the first number no block ever had */
  next: number
  changes: readonly NamedChange[]
  lastChange: number
}
interface Change {
  from: number
  to: number
  /** all else that tells the change from another at its place */
  key: string
}
type NamedChange = Change & { id: string }

const names = new WeakMap<PmNode, Names>()

/** Numbers the blocks from the top, or as `like` has them (the same document in another editor). */
export function numberBlocks(doc: PmNode, like?: PmNode): void {
  const blocks = Array.from({ length: doc.childCount }, (_, index) => index)
  names.set(
    doc,
    (like && names.get(like)) ?? { blocks, next: blocks.length, changes: [], lastChange: 0 },
  )
}
export const blockNumbers = (doc: PmNode): readonly number[] => names.get(doc)?.blocks ?? []
export const isNumbered = (doc: PmNode): boolean => names.has(doc)
/** The number of the block at `index`. */
export const blockNumber = (doc: PmNode, index: number): number =>
  names.get(doc)?.blocks[index] ?? index
/** Where the block with this number is now; -1 when it is gone or never was. */
export const blockAt = (doc: PmNode, number: number): number =>
  names.get(doc)?.blocks.indexOf(number) ?? (number < doc.childCount ? number : -1)

/** Takes the numbers over the transaction's steps from `first` on. */
export function carryNumbers(tr: Transaction, first = 0): void {
  for (let i = first; i < tr.steps.length; i++) carry(tr, i)
}

function carry(tr: Transaction, step: number): void {
  const before = tr.docs[step]!
  const after = tr.docs[step + 1] ?? tr.doc
  const old = names.get(before)
  if (!old || names.has(after)) return
  const map = tr.steps[step]!.getMap()
  const changes = old.changes.map((change) => ({
    ...change,
    from: map.map(change.from, 1),
    to: map.map(change.to, -1),
  }))
  // an untouched block is the same node, so only the middle can have changed
  const shorter = Math.min(before.childCount, after.childCount)
  let head = 0
  while (head < shorter && before.child(head) === after.child(head)) head++
  let tail = 0
  while (
    tail < shorter - head &&
    before.child(before.childCount - 1 - tail) === after.child(after.childCount - 1 - tail)
  )
    tail++
  let { next } = old
  const left = new Map<PmNode, number>()
  for (let i = head; i < before.childCount - tail; i++) left.set(before.child(i), old.blocks[i]!)
  const middle = after.children.slice(head, after.childCount - tail)
  // a paragraph pushed down by an empty one before it stays itself
  const [only] = left.size === 1 ? left.keys() : []
  const pushed = only?.content.size
    ? middle.find((node) => node.content.eq(only.content))
    : undefined
  const moved = middle.map((node) => {
    const number = left.get(node === pushed ? only! : node)
    if (number !== undefined) left.delete(node === pushed ? only! : node)
    return number
  })
  // a block changed in place keeps its number; more blocks than before are new ones
  const inPlace = [...left.values()]
  const numbers = moved.map((number) => number ?? inPlace.shift() ?? next++)
  const { blocks } = old
  names.set(after, {
    blocks: [...blocks.slice(0, head), ...numbers, ...blocks.slice(blocks.length - tail)],
    next,
    changes,
    lastChange: old.lastChange,
  })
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
 * A tool's or op's input with each block number as the block's index in `doc`; a number no
 * block has becomes one past the end. The ops of a batch stay as they
 * are: each looks its numbers up when it runs.
 */
export function atIndexes<T extends object>(input: T, doc: PmNode): T {
  if (!isNumbered(doc)) return input
  const at = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(at)
    if (!Number.isInteger(value) || Number(value) < 0) return value
    const index = blockAt(doc, Number(value))
    return index < 0 ? doc.childCount : index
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
