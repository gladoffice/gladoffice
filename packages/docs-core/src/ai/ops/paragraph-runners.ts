// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Node as PmDocNode } from '@tiptap/pm/model'
import { dirFlipAttrs, effectiveBidi, turnParagraph } from '../../editor/direction'
import type { Op, OpResult, RunEnv } from '../ops'
import { changedAttrs, matchTarget, paragraphsIn, scopedRange, targetOf } from './targets'

// The paragraph runners of the ribbon's own ops, which Docs opens with; the model's are in
// runners.ts and load on use (docs/spec/quality.md, Budgets).

/**
 * Patch paragraph attrs on every paragraph the matched blocks contain. The one
 * implementation behind the model's setParagraphFormat and the ribbon's
 * setParagraphAttrs; `imageAlign` (UI alignment) also lands on matched image
 * blocks as their w:jc. An explicit spacing value turns Word's "Auto" spacing off.
 * `direction` flips each paragraph as the ribbon's direction buttons do, before the patch.
 */
export function applyParagraphPatch(
  env: RunEnv,
  op: Op,
  patch: Record<string, unknown>,
  imageAlign?: unknown,
  direction?: 'ltr' | 'rtl',
  touched = new Set<number>(),
  perParagraph?: (node: PmDocNode, blockIndex: number) => Record<string, unknown>,
): OpResult {
  const { tr, ctx, sel } = env
  const target = targetOf(op)
  const matched = matchTarget(tr.doc, target, sel)
  const scoped = scopedRange(target, sel)
  if ('spaceBefore' in patch && !('spaceBeforeAuto' in patch)) patch.spaceBeforeAuto = false
  if ('spaceAfter' in patch && !('spaceAfterAuto' in patch)) patch.spaceAfterAuto = false
  let skippedProtected = 0
  for (const b of matched) {
    if (b.node.type.name === 'docProtected') {
      if (imageAlign !== undefined && b.node.attrs.blockType === 'image') {
        const align = imageAlign ?? null
        if (b.node.attrs.imageAlign !== align) {
          tr.setNodeMarkup(b.pos, undefined, { ...b.node.attrs, imageAlign: align })
          touched.add(b.pos)
        }
      } else {
        skippedProtected++
      }
      continue
    }
    for (const p of paragraphsIn(b, scoped)) {
      const bidi = direction === 'rtl'
      const flip =
        direction !== undefined &&
        p.node.attrs.bidi !== undefined &&
        effectiveBidi(p.node.attrs) !== bidi
      const attrs = {
        ...(flip ? dirFlipAttrs(p.node.attrs, bidi) : p.node.attrs),
        ...patch,
        ...perParagraph?.(p.node, b.index),
      }
      const dirty = Object.keys(attrs).some((k) => attrs[k] !== p.node.attrs[k])
      if (!dirty) continue
      if (flip) turnParagraph(tr, p.pos, changedAttrs(ctx, attrs))
      else tr.setNodeMarkup(p.pos, undefined, changedAttrs(ctx, attrs))
      touched.add(p.pos)
    }
  }
  return { op: op.op, matched: matched.length, changed: touched.size, skippedProtected }
}

/** UI: raw paragraph attrs (any schema attr, e.g. lineRule / tabStops / dropCap); align also lands on images */
export function runSetParagraphAttrs(op: Op, env: RunEnv): OpResult {
  const attrs = { ...(op.attrs as Record<string, unknown>) }
  return applyParagraphPatch(env, op, attrs, 'align' in attrs ? attrs.align : undefined)
}

/** Word's ribbon indent step: half an inch, in twips */
const INDENT_STEP = 720

/** UI: ribbon increase/decrease indent — list items change level, paragraphs and headings snap to the next half-inch stop */
export function runStepIndent(op: Op, env: RunEnv): OpResult {
  const { tr, ctx, sel } = env
  const delta = Number(op.delta)
  const target = targetOf(op)
  const matched = matchTarget(tr.doc, target, sel)
  const scoped = scopedRange(target, sel)
  let changed = 0
  for (const b of matched) {
    for (const p of paragraphsIn(b, scoped)) {
      if (p.node.type.name === 'docListItem') {
        const ilvl = Number(p.node.attrs.ilvl) || 0
        const next = Math.min(Math.max(ilvl + delta, 0), 8)
        if (next === ilvl) continue
        tr.setNodeMarkup(p.pos, undefined, changedAttrs(ctx, { ...p.node.attrs, ilvl: next }))
        changed++
        continue
      }
      const cur = Number(p.node.attrs.indentLeft) || 0
      const next =
        delta > 0
          ? Math.floor(cur / INDENT_STEP) * INDENT_STEP + INDENT_STEP
          : Math.max(Math.ceil(cur / INDENT_STEP) * INDENT_STEP - INDENT_STEP, 0)
      if (next === cur) continue
      tr.setNodeMarkup(
        p.pos,
        undefined,
        changedAttrs(ctx, { ...p.node.attrs, indentLeft: next || null }),
      )
      changed++
    }
  }
  return { op: 'stepIndent', matched: matched.length, changed, skippedProtected: 0 }
}

/**
 * UI: Word's Ctrl+T / Ctrl+Shift+T — a hanging indent moves the left indent one
 * stop right while pulling the first line back by the same amount, so
 * continuation lines sit under the body text; the reverse walks it back and
 * only clears the negative first line once the left indent is home.
 */
export function runStepHangingIndent(op: Op, env: RunEnv): OpResult {
  const { tr, ctx, sel } = env
  const delta = Number(op.delta)
  const target = targetOf(op)
  const matched = matchTarget(tr.doc, target, sel)
  const scoped = scopedRange(target, sel)
  let changed = 0
  for (const b of matched) {
    for (const p of paragraphsIn(b, scoped)) {
      const left = Number(p.node.attrs.indentLeft) || 0
      const nextLeft = Math.max(
        delta > 0
          ? Math.floor(left / INDENT_STEP) * INDENT_STEP + INDENT_STEP
          : Math.ceil(left / INDENT_STEP) * INDENT_STEP - INDENT_STEP,
        0,
      )
      const nextHanging = nextLeft > 0 ? -Math.min(nextLeft, INDENT_STEP) : 0
      if (nextLeft === left && nextHanging === (Number(p.node.attrs.indentFirstLine) || 0)) continue
      tr.setNodeMarkup(
        p.pos,
        undefined,
        changedAttrs(ctx, {
          ...p.node.attrs,
          indentLeft: nextLeft || null,
          indentFirstLine: nextHanging || null,
        }),
      )
      changed++
    }
  }
  return { op: 'stepHangingIndent', matched: matched.length, changed, skippedProtected: 0 }
}

/** UI: Paragraph dialog outline level — a direct w:outlineLvl, the style stays (Word never restyles for it) */
export function runSetOutlineLevel(op: Op, env: RunEnv, touched = new Set<number>()): OpResult {
  const { tr, schema, ctx, sel } = env
  const level = Number(op.level)
  const target = targetOf(op)
  const matched = matchTarget(tr.doc, target, sel)
  const scoped = scopedRange(target, sel)
  let skippedProtected = 0
  for (const b of matched) {
    if (b.node.type.name === 'docProtected') {
      skippedProtected++
      continue
    }
    for (const p of paragraphsIn(b, scoped)) {
      const name = p.node.type.name
      const isHeading = name === 'docHeading'
      // a styled heading's level belongs to its style; list items have no level slot
      if (isHeading ? !p.node.attrs.outlineOnly : name !== 'docParagraph') continue
      if (level === 0) {
        if (!isHeading) continue
        const { level: _l, outlineOnly: _o, ...rest } = p.node.attrs
        tr.setNodeMarkup(p.pos, schema.nodes.docParagraph, changedAttrs(ctx, rest))
      } else {
        if (isHeading && Number(p.node.attrs.level) === level) continue
        const attrs = { ...p.node.attrs, level, outlineOnly: true }
        tr.setNodeMarkup(p.pos, schema.nodes.docHeading, changedAttrs(ctx, attrs))
      }
      touched.add(p.pos)
    }
  }
  return { op: 'setOutlineLevel', matched: matched.length, changed: touched.size, skippedProtected }
}
