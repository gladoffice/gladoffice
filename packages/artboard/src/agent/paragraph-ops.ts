// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { setParagraphs, textParagraphs } from '../text/runs'
import type { ArtboardDocument, TextParagraph } from '../types'
import { element, elementId, paragraphFields, type OpRecord } from './op-common'

/**
 * Paragraph formatting of the design catalog (docs/spec/agent-editors.md, Comments, generated
 * pictures, paragraphs and table sizes): alignment, spacing and list level of some paragraphs
 * of a text box, as the paragraph controls set them, without rewriting the text.
 */

const KEYS = ['align', 'spaceBefore', 'spaceAfter', 'level'] as const

export const PARAGRAPH_OP_SCHEMAS = {
  formatParagraphs: z
    .object({
      op: z.literal('formatParagraphs'),
      id: elementId,
      paragraphs: z
        .array(z.number().int().min(0).describe('0-based index'))
        .min(1)
        .optional()
        .describe('which paragraphs (default every one)'),
      align: paragraphFields.align.nullable().optional(),
      spaceBefore: paragraphFields.spaceBefore.nullable().optional(),
      spaceAfter: paragraphFields.spaceAfter.nullable().optional(),
      level: paragraphFields.level.nullable().optional(),
    })
    .describe(
      'Format paragraphs of a text box: alignment, space before and after, list level; null hands one back to the box',
    ),
} as const

type ParagraphOp = z.infer<typeof PARAGRAPH_OP_SCHEMAS.formatParagraphs>

export const PARAGRAPH_NOTES = [
  'setRichText paragraphs take align, spaceBefore, spaceAfter and level too, and runs baseline (super, sub) for superscript and subscript.',
  'Bullets and numbering are fields of the box (updateElement listStyle, bulletChar, bulletColor, bulletSize, numberStyle, numberStart); each paragraph level nests them.',
]

export function applyParagraphOp(doc: ArtboardDocument, op: ParagraphOp): OpRecord {
  const { el } = element(doc, op.id)
  if (el.type !== 'text') throw new OpError(`element "${op.id}" is a ${el.type}, not text`)
  if (KEYS.every((k) => op[k] === undefined))
    throw new OpError('give align, spaceBefore, spaceAfter or level')
  const count = textParagraphs(el).length
  const bad = op.paragraphs?.find((i) => i >= count)
  if (bad !== undefined)
    throw new OpError(`paragraph ${bad} out of range (0-${count - 1})`, 'out_of_range')
  const chosen = op.paragraphs && new Set(op.paragraphs)
  // the paragraph controls' edit (text/runs.ts), on paragraphs chosen by index
  setParagraphs(
    el,
    textParagraphs(el).map((p, i) => {
      if (chosen && !chosen.has(i)) return p
      const next: TextParagraph = { ...p }
      for (const k of KEYS) {
        const value = op[k]
        if (value === null) delete next[k]
        else if (value !== undefined) Object.assign(next, { [k]: value })
      }
      return next
    }),
  )
  return { op: op.op, id: el.id }
}
