// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { HeaderFooter } from '@gladoffice/docx-engine'
import type { HfView } from '../../src/renderer/doc-state'
import { hfCommit, type HfKind, type HfSectionState } from '../../src/renderer/hf-sections'

/** The pending maps after writing `next` to the strip of section `si`, as the app commits it. */
export function withHfEdit(
  state: HfSectionState,
  si: number,
  kind: HfKind,
  variant: HfView,
  next: HeaderFooter,
  ownerAtOpen?: number,
): Pick<HfSectionState, 'edits' | 'links'> | null {
  const commit = hfCommit(state, si, kind, variant, next, ownerAtOpen)
  if (!commit) return null
  return { edits: commit(state.edits), links: state.links }
}
