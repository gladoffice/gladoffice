// SPDX-License-Identifier: Apache-2.0
/**
 * The ops that fix a finding of the design critic (docs/spec/agent-editors.md, Design critic,
 * Fix ops): each check names the ops it would try, and an issue carries the first ones that,
 * run on a copy, remove the finding and bring no new one.
 */
import { produce } from 'immer'
import type { ArtboardDocument } from '../types'
import { critiqueDesign } from './critic'
import type { CriticIssue, CriticOptions, FixOp, Severity } from './critic-types'
import { applyDesignOpsInPlace } from './design-ops'
import { locate } from './op-common'

const RANK: Record<Severity, number> = { error: 0, warn: 1, info: 2 }

const same = (a: CriticIssue, b: CriticIssue) =>
  a.check === b.check &&
  // a finding on the page itself (an empty area) names no element
  (a.ids.length ? a.ids.some((id) => b.ids.includes(id)) : !b.ids.length)

/** The document with a fix's ops run; undefined when an op is refused or its element is locked. */
export function applyFix(doc: ArtboardDocument, ops: FixOp[]): ArtboardDocument | undefined {
  if (ops.some((op) => locate(doc, String(op.id ?? (op.ids as string[])[0]))?.el.locked))
    return undefined
  let refused = false
  const next = produce(doc, (draft) => {
    refused = 'failure' in applyDesignOpsInPlace(draft as ArtboardDocument, ops)
  })
  return refused ? undefined : next
}

/** The critic's findings, each with the `ops` that fix it where trying them out worked. */
export function critiqueWithFixes(doc: ArtboardDocument, opts: CriticOptions): CriticIssue[] {
  const found = critiqueDesign(doc, opts)
  const helps = (issue: CriticIssue, ops: FixOp[]) => {
    const next = applyFix(doc, ops)
    if (!next) return false
    const after = critiqueDesign(next, { ...opts, pages: [issue.page] })
    return !after.some(
      (left) =>
        same(left, issue) ||
        (left.severity !== 'info' &&
          !found.some(
            (was) =>
              was.page === left.page &&
              same(was, left) &&
              RANK[was.severity] <= RANK[left.severity],
          )),
    )
  }
  return found.map(({ tries, ...issue }) => {
    const ops = tries?.find((candidate) => helps(issue, candidate))
    return ops ? { ...issue, ops } : issue
  })
}
