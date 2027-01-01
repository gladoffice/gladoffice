// SPDX-License-Identifier: Apache-2.0
// Insert › Drop Cap (docs/spec/docs-word-fidelity.md, 18, Drop caps). Loaded with the other more-ops
// (ai/more-op-catalog.ts).
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import type { RunEnv } from '../ai/ops'
import { changedAttrs, type TopBlock } from '../ai/ops/targets'
import { computeLineHeight, lineHeightFactor } from '../line-metrics/font-metrics'
import { textHasCjk } from '../line-metrics/line-css'
import { standsAlone } from './decoration-extensions/paragraph-marks'
import { PARAGRAPH_ANCHORS } from './revision-fields'
import { defaultParagraphStyle } from './text-style-resolve'

export interface DropCap {
  type: string
  lines?: number
}

/** how far a letter's ink reaches above and below the baseline, of its size */
const LATIN_INK = [0.66, 0] as const
const CJK_INK = [0.85, 0.07] as const
/** a font's descent, of its line */
const DESCENT = 0.22

const textStyle = (node?: PmNode) =>
  node?.marks.find((mark) => mark.type.name === 'docTextStyle')?.attrs ?? {}
const isDeleted = (node: PmNode) => node.marks.some((mark) => mark.type.name === 'del')

function restyled(node: PmNode, attrs: Record<string, unknown>): PmNode {
  const type = node.type.schema.marks.docTextStyle!
  return node.mark(type.create({ ...textStyle(node), ...attrs }).addToSet(node.marks))
}

/**
 * The initial's size, line and position as Word sets them: its ink goes from the top of the first
 * line's letters to the bottom of the last one's. Word puts the baseline of an exact line at four
 * fifths of it.
 */
function measure(letter: PmNode, body: PmNode, lines: number, env: RunEnv, block: number) {
  const { styles, docDefaults } = env.editor.storage.listNumbering
  const run = textStyle(letter)
  const char = styles?.get(String(run.styleId))?.display
  const para = (styles?.get(String(body.attrs.styleId)) ?? defaultParagraphStyle(styles))?.display
  const half = [run, char, para, docDefaults].find((from) => from?.sizeHalfPoints)?.sizeHalfPoints
  const size = (half ?? 20) / 2
  const cjk = textHasCjk(letter.text!)
  const slot = cjk ? 'eastAsiaFont' : 'fontAscii'
  const fallback = cjk ? docDefaults?.eastAsiaFont : docDefaults?.asciiFont
  const font = run[slot] ?? char?.[slot] ?? para?.[slot] ?? fallback ?? ''
  const natural = size * lineHeightFactor(font)
  const spacing = [body.attrs, para, docDefaults].find((s) => s?.lineRawTwips || s?.lineSpacing)
  const pitch = (body.attrs.snapToGrid !== false && env.ctx.lineUnitTwips?.(block)) || 240
  // computeLineHeight counts in pixels; 240 twips is a section without a line grid
  const line =
    computeLineHeight(
      natural / 0.75,
      spacing?.lineRule ?? 'auto',
      spacing?.lineRawTwips ?? (spacing?.lineSpacing ?? 1) * 240,
      pitch === 240 ? undefined : { type: 'lines', linePitch: pitch },
    ) * 0.75
  const [above, below] = cjk ? CJK_INK : LATIN_INK
  const big = ((lines - 1) * line) / (above + below) + size
  const raised = DESCENT * natural - 0.2 * lines * line + below * (big - size)
  return {
    lineRawTwips: Math.round(lines * line * 20),
    look: {
      sizeHalfPoints: Math.round(big * 2),
      positionHalfPoints: Math.round(raised * 2) || null,
    },
  }
}

/** takes the initial of the paragraph at `pos` back into it; the paragraph's new place */
function takeBack(tr: Transaction, pos: number): number {
  const body = tr.doc.nodeAt(pos)!
  const initial = tr.doc.resolve(pos).nodeBefore
  if (!initial || !standsAlone(initial, body)) {
    if (body.attrs.dropCap) tr.setNodeAttribute(pos, 'dropCap', null)
    return pos
  }
  const { sizeHalfPoints = null, positionHalfPoints = null } = textStyle(
    body.children.find((child) => child.isText && !isDeleted(child)),
  )
  const letters = initial.children.map((child) =>
    child.isText ? restyled(child, { sizeHalfPoints, positionHalfPoints }) : child,
  )
  tr.insert(pos + 1, letters)
  for (const name of PARAGRAPH_ANCHORS)
    if (initial.attrs[name])
      tr.setNodeAttribute(pos, name, [...initial.attrs[name], ...(body.attrs[name] ?? [])])
  const start = pos - initial.nodeSize
  tr.delete(start, pos)
  return start
}

/** gives the paragraph at `pos` its initial, in a paragraph before it */
function enlarge(tr: Transaction, pos: number, cap: DropCap, env: RunEnv, block: number): void {
  const body = tr.doc.nodeAt(pos)!
  const index = body.children.findIndex((child) => !isDeleted(child))
  const first = body.maybeChild(index)
  const initial = first?.isText && /^\S\p{M}*/u.exec(first.text!)?.[0]
  if (!initial) return
  const from = body.children.slice(0, index).reduce((sum, child) => sum + child.nodeSize, 0)
  const to = from + initial.length
  if (to === body.content.size) return
  const lines = cap.lines ?? 3
  const letter = first.cut(0, initial.length)
  const { lineRawTwips, look } = measure(letter, body, lines, env, block)
  const { styleId, level, outlineOnly, bidi, bidiInferred, indentLeft, spaceBefore } = body.attrs
  const heading = body.type.name === 'docHeading'
  const type = heading ? body.type : body.type.schema.nodes.docParagraph!
  const attrs = {
    ...{ styleId, bidi, bidiInferred, indentLeft, indentFirstLine: 0, spaceBefore, spaceAfter: 0 },
    ...(heading && { level, outlineOnly }),
    ...{ lineRule: 'exact', lineRawTwips, keepNext: true },
    dropCap: JSON.stringify({ type: cap.type, lines }),
  }
  tr.delete(pos + 1 + from, pos + 1 + to)
  tr.insert(pos, type.create(changedAttrs(env.ctx, attrs), restyled(letter, look)))
}

/**
 * Sets, changes or takes off the drop cap of these blocks; an initial stands for the paragraph
 * beside it. A table's paragraphs get none: Word shows a frame in a cell as plain text.
 */
export function setDropCap(
  blocks: TopBlock[],
  cap: DropCap | null,
  env: RunEnv,
  touched: Set<number>,
): void {
  const { tr } = env
  const bodies = new Map<number, number>()
  for (const { node, pos, index } of blocks) {
    if (!node.isTextblock) continue
    const end = pos + node.nodeSize
    bodies.set(standsAlone(node, tr.doc.nodeAt(end)) ? end : pos, index)
  }
  // from the last, so that the places of the others stay
  for (const [pos, index] of [...bodies].sort(([a], [b]) => b - a)) {
    const { doc } = tr
    const body = takeBack(tr, pos)
    if (cap) enlarge(tr, body, cap, env, index)
    if (!tr.doc.eq(doc)) touched.add(pos)
  }
}
