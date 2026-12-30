// SPDX-License-Identifier: Apache-2.0
import type { Run, TableCell } from '@gladoffice/docx-engine'
import { revisionDisplayState, revisionHiddenIn } from './revision-view'

/** `nested-changes.ts` once loaded: until then no cell of a nested table holds changes made here */
export const nestedReview: { changes?: typeof import('./nested-changes') } = {}

export const loadNestedReview = async (): Promise<void> => {
  nestedReview.changes ??= await import('./nested-changes')
}

export const holdsChanges = ({ richParas = [] }: TableCell): boolean =>
  richParas.some((p) => p.paraMarkIns || p.paraMarkDel || p.runs.some((run) => run.ins || run.del))

/** the run is on the page in the markup view */
export function isShown({ ins, del }: Run): boolean {
  const { mode } = revisionDisplayState
  return !(del && revisionHiddenIn(mode, 'del')) && !(ins && revisionHiddenIn(mode, 'ins'))
}
