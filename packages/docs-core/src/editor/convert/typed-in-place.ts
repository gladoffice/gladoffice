// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { FieldDisplay, FieldTextPatch, TextboxDisplay } from '@gladoffice/docx-engine'
import type { PmNode } from '../convert'
import { normalizedRuns } from './signatures'

/** rich-run signature of one textbox paragraph, for per-paragraph change detection */
export function textboxParaSignature(para: TextboxDisplay['paras'][number]): string {
  return JSON.stringify([para.align ?? null, normalizedRuns(para.runs)])
}

/** all-empty sub-editor content counts as "still no text" for a paras:[] box */
export function boxStillEmpty(paras: TextboxDisplay['paras']): boolean {
  return paras.every((p) => p.runs.every((r) => !r.image && r.text === ''))
}

/** the texts of a field that were typed over; null when none was */
export function fieldTextPatch(
  attrs: PmNode['attrs'],
  initial: FieldDisplay | undefined,
): FieldTextPatch | null {
  const current = attrs?.fieldDisplay as FieldDisplay | null
  if (!current || !initial || current.kind !== initial.kind) return null
  const patch: FieldTextPatch = {}
  if ((current.left ?? '') !== (initial.left ?? '')) patch.left = current.left ?? ''
  if (current.kind === 'tocLine' && (current.right ?? '') !== (initial.right ?? '')) {
    patch.right = current.right ?? ''
  }
  if (!Object.keys(patch).length) return null
  return { ...patch, opened: { left: initial.left ?? '', right: initial.right ?? '' } }
}
