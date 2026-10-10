// SPDX-License-Identifier: Apache-2.0
import type { Node as ProseMirrorNode, Fragment } from '@tiptap/pm/model'
import { Mapping, type StepMap } from '@tiptap/pm/transform'
import type { Transaction } from '@tiptap/pm/state'
import type { AgentReceipt } from '@gladoffice/platform'
import type { DocsStorePatch } from './document-stores'

/** Inverse material stays beside the existing ProseMirror history, never in RPC. */
export interface DocsBodyChange {
  from: number
  to: number
  before: Fragment
  after: Fragment
}
export interface DocsRunReceipt {
  receipt: AgentReceipt
  changes: DocsBodyChange[]
  /** Index immediately after the transaction that produced this receipt. */
  storePatch?: DocsStorePatch
  mapOffset: number
  undone: boolean
}

/** Unchanged top-level nodes provide stable, model-native anchors. */
export function bodyChanges(before: ProseMirrorNode, after: ProseMirrorNode): DocsBodyChange[] {
  const a: ProseMirrorNode[] = []
  const b: ProseMirrorNode[] = []
  before.forEach((node) => a.push(node))
  after.forEach((node) => b.push(node))
  const aPos = [0]
  const bPos = [0]
  a.forEach((node) => aPos.push(aPos.at(-1)! + node.nodeSize))
  b.forEach((node) => bPos.push(bPos.at(-1)! + node.nodeSize))
  let prefix = 0
  while (prefix < a.length && prefix < b.length && a[prefix].eq(b[prefix])) prefix++
  let aEnd = a.length
  let bEnd = b.length
  while (aEnd > prefix && bEnd > prefix && a[aEnd - 1].eq(b[bEnd - 1])) {
    aEnd--
    bEnd--
  }
  const anchors: Array<[number, number]> = []
  const width = bEnd - prefix + 1
  // Bound quadratic work; large rewrites conservatively protect the changed span.
  if ((aEnd - prefix) * (bEnd - prefix) <= 100_000) {
    const lengths = new Uint32Array((aEnd - prefix + 1) * width)
    for (let i = aEnd - 1; i >= prefix; i--)
      for (let j = bEnd - 1; j >= prefix; j--) {
        const at = (i - prefix) * width + j - prefix
        lengths[at] = a[i].eq(b[j])
          ? lengths[at + width + 1] + 1
          : Math.max(lengths[at + width], lengths[at + 1])
      }
    let i = prefix
    let j = prefix
    while (i < aEnd && j < bEnd) {
      if (a[i].eq(b[j])) {
        anchors.push([i++, j++])
        continue
      }
      const at = (i - prefix) * width + j - prefix
      if (lengths[at + width] >= lengths[at + 1]) i++
      else j++
    }
  }
  anchors.push([aEnd, bEnd])
  const changes: DocsBodyChange[] = []
  let i = prefix
  let j = prefix
  for (const [nextA, nextB] of anchors) {
    if (i !== nextA || j !== nextB)
      changes.push({
        from: bPos[j],
        to: bPos[nextB],
        before: before.content.cut(aPos[i], aPos[nextA]),
        after: after.content.cut(bPos[j], bPos[nextB]),
      })
    i = nextA + 1
    j = nextB + 1
  }
  return changes
}

/** Stage every inverse before dispatch; an overlap leaves the live editor untouched. */
export function stageBodyUndo(
  transaction: Transaction,
  records: readonly DocsRunReceipt[],
  maps: readonly StepMap[],
): boolean {
  for (const record of [...records].reverse()) {
    for (const change of [...record.changes].reverse()) {
      const mapping = new Mapping(maps.slice(record.mapOffset))
      mapping.appendMapping(transaction.mapping)
      const from = mapping.map(change.from, 1)
      const to = mapping.map(change.to, -1)
      if (from > to || from < 0 || to > transaction.doc.content.size) return false
      if (!transaction.doc.content.cut(from, to).eq(change.after)) return false
      try {
        transaction.replaceWith(from, to, change.before)
      } catch {
        return false
      }
    }
  }
  return true
}
