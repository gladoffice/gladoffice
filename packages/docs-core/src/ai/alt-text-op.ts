// SPDX-License-Identifier: Apache-2.0
// setAltText (docs/spec/document-accessibility.md, Part A): Word's Alt Text pane on existing
// pictures, charts, diagrams and shapes. Loaded on use with the other more-ops
// (more-op-catalog.ts).
import { withDrawingAlt, type DrawingAlt } from '@gladoffice/docx-engine'
import { altOfNode } from '../accessibility'
import type { MoreOpRun } from './more-op-catalog'
import { validateShape } from './ops/validate'
import { markChanged, matchTarget, scopedRunPictures, targetOf } from './ops/targets'

export const ALT_TEXT_SIGNATURE =
  '{ op: "setAltText", target, text: "…" | decorative: true, pictureIndex?: n(0-based) }  // the alternative text a screen reader says for a picture, chart, diagram or shape (a text block: its pictures, or only the pictureIndex-th): say in a sentence what it shows, not "picture of"; "" removes it; decorative: true marks one that carries no meaning, so it is passed over'

export const ALT_TEXT_RUN: MoreOpRun = {
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    if ((typeof op.text === 'string') === (op.decorative === true))
      return `${where}: give either text (a string) or decorative: true`
    if (
      op.pictureIndex !== undefined &&
      !(Number.isInteger(op.pictureIndex) && Number(op.pictureIndex) >= 0)
    )
      return `${where}: pictureIndex must be a whole number from 0`
    return null
  },
  apply(op, env) {
    const { tr, sel, ctx } = env
    const target = targetOf(op)
    const wanted: DrawingAlt = op.decorative
      ? { text: '', decorative: true }
      : { text: String(op.text).trim() }
    const matched = matchTarget(tr.doc, target, sel)
    let found = 0
    let changed = 0
    for (const b of matched) {
      const drawings =
        b.node.type.name === 'docProtected'
          ? [b]
          : scopedRunPictures(b, target, sel).filter(
              (_, i) => op.pictureIndex === undefined || i === op.pictureIndex,
            )
      for (const { node, pos } of drawings) {
        const held = altOfNode(node)
        if (!held) continue
        found++
        if (held.vml && wanted.decorative)
          throw new Error(
            'setAltText: a picture in the old VML form cannot be marked decorative; give it a text',
          )
        if (held.text === wanted.text && held.decorative === wanted.decorative) continue
        const change =
          node.type.name === 'docInlineImage'
            ? { xml: withDrawingAlt(String(node.attrs.xml), wanted) }
            : { alt: { ...wanted, ...(held.vml && { vml: true }) } }
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...change })
        markChanged(tr, b.pos, ctx)
        changed++
      }
    }
    if (!found) throw new Error('setAltText: the target holds no picture, chart, diagram or shape')
    return { op: op.op, matched: found, changed, skippedProtected: 0 }
  },
}
