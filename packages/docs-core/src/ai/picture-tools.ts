// SPDX-License-Identifier: Apache-2.0
import type { Node as PmNode } from '@tiptap/pm/model'
import type { AgentToolDef } from '../shared/ipc'
import type { CropRect } from '../editor/image-actions'

/** Picture › Change Picture and Picture › Crop for existing pictures, addressed by block index. */
export const REPLACE_PICTURE_TOOL: AgentToolDef = {
  name: 'replace_picture',
  description:
    'Replace the image of an existing picture block, like Picture › Change Picture: the picture keeps its width, alignment, wrapping and position; the height follows the new image. Use when the user asks to swap a picture for another one they attached, or a library picture (name). Give url or name.',
  inputSchema: {
    type: 'object',
    properties: {
      blockIndex: { type: 'integer', description: 'block index of the picture (an image block)' },
      url: { type: 'string', description: 'the new image (png/jpg/gif)' },
      name: { type: 'string', description: 'from picture_search' },
    },
    required: ['blockIndex'],
  },
}

export const CROP_PICTURE_TOOL: AgentToolDef = {
  name: 'crop_picture',
  description:
    'Crop an existing picture block, like Picture › Crop: each side gives the fraction of the image to cut away from that edge (0.1 = 10%). The cut-away part is removed from the picture; the picture keeps its width and the height follows the new aspect ratio.',
  inputSchema: {
    type: 'object',
    properties: {
      blockIndex: { type: 'integer', description: 'block index of the picture (an image block)' },
      left: { type: 'number', description: 'fraction of the width to cut from the left (0-1)' },
      top: { type: 'number', description: 'fraction of the height to cut from the top (0-1)' },
      right: { type: 'number', description: 'fraction of the width to cut from the right (0-1)' },
      bottom: {
        type: 'number',
        description: 'fraction of the height to cut from the bottom (0-1)',
      },
    },
    required: ['blockIndex'],
  },
}

/** The top-level picture block at `blockIndex` and its position, or why it cannot be used. */
export function pictureBlock(
  doc: PmNode,
  blockIndex: unknown,
): { node: PmNode; pos: number } | { error: string } {
  if (
    !Number.isInteger(blockIndex) ||
    Number(blockIndex) < 0 ||
    Number(blockIndex) >= doc.childCount
  )
    return {
      error: `blockIndex must be 0-${doc.childCount - 1}; call get_document_context for fresh indexes`,
    }
  const node = doc.child(Number(blockIndex))
  if (node.type.name !== 'docProtected' || node.attrs.blockType !== 'image')
    return { error: `block ${blockIndex} is not a picture` }
  let pos = 0
  for (let i = 0; i < Number(blockIndex); i++) pos += doc.child(i).nodeSize
  return { node, pos }
}

/** The kept part of the picture as crop-dialog fractions, or a validation error. */
export function resolveCrop(
  input: Record<string, unknown>,
): { crop: CropRect } | { error: string } {
  const side = (key: 'left' | 'top' | 'right' | 'bottom'): number | null => {
    const value = input[key]
    if (value === undefined) return 0
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1
      ? value
      : null
  }
  const [left, top, right, bottom] = (['left', 'top', 'right', 'bottom'] as const).map(side)
  if (left === null || top === null || right === null || bottom === null)
    return { error: 'left, top, right and bottom must be fractions from 0 to below 1' }
  if (left + top + right + bottom === 0) return { error: 'give at least one side to cut' }
  if (left + right > 0.98 || top + bottom > 0.98)
    return { error: 'the crop would leave almost nothing of the picture' }
  return { crop: { l: left, t: top, r: 1 - right, b: 1 - bottom } }
}
