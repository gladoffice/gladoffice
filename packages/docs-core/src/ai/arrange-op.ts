// SPDX-License-Identifier: Apache-2.0
// arrangeObject (docs/spec/docs-shared-agent.md, Editor commands as tools): Bring to Front,
// Bring Forward, Send Backward and Send to Back on pictures and text boxes addressed by
// block, through the ribbon's own attrs (editor/floating-z-order.ts). Loaded on use with the
// other more-ops (more-op-catalog.ts).
import type { MoreOpRun } from './more-op-catalog'
import { validateShape } from './ops/validate'
import { markChanged, matchTarget, scopedRunPictures, targetOf } from './ops/targets'
import { Z_ORDER_STEPS, zOrderAttrs, type ZOrderStep } from '../editor/floating-z-order'
import { isBoxInText, runPictureView, setPictureAttrs } from '../editor/run-picture'

const arrangeable = (attrs: Record<string, unknown>) =>
  attrs.blockType === 'image' || (Array.isArray(attrs.textboxes) && attrs.textboxes.length > 0)

export const ARRANGE_SIGNATURE =
  '{ op: "arrangeObject", target, order: "front"|"forward"|"backward"|"back" }  // Arrange on the targeted pictures and text boxes (a text block: the pictures in its text): front / back = Bring to Front / Send to Back among all floating objects, forward / backward = one step; an inline picture becomes a floating one in front of the text, as in Word'

export const ARRANGE_RUN: MoreOpRun = {
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    if (!Z_ORDER_STEPS.includes(op.order as ZOrderStep))
      return `${where}: order must be ${Z_ORDER_STEPS.join(', ')}`
    return null
  },
  apply(op, env) {
    const { tr, sel, ctx } = env
    const target = targetOf(op)
    const step = op.order as ZOrderStep
    const matched = matchTarget(tr.doc, target, sel)
    let changed = 0
    for (const b of matched) {
      if (b.node.type.name !== 'docProtected') {
        // a text block: its run pictures (a picture keeps its size, so the positions hold)
        const pictures = scopedRunPictures(b, target, sel).map(({ pos }) => pos)
        // a text box among the words of a targeted block
        b.node.forEach((node, offset) => {
          if (isBoxInText(node)) pictures.push(b.pos + 1 + offset)
        })
        for (const pos of pictures) {
          const node = tr.doc.nodeAt(pos)!
          const attrs = isBoxInText(node) ? node.attrs : runPictureView(node.attrs)
          setPictureAttrs(tr, pos, node, zOrderAttrs(tr.doc, attrs, step))
        }
        if (pictures.length) markChanged(tr, b.pos, ctx)
        changed += pictures.length
        continue
      }
      if (!arrangeable(b.node.attrs)) continue
      const node = tr.doc.nodeAt(b.pos)!
      const attrs = { ...node.attrs, ...zOrderAttrs(tr.doc, node.attrs, step) }
      tr.setNodeMarkup(b.pos, undefined, attrs)
      markChanged(tr, b.pos, ctx)
      changed++
    }
    if (!changed)
      throw new Error('arrangeObject: the target holds no picture or text box to arrange')
    return { op: op.op, matched: matched.length, changed, skippedProtected: 0 }
  },
}
