// SPDX-License-Identifier: Apache-2.0
// The frames ops of `image_apply` (docs/spec/image-editor.md, AI): the frame strip's actions
// (src/animation/frames.ts); frames are numbered from 1 in play order.
import {
  addFrame,
  deleteFrames,
  flattenFrames,
  framesOf,
  isAnimation,
  makeAnimation,
  reorderFrames,
  setFrameDelay,
  setLoop,
} from '../animation/frames'
import type { PictureDoc } from '../doc'
import type { Key } from '../i18n'
import type { OpError, OpFailure } from '@gladoffice/platform/op-catalog'
import type { OpDef } from './catalog'

type Fail = (message: string, reason?: OpFailure['reason'], extra?: Partial<OpFailure>) => OpError

export function frameOp(
  doc: PictureDoc,
  def: OpDef,
  raw: Record<string, unknown>,
  name: (key: Key) => string,
  fail: Fail,
): string {
  if (def.op === 'makeAnimation') {
    if (isAnimation(doc.layers))
      throw fail('the picture is an animation already (image_read lists its frames)')
    if (!doc.layers.some((l) => !l.kind && l.parent === undefined))
      throw fail('no pixel layer at the top level to make frames of')
    makeAnimation(doc, name('frames'))
    return `animation made: ${framesOf(doc.layers).length} frame(s)`
  }
  if (!isAnimation(doc.layers))
    throw fail(
      'the picture is not an animation: run makeAnimation first (it makes frames of the layers)',
    )
  const frames = framesOf(doc.layers)
  const frame = (n: number) => {
    if (n > frames.length)
      throw fail(`frame ${n} does not exist`, 'target_not_found', {
        valid_range: [1, frames.length],
      })
    return frames[n - 1]!
  }
  switch (def.op) {
    case 'setFrameDelay': {
      const chosen = raw.frames ? (raw.frames as number[]).map(frame) : frames
      setFrameDelay(doc, chosen, raw.ms as number)
      return `${chosen.length} frame(s) at ${raw.ms as number} ms`
    }
    case 'reorderFrames': {
      const order = raw.order as number[]
      if (order.length !== frames.length || new Set(order).size !== order.length)
        throw fail(`order lists every frame number from 1 to ${frames.length} once`)
      reorderFrames(doc, order.map(frame))
      return 'frames reordered'
    }
    case 'addFrame': {
      const n = raw.after as number
      if (frame(n).kind) throw fail(`frame ${n} is a group: only a pixel frame is duplicated`)
      addFrame(doc, frame(n))
      return `frame ${n + 1} added (layer #${doc.active})`
    }
    case 'deleteFrame': {
      const n = raw.frame as number
      const gone = frame(n)
      if (frames.length < 2) throw fail('the last frame stays')
      deleteFrames(doc, [gone])
      return `frame ${n} deleted, ${frames.length - 1} left`
    }
    case 'setLoop':
      setLoop(doc, raw.plays as number)
      return raw.plays ? `plays ${raw.plays as number} time(s)` : 'plays forever'
    case 'flattenFrames':
      flattenFrames(doc)
      return 'frames flattened to layers'
  }
  throw fail(`op ${def.op} is not supported`)
}
