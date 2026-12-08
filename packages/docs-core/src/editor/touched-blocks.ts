// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'

type Touched = ReadonlySet<number> | null

/** one result per transaction (and step count): every decoration plugin asks for the same one */
const memo = new WeakMap<Transaction, { steps: number; touched: Touched }>()

/**
 * Top-level blocks a transaction touched, as offsets in its final document;
 * null when a step replaces so much that recomputing everything is cheaper.
 * Computed once per transaction from its step maps and shared by every caller;
 * only the blocks the step ranges reach are visited.
 */
export function touchedTopLevelBlocks(tr: Transaction): Touched {
  const hit = memo.get(tr)
  if (hit && hit.steps === tr.steps.length) return hit.touched
  const touched = computeTouched(tr)
  memo.set(tr, { steps: tr.steps.length, touched })
  return touched
}

function computeTouched(tr: Transaction): Touched {
  const { doc } = tr
  const maps = tr.mapping.maps
  const ranges: Array<[number, number]> = []
  let unknown = false
  tr.steps.forEach((step, i) => {
    // positions after step i, carried through the later steps into the final doc
    const push = (start: number, end: number) => {
      let from = start
      let to = end
      for (let j = i + 1; j < maps.length; j++) {
        from = maps[j].map(from, -1)
        to = maps[j].map(to, 1)
      }
      ranges.push([from, to])
    }
    let moved = false
    maps[i].forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      moved = true
      push(newStart, newEnd)
    })
    if (moved) return
    // mark and attribute steps leave positions alone but change the nodes
    const s = step as { from?: unknown; to?: unknown; pos?: unknown }
    if (typeof s.from === 'number' && typeof s.to === 'number') push(s.from, s.to)
    else if (typeof s.pos === 'number') push(s.pos, s.pos + 1)
    else unknown = true
  })
  if (unknown) return null
  const size = doc.content.size
  const limit = doc.childCount / 2
  const touched = new Set<number>()
  // a block at [offset, end) is touched when offset < to && end > from
  for (const [rawFrom, to] of ranges) {
    const from = Math.max(0, Math.min(rawFrom, size))
    // the block containing `from` (a block boundary rounds to the next block)
    let { index, offset } = doc.childAfter(from)
    for (; index < doc.childCount && offset < to; index++) {
      const end = offset + doc.child(index).nodeSize
      if (end > from) touched.add(offset)
      if (touched.size > limit) return null
      offset = end
    }
  }
  return touched
}

/** a single insertion at the document end: every existing position survives unchanged */
export function appendsAtEnd(tr: Transaction): boolean {
  if (tr.steps.length !== 1) return false
  const step = tr.steps[0]
  if (!(step instanceof ReplaceStep)) return false
  return step.from === step.to && step.from === tr.before.content.size
}
