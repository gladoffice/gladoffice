// SPDX-License-Identifier: Apache-2.0
/**
 * The Docs agent surface's helpers for a run's work and its edits (agent-surface.ts,
 * docs/spec/docs-shared-agent.md): waiting while the run is active, whether a batch's steps
 * stay inside its ranges, mapping a scope through a change, and what its model knows of the
 * blocks.
 */
import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { Mappable, Step } from '@tiptap/pm/transform'
import { blockAt, blockNumber, blockNumbers } from '@gladoffice/docs-core/ai/block-numbers'
import { liveText } from '@gladoffice/docs-core/ai/doc-utils'
import type { Target } from '@gladoffice/docs-core/ai/ops'
import { FORMAT_OPS } from '@gladoffice/docs-core/ai/ops/report'
import { matchTarget } from '@gladoffice/docs-core/ai/ops/targets'
import { getSelectionScope, type SelectionScope } from '@gladoffice/docs-core/ai/protocol'
import { equalStoreValue } from './document-stores'

/** `work`'s value, or null as soon as `signal` aborts. */
export function whileActive<T>(work: Promise<T>, signal: AbortSignal): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const aborted = () => {
      signal.removeEventListener('abort', aborted)
      resolve(null)
    }
    if (signal.aborted) {
      resolve(null)
      return
    }
    signal.addEventListener('abort', aborted, { once: true })
    work.then(
      (value) => {
        signal.removeEventListener('abort', aborted)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', aborted)
        reject(error)
      },
    )
  })
}

/** What a block holds, for whether it changed: how its text is formatted does not count. */
function holds(block: ProseMirrorNode): unknown[] {
  const things: unknown[] = []
  const add = (node: ProseMirrorNode) => {
    if (node.isText) return
    // the app itself takes the highlight away, repaginates a contents line, numbers the notes
    // again and draws a 3D model's picture again
    const { aiChanged: _ai, fieldDisplay: _page, num: _num, ...object } = node.attrs
    const atom = object.model3d?.src ?? object
    things.push(node.type.name, node.isAtom ? atom : node.isTextblock && liveText(node))
  }
  add(block)
  block.descendants(add)
  return things
}
const sameBlock = (a: ProseMirrorNode, b: ProseMirrorNode): boolean =>
  a === b || equalStoreValue(holds(a), holds(b))

/** The blocks a block list or find_text shows whole, one a line: "3|p|…", "- block 3, offset …". */
const LISTED = /^(?:(\d+)\|(?:p|li|h\d)\|(?!\(\d+ picture)|- block (\d+), offset )[^…\n]*$/gm
const NEXT_PAGE = /call read_blocks again with offset=(\d+) to continue\)$/

/** What a model knows of the blocks: a document as it was, and those it saw or edited since. */
export class SeenBlocks {
  private readonly later = new Map<number, ProseMirrorNode>()
  /** A read_blocks shown in pages: the blocks and the offset it goes on at. */
  private page?: { blocks: readonly ProseMirrorNode[]; next: number }
  constructor(
    private readonly doc: ProseMirrorNode,
    /** the numbers of the blocks the sections end with, but for the last section's */
    public sections: readonly number[],
  ) {}
  private known(number: number): ProseMirrorNode | null {
    return this.later.get(number) ?? this.doc.maybeChild(blockAt(this.doc, number))
  }
  /** It was shown a tool's answer or the context. */
  shown(doc: ProseMirrorNode, text: string): void {
    for (const [, listed, found] of text.matchAll(LISTED)) this.saw(doc, Number(listed ?? found))
  }
  saw(doc: ProseMirrorNode, first: number, last = first): void {
    const end = blockAt(doc, last)
    for (let i = blockAt(doc, first); i >= 0 && i <= end; i++)
      this.later.set(blockNumber(doc, i), doc.child(i))
  }
  /** An answer of read_blocks: a text shown in pages counts with its last one. */
  read(doc: ProseMirrorNode, input: Input, output: string): void {
    const [first, last] = [Number(input.startBlockIndex), Number(input.endBlockIndex)]
    const blocks = doc.children.slice(blockAt(doc, first), blockAt(doc, last) + 1)
    const { page } = this
    const goesOn =
      page?.next === input.offset &&
      page?.blocks.length === blocks.length &&
      blocks.every((block, i) => block === page.blocks[i])
    if (input.offset && !goesOn) return
    const next = NEXT_PAGE.exec(output)
    if (next) this.page = { blocks, next: Number(next[1]) }
    else this.saw(doc, first, last)
  }
  /** Its own edit: it knows what became of the blocks and sections it knew, and the new ones. */
  edited(
    before: ProseMirrorNode,
    after: ProseMirrorNode,
    ends: readonly number[],
    now: readonly number[],
  ): void {
    if (equalStoreValue(this.sections, ends)) this.sections = now
    blockNumbers(after).forEach((number, index) => {
      const was = before.maybeChild(blockAt(before, number))
      if (was === after.child(index)) return
      const known = this.known(number)
      if (!was || (known && sameBlock(known, was))) this.later.set(number, after.child(index))
    })
  }
  /** Why a call cannot mean what its numbers meant: a block is gone, or somebody else changed it. */
  refusal(
    input: Input,
    doc: ProseMirrorNode,
    scope: SelectionScope,
    ends: readonly number[],
  ): string | undefined {
    const { section } = input
    if (section !== undefined && this.sections[Number(section)] !== ends[Number(section)])
      return `Section ${section} is another one than you last read. Nothing was changed; read the sections again (get_document_context), then edit.`
    const { changed, after } = namedBlocks(input, doc, scope)
    const gone = [...changed, ...after].find((n) => blockAt(doc, n) < 0 && this.known(n))
    if (gone !== undefined)
      return `Block ${gone} is no longer in the document. Nothing was changed; find the place again (get_document_context or find_text).`
    const other = changed.find((number) => {
      const block = doc.maybeChild(blockAt(doc, number))
      const known = this.known(number)
      return block && !(known && sameBlock(known, block))
    })
    return other === undefined
      ? undefined
      : `Block ${other} changed since you last read it. Nothing was changed; read it again (read_blocks), then edit.`
  }
}

type Input = Record<string, unknown>
/** The fields that count inside a block, which an op's target may name by other means. */
const INSIDE = ['row', 'col', 'cell', 'range', 'columns', 'occurrence']
/**
 * The numbers of the blocks whose content a call changes or counts in, a range with all
 * between, and of those that only have to be there: it formats, moves or follows them.
 */
function namedBlocks(input: Input, doc: ProseMirrorNode, scope: SelectionScope) {
  const changed: unknown[] = []
  const after: unknown[] = []
  const add = (named: Input) => {
    const range = named.blockRange ?? [named.startBlockIndex, named.endBlockIndex]
    const [from, to] = (Array.isArray(range) ? range : []) as unknown[]
    changed.push(named.blockIndex, from, to)
    if (Array.isArray(named.blockIndexes)) changed.push(...named.blockIndexes)
    const [start, end] = [blockAt(doc, Number(from)), blockAt(doc, Number(to))]
    if (start >= 0) for (let i = start + 1; i < end; i++) changed.push(blockNumber(doc, i))
    after.push(named.afterBlockIndex)
  }
  add(input)
  for (const op of Array.isArray(input.ops) ? (input.ops as (Input | null)[]) : []) {
    if (!op || typeof op !== 'object') continue
    const inside = INSIDE.some((field) => op[field] !== undefined)
    const target = op.target as Target | undefined
    // how a block looks and where it stands change none of the user's words
    if (!inside && (FORMAT_OPS.has(String(op.op)) || op.op === 'moveBlocks')) {
      after.push(op.afterBlockIndex, ...[op.blockIndexes ?? target?.blockIndexes ?? []].flat())
      continue
    }
    add(op)
    if (!target || typeof target !== 'object') continue
    add(target as Input)
    if (inside && !target.blockIndexes) {
      const { from = 0, to = from } = scope
      for (const block of matchTarget(doc, target, { from, to }))
        changed.push(blockNumber(doc, block.index))
    }
  }
  const numbers = (list: unknown[]) =>
    list.filter((n): n is number => Number.isInteger(n) && Number(n) >= 0)
  return { changed: numbers(changed), after: numbers(after) }
}

/** Whether every step touches only the batch's ranges, each mapped through the steps before. */
export function withinBatch(
  steps: readonly Step[],
  initial: Array<{ from: number; to: number }>,
): boolean {
  let ranges = initial.map((range) => ({ ...range }))
  for (const step of steps) {
    const touched: Array<{ from: number; to: number }> = []
    step.getMap().forEach((from, to) => touched.push({ from, to }))
    if (!touched.length) {
      const span = step as { from?: number; to?: number; pos?: number }
      if (typeof span.from === 'number' && typeof span.to === 'number')
        touched.push({ from: span.from, to: span.to })
      else if (typeof span.pos === 'number') touched.push({ from: span.pos, to: span.pos + 1 })
      else return false
    }
    if (
      touched.some(
        (span) => !ranges.some((range) => span.from >= range.from && span.to <= range.to),
      )
    )
      return false
    ranges = ranges.map((range) => ({
      from: step.getMap().map(range.from, -1),
      to: step.getMap().map(range.to, 1),
    }))
  }
  return true
}

/**
 * Maps a scope and its batch ranges through one document change. The run's own edits
 * grow the range over text inserted at its edges; manual edits never do.
 */
export function remap(
  holder: { scope: SelectionScope; ranges?: Array<{ from: number; to: number }> },
  mapping: Mappable,
  doc: ProseMirrorNode,
  grow: boolean,
): void {
  const span = (from: number, to: number) => {
    const start = mapping.map(from, grow ? -1 : 1)
    return { from: start, to: Math.max(start, mapping.map(to, grow ? 1 : -1)) }
  }
  for (const range of holder.ranges ?? []) Object.assign(range, span(range.from, range.to))
  const { from, to } = span(holder.scope.from ?? 1, holder.scope.to ?? holder.scope.from ?? 1)
  // Preserve block-node boundaries instead of snapping them into adjacent text.
  const selection = { from, to, empty: from === to }
  const cells = holder.scope.cells
  holder.scope = getSelectionScope({ state: { doc, selection } } as unknown as Editor)
  if (cells) holder.scope.cells = true
}
