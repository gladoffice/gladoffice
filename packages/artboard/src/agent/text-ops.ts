// SPDX-License-Identifier: Apache-2.0
// A whole document's texts for a translation by the agent (docs/spec/translate-document.md,
// Outside agents): writeTexts, and what `design_read { texts: true }` gives.
import { z } from 'zod'
import { listedTexts } from '@gladoffice/i18n/translate-texts'
import { OpError } from '@gladoffice/platform/op-catalog'
import { designTexts, writeDesignTexts } from '../translate/texts'
import type { ArtboardDocument } from '../types'
import { message, type OpRecord } from './op-common'

export const TEXT_OP_SCHEMAS = {
  writeTexts: z
    .object({
      op: z.literal('writeTexts'),
      texts: z.record(z.string(), z.string()).describe('id to text, as read with texts'),
      lang: z.string().min(2).describe('their language, such as fr: sets the direction and fonts'),
    })
    .describe(
      'Write a translation of the texts that a read with texts gives: every <n>…</n> and <n/> mark exactly once, moved with its words. overflow lists the boxes the text no longer fits',
    ),
} as const

/** `page` counts from 0, as the pages of every read. */
export const readTexts = (doc: ArtboardDocument, page?: number) => ({
  texts: listedTexts(designTexts(doc)).filter((text) => page === undefined || text.page === page),
})

export function applyTextOp(
  doc: ArtboardDocument,
  op: z.infer<typeof TEXT_OP_SCHEMAS.writeTexts>,
): OpRecord {
  try {
    const overflow = writeDesignTexts(doc, op.texts, op.lang)
    return {
      op: op.op,
      changed: Object.keys(op.texts).length,
      ...(overflow.length ? { overflow: overflow.map(({ id }) => id) } : {}),
    }
  } catch (error) {
    throw new OpError(message(error))
  }
}
