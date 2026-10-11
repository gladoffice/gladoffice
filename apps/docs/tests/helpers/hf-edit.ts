// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { HeaderFooter } from '@gladoffice/docx-engine'
import type { HfView } from '../../src/renderer/doc-state'
import { hfCommitTarget, type HfKind, type HfSectionState } from '../../src/renderer/hf-sections'

/** The pending maps after writing `next` to the strip of section `si`. */
export function withHfEdit(
  state: HfSectionState,
  si: number,
  kind: HfKind,
  variant: HfView,
  next: HeaderFooter,
  ownerAtOpen?: number,
): Pick<HfSectionState, 'edits' | 'links'> | null {
  const target = hfCommitTarget(state, si, kind, variant, ownerAtOpen)
  if (!target) return null
  return { edits: { ...state.edits, [target.key]: next }, links: state.links }
}
