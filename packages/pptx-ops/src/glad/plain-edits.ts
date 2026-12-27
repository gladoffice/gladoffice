// SPDX-License-Identifier: Apache-2.0
import { commonEnds, getSlideNotes, type EmuRect, type Paragraph } from '@gladoffice/pptx-engine'
import {
  resolveElement,
  resolveSlide,
  type Op,
  type OpContext,
  type OpRecord,
} from '../ops/registry'
import type { EditParagraph } from '../types'

function plain(p: EditParagraph) {
  return (
    Object.keys(p).length === 1 &&
    p.runs.every((r) => Object.keys(r).length === 1 && typeof r.text === 'string')
  )
}

const text = (p: Paragraph | EditParagraph) => p.runs.map((r) => r.text).join('')

export function unchangedEdit(op: Op, ctx: OpContext): OpRecord | undefined {
  if (op.op === 'setNotes') {
    const { slide } = resolveSlide(ctx, op)
    if (getSlideNotes(ctx.opened.archive, slide.path) === op.text) return { op, after: op.text }
    return
  }
  if (op.group || op.target?.part) return
  if (op.op === 'setTransform' && !op.resizeTableGrid) {
    const { el } = resolveElement(ctx, op)
    const { offset, rot } = el.transform
    const box = op.box as EmuRect
    if (
      box.x === offset.x &&
      box.y === offset.y &&
      box.cx === offset.cx &&
      box.cy === offset.cy &&
      (op.rotDeg === undefined || Math.round(Number(op.rotDeg) * 60000) === rot)
    )
      return { op, before: { ...offset, rot }, after: { ...box, rotDeg: rot / 60000 } }
  }
  if (op.op !== 'setText' && op.op !== 'setTableCell') return
  const { el } = resolveElement(ctx, op)
  const cell = el.type === 'table' ? el.rows[op.row as number]?.[op.col as number] : undefined
  const old = el.type === 'text' || el.type === 'shape' ? el.text : cell?.text
  const next = op.paragraphs as EditParagraph[]
  if (!old || cell?.merged || old.paragraphs.length !== next.length) return
  if (next.every((p, i) => plain(p) && text(p) === text(old.paragraphs[i]!)))
    return cell ? { op } : { op, before: next.map(text).join('\n'), after: { levelDirty: false } }
}

// A plain paragraph from the CLI has no source indices. Keep the original runs
// when the changed span lies within one of them.
export function editWithinRun(old: Paragraph, p: EditParagraph): Paragraph | undefined {
  if (p.runs.length !== 1 || old.runs.length < 2 || !plain(p)) return
  const before = text(old),
    after = text(p)
  if (before === after) return old
  const { prefix, suffix } = commonEnds(before, after)
  let start = 0
  for (const run of old.runs) {
    const end = start + run.text.length
    if (
      start <= prefix &&
      end >= before.length - suffix &&
      !run.field &&
      !run.rawXml &&
      run.text !== '\n'
    ) {
      const replacement = after.slice(start, after.length - (before.length - end))
      return { ...old, runs: old.runs.map((r) => (r === run ? { ...r, text: replacement } : r)) }
    }
    start = end
  }
}
