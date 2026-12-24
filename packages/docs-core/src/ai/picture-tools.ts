// SPDX-License-Identifier: Apache-2.0
import type { Node as PmNode } from '@tiptap/pm/model'
import type { AgentToolDef } from '../shared/ipc'
import { blockNumber } from './block-numbers'
import type { CropRect } from '../editor/image-actions'
import { runPicturesIn, runPictureView } from '../editor/run-picture'

// the CLI's crop, replace and block list read and write pictures as the in-app agent does
export { runPicturesIn, setPictureAttrs } from '../editor/run-picture'

const PICTURE_PLACE = {
  blockIndex: {
    type: 'integer',
    minimum: 0,
    description: 'the picture block, or the text block holding the picture',
  },
  pictureIndex: {
    type: 'integer',
    minimum: 0,
    description: "which of a text block's pictures, from 0",
  },
}

/** Picture › Change Picture and Picture › Crop for existing pictures, addressed by block index. */
export const REPLACE_PICTURE_TOOL: AgentToolDef = {
  name: 'replace_picture',
  description:
    'Replace the image of an existing picture, like Picture › Change Picture: the picture keeps its width, alignment, wrapping and position; the height follows the new image. Use when the user asks to swap a picture for another one they attached.',
  inputSchema: {
    type: 'object',
    properties: {
      ...PICTURE_PLACE,
      url: { type: 'string', description: 'the new image (png/jpg/gif)' },
    },
    required: ['blockIndex', 'url'],
  },
}

export const CROP_PICTURE_TOOL: AgentToolDef = {
  name: 'crop_picture',
  description:
    'Crop an existing picture block, like Picture › Crop: each side gives the fraction of the image to cut away from that edge (0.1 = 10%). The cut-away part is removed from the picture; the picture keeps its width and the height follows the new aspect ratio.',
  inputSchema: {
    type: 'object',
    properties: {
      ...PICTURE_PLACE,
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

/** The picture at `blockIndex` (a picture block, or the `pictureIndex`th picture in a text
 *  block's runs), its position and its attributes in the block picture's names, or why not. */
export function pictureBlock(
  doc: PmNode,
  blockIndex: unknown,
  pictureIndex: unknown = 0,
): { node: PmNode; pos: number; attrs: Record<string, unknown> } | { error: string } {
  if (
    !Number.isInteger(blockIndex) ||
    Number(blockIndex) < 0 ||
    Number(blockIndex) >= doc.childCount
  )
    return {
      error: `blockIndex must be 0-${doc.childCount - 1}; call get_document_context for fresh indexes`,
    }
  const node = doc.child(Number(blockIndex))
  let pos = 0
  for (let i = 0; i < Number(blockIndex); i++) pos += doc.child(i).nodeSize
  if (node.type.name === 'docProtected' && node.attrs.blockType === 'image')
    return { node, pos, attrs: node.attrs }
  const runs = runPicturesIn(node, pos)
  const number = blockNumber(doc, Number(blockIndex))
  if (!runs.length) return { error: `block ${number} is not a picture` }
  const run = runs[Number(pictureIndex ?? 0)]
  if (!run || !Number.isInteger(pictureIndex ?? 0))
    return { error: `block ${number} has no picture ${pictureIndex ?? 0}` }
  return { ...run, attrs: runPictureView(run.node.attrs) }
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
