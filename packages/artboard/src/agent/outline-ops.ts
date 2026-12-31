// SPDX-License-Identifier: Apache-2.0
/**
 * `textToOutlines` (docs/spec/editors/design-formatting.md, Convert to outlines): the shapes are
 * made before the batch runs, by the app from its page or by the CLI from its font files, so that
 * the batch stays one synchronous, undoable change.
 */
import { OpError } from '@gladoffice/platform/op-catalog'
import { z } from 'zod'
import { keepsText } from '../text/keeps-text'
import type { textShapes } from '../text/text-shapes'
import type { ArtboardDocument, TextElement } from '../types'
import { elementId, locate, type OpContext, type OpRecord } from './op-common'

export const OUTLINE_OP_SCHEMAS = {
  textToOutlines: z
    .object({ op: z.literal('textToOutlines'), id: elementId })
    .describe(
      'Convert to outlines: the text becomes shapes of its letters (one, or a group of one for each colour) under the same id, for animating or filling them; it is no longer text',
    ),
} as const

export type OutlineMaker = (
  el: TextElement,
) => Promise<Awaited<ReturnType<typeof textShapes>> | { why: string }>
export type MadeOutlines = ReadonlyMap<
  string,
  { from: string; made: Awaited<ReturnType<OutlineMaker>> }
>

export async function outlineContext(
  ops: unknown[],
  doc: ArtboardDocument,
  make: OutlineMaker,
): Promise<Pick<OpContext, 'outlines'>> {
  const outlines = new Map<string, { from: string; made: Awaited<ReturnType<OutlineMaker>> }>()
  for (const raw of ops) {
    const { op, id } = (raw ?? {}) as { op?: unknown; id?: unknown }
    if (op !== 'textToOutlines' || typeof id !== 'string' || outlines.has(id)) continue
    const el = locate(doc, id)?.el
    // a text new in the batch, or none that can be: the op says why
    if (el?.type === 'text' && !keepsText(el))
      outlines.set(id, { from: JSON.stringify(el), made: await make(el) })
  }
  return { outlines }
}

export const needsOutlines = (ops: unknown[]): boolean =>
  ops.some((raw) => (raw as { op?: unknown } | null)?.op === 'textToOutlines')

export function applyOutlineOp(
  doc: ArtboardDocument,
  op: { op: 'textToOutlines'; id: string },
  { outlines }: OpContext,
): OpRecord {
  const at = locate(doc, op.id)
  if (!at) throw new OpError(`no element "${op.id}"`)
  const { el, list } = at
  if (el.type !== 'text') throw new OpError(`element "${op.id}" is a ${el.type}, not a text`)
  const why = keepsText(el)
  if (why) throw new OpError(`text "${op.id}" stays text: ${why}`)
  const ready = outlines?.get(el.id)
  if (!ready || ready.from !== JSON.stringify(el))
    throw new OpError(
      `text "${op.id}" is new or was changed earlier in this batch: convert it in the next one`,
    )
  const { made } = ready
  if ('why' in made) throw new OpError(`text "${op.id}" stays text: ${made.why}`)
  if ('missing' in made)
    throw new OpError(`text "${op.id}" stays text: no outlines in the font ${made.missing}`)
  list[list.indexOf(el)] = structuredClone(made)
  return { op: op.op, id: el.id, type: made.type }
}
