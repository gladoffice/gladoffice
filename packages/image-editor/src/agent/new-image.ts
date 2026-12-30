// SPDX-License-Identifier: Apache-2.0
// A new, blank picture as an image op (docs/spec/image-editor.md, AI › document): what the
// start card's Start drawing makes, for the assistant on a new image and for `image apply`
// on a file that does not exist yet.
import { OpError } from '@gladoffice/platform/op-catalog'
import { MAX_SIDE, type PictureDoc } from '../doc'
import { restart } from '../doc-steps'
import { blank } from '../pixels'
import type { OpDef } from './catalog'
import { int, req } from './fields'

export const NEW_IMAGE_OP = 'newImage'

export const NEW_IMAGE_OP_DEF: OpDef = {
  op: NEW_IMAGE_OP,
  group: 'document',
  name: 'newImage',
  note: 'a blank picture of this size: the first op of a batch, on a new image without history (image apply: a file that does not exist yet)',
  fields: {
    width: req(int(1, MAX_SIDE, 'px')),
    height: req(int(1, MAX_SIDE, 'px')),
    background: { type: 'color', description: 'fill (default #ffffff)' },
    transparent: { type: 'boolean', description: 'no fill: a transparent picture' },
  },
  examples: ['{"op":"newImage","width":1200,"height":800,"background":"#f4efe6"}'],
}

/** restarts a picture without history as the blank one the op asks for; its summary line */
export function newImage(doc: PictureDoc, raw: Record<string, unknown>): string {
  if (doc.fromFile || doc.history.steps.length)
    throw new OpError(
      `newImage starts a new picture: this one ${doc.fromFile ? 'was opened from a file' : 'has history'}; open a new image first`,
    )
  const width = raw.width as number
  const height = raw.height as number
  const first = blank(width, height)
  const color = (raw.background as string | undefined) ?? '#ffffff'
  if (!raw.transparent)
    for (let i = 0; i < first.data.length; i += 4) {
      first.data[i] = parseInt(color.slice(1, 3), 16)
      first.data[i + 1] = parseInt(color.slice(3, 5), 16)
      first.data[i + 2] = parseInt(color.slice(5, 7), 16)
      first.data[i + 3] = 255
    }
  restart(doc, first)
  return `new ${width} × ${height} picture, ${raw.transparent ? 'transparent' : color}`
}
