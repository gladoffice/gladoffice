// SPDX-License-Identifier: Apache-2.0
/**
 * The ops that fix a finding of the design critic (docs/spec/agent-editors.md, Design critic,
 * Fix ops): each check names the ops it would try, and an issue carries the first ones that,
 * run on a copy, remove the finding and bring no new one.
 */
import { Immer } from 'immer'
import type { ArtboardDocument } from '../types'
import { pathTo } from '../utils/deep-select'
import { restingClip } from '../utils/polygon'
import { critiqueDesign } from './critic'
import type { CriticIssue, CriticOptions, FixOp, Severity } from './critic-types'
import { applyDesignOpsInPlace } from './design-ops'

const RANK: Record<Severity, number> = { error: 0, warn: 1, info: 2 }

// the caller's document stays writable: the default freezes what the result shares with it
const { produce } = new Immer({ autoFreeze: false })

/** whether finding `a` is `b`, or what is left of it */
const within = (a: CriticIssue, b: CriticIssue) =>
  a.check === b.check &&
  // a finding on the page itself (an empty area) names no element
  (a.ids.length ? a.ids.every((id) => b.ids.includes(id)) : !b.ids.length)

const targets = (op: FixOp) => (op.ids as string[] | undefined) ?? [op.id as string]

/**
 * The document with a fix's ops run on its page; undefined when an op is refused, its element
 * or a group around it is locked, or it would move inside a group that clips.
 */
export function applyFix(
  doc: ArtboardDocument,
  index: number,
  ops: FixOp[],
): ArtboardDocument | undefined {
  const page = doc.pages[index]!
  for (const op of ops)
    for (const id of targets(op)) {
      const path = pathTo(page, id)
      if (path.some((el) => el.locked)) return undefined
      if (op.op !== 'updateElement' && path.slice(0, -1).some((group) => restingClip(group)))
        return undefined
    }
  let refused = false
  // the page alone: the ops go through every page they are given
  const next = produce({ ...doc, pages: [page] }, (draft) => {
    refused = 'failure' in applyDesignOpsInPlace(draft as ArtboardDocument, ops)
  })
  return refused
    ? undefined
    : { ...doc, pages: doc.pages.map((p, i) => (i === index ? next.pages[0]! : p)) }
}

/** The critic's findings, each with the `ops` that fix it where trying them out worked. */
export function critiqueWithFixes(doc: ArtboardDocument, opts: CriticOptions): CriticIssue[] {
  const found = critiqueDesign(doc, opts)
  const helps = (issue: CriticIssue, ops: FixOp[]) => {
    const next = applyFix(doc, issue.page, ops)
    if (!next) return false
    const page = doc.pages[issue.page]!
    // `ground` is the page as drawn before: no measure where something other than text moves
    const redrawn = ops.some(
      (op) =>
        op.op !== 'updateElement' &&
        targets(op).some((id) => pathTo(page, id).at(-1)?.type !== 'text'),
    )
    const after = critiqueDesign(next, {
      ...opts,
      pages: [issue.page],
      ...(redrawn ? { ground: undefined } : {}),
    })
    return !after.some(
      (left) =>
        within(left, issue) ||
        ((left.severity !== 'info' || left.check === 'text-on-picture') &&
          !found.some(
            (was) =>
              was.page === left.page &&
              within(left, was) &&
              RANK[was.severity] <= RANK[left.severity],
          )),
    )
  }
  return found.map(({ tries, ...issue }) => {
    const ops = tries?.find((candidate) => helps(issue, candidate))
    return ops ? { ...issue, ops } : issue
  })
}
