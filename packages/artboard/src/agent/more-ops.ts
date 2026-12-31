// SPDX-License-Identifier: Apache-2.0
import type { ArtboardDocument, Page } from '../types'
import { ACTION_NOTES, ACTION_OP_SCHEMAS, applyActionOp } from './action-ops'
import { COMMENT_NOTES, COMMENT_OP_SCHEMAS, applyCommentOp } from './comment-ops'
import type { OpContext, OpRecord } from './op-common'
import { OUTLINE_OP_SCHEMAS, applyOutlineOp } from './outline-ops'
import { PARAGRAPH_NOTES, PARAGRAPH_OP_SCHEMAS, applyParagraphOp } from './paragraph-ops'
import { PHOTO_OP_SCHEMAS, applyPhotoOp } from './photo-ops'
import { PICTURE_NOTES, PICTURE_OP_SCHEMAS, applyPictureOp } from './picture-ops'
import { TEXT_OP_SCHEMAS, applyTextOp } from './text-ops'
import { TABLE_SIZE_NOTES, TABLE_SIZE_OP_SCHEMAS, applyTableSizeOp } from './table-size-ops'

/**
 * Comments, generated pictures, paragraphs and table sizes (docs/spec/agent-editors.md): the
 * op modules design-ops.ts adds to its catalog as one entry, and what `design read` shows of
 * a page's comments.
 */

export const MORE_OP_SCHEMAS = {
  ...ACTION_OP_SCHEMAS,
  ...COMMENT_OP_SCHEMAS,
  ...OUTLINE_OP_SCHEMAS,
  ...PICTURE_OP_SCHEMAS,
  ...PHOTO_OP_SCHEMAS,
  ...PARAGRAPH_OP_SCHEMAS,
  ...TABLE_SIZE_OP_SCHEMAS,
  ...TEXT_OP_SCHEMAS,
} as const

type MoreOpName = keyof typeof MORE_OP_SCHEMAS

/** the op groups of their own, and the ops that join the tables group */
export const MORE_GROUPS: { name: string; summary: string; ops: MoreOpName[] }[] = [
  {
    name: 'comments',
    summary: 'review comments',
    ops: Object.keys(COMMENT_OP_SCHEMAS) as MoreOpName[],
  },
  {
    name: 'pictures',
    summary: 'photo pages and films, QR codes, equations, cut-outs',
    ops: Object.keys({ ...PHOTO_OP_SCHEMAS, ...PICTURE_OP_SCHEMAS }) as MoreOpName[],
  },
  {
    name: 'text',
    summary: 'paragraph spacing, levels and direction, WordArt, outlines',
    ops: [
      ...(Object.keys(PARAGRAPH_OP_SCHEMAS) as MoreOpName[]),
      'setWordArt',
      'writeTexts',
      'textToOutlines',
    ],
  },
]
export const MORE_TABLE_OPS = Object.keys(TABLE_SIZE_OP_SCHEMAS) as MoreOpName[]

/** the guide lines after each group's ops */
export const MORE_NOTES: Record<string, string[]> = {
  comments: COMMENT_NOTES,
  pictures: PICTURE_NOTES,
  text: [...PARAGRAPH_NOTES, ...ACTION_NOTES],
}
export { TABLE_SIZE_NOTES }

export function applyMoreOp(
  doc: ArtboardDocument,
  op: { op: string } & Record<string, unknown>,
  context: OpContext,
): OpRecord {
  if (op.op in ACTION_OP_SCHEMAS) return applyActionOp(doc, op as never)
  if (op.op in COMMENT_OP_SCHEMAS) return applyCommentOp(doc, op as never)
  if (op.op in OUTLINE_OP_SCHEMAS) return applyOutlineOp(doc, op as never, context)
  if (op.op in PICTURE_OP_SCHEMAS) return applyPictureOp(doc, op as never, context)
  if (op.op in PHOTO_OP_SCHEMAS) return applyPhotoOp(doc, op as never, context)
  if (op.op in PARAGRAPH_OP_SCHEMAS) return applyParagraphOp(doc, op as never)
  if (op.op in TEXT_OP_SCHEMAS) return applyTextOp(doc, op as never)
  return applyTableSizeOp(doc, op as never)
}

/** a page's comments as `design read` lists them: who, what, when, the thread and its state */
export function commentsOf(page: Page): { comments?: Record<string, unknown>[] } {
  if (!page.comments?.length) return {}
  return {
    comments: page.comments.map(({ id, author, text, at, parent, resolved, readOnly }) => ({
      id,
      author,
      text,
      at,
      ...(parent ? { parent } : {}),
      ...(resolved ? { resolved } : {}),
      ...(readOnly ? { readOnly } : {}),
    })),
  }
}
