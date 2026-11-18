// SPDX-License-Identifier: Apache-2.0
/**
 * The catalogue's label ops (docs/spec/audio.md, More effects › Labels): add, change and
 * remove the document's labels, points or ranges on its timeline. `./ops` merges them into
 * the catalogue; each commits with the rest of its batch as one undo step.
 */
import { didYouMean, OpError, type JsonSchema } from '@gladoffice/platform/op-catalog'
import type { AudioDoc, Label } from './model'

const num = (description: string): JsonSchema => ({ type: 'number', description, minimum: 0 })
const text: JsonSchema = { type: 'string', description: "the label's text" }
const label: JsonSchema = { type: 'string', description: 'label id from audio_read (l1, l2…)' }

export const LABEL_OPS = {
  addLabel: {
    group: 'labels',
    note: 'Add a label: a point at `at` seconds, or a range from `at` to `to` (default: the selection, a range when it is one, else the cursor). Labels name parts of the sound; they stay where they are when the sound is edited.',
    fields: { text, at: num('seconds'), to: num('seconds, the end of a range') },
    required: ['text'],
    example: '{"op":"addLabel","text":"Chorus","at":42,"to":71.5}',
  },
  setLabel: {
    group: 'labels',
    note: 'Change a label: its `text`, or move it to `at` (a range keeps its length unless `to` is given).',
    fields: { label, text, at: num('seconds'), to: num('seconds, the end of a range') },
    required: ['label'],
    example: '{"op":"setLabel","label":"l2","text":"Verse 2"}',
  },
  removeLabel: {
    group: 'labels',
    note: 'Remove a label.',
    fields: { label },
    required: ['label'],
  },
}

type LabelOpName = keyof typeof LABEL_OPS
export const isLabelOp = (name: string): name is LabelOpName => name in LABEL_OPS

const seconds = (frames: number, rate: number) => Math.round((frames / rate) * 1000) / 1000

/** a time on the document, at most its end */
function frameOf(doc: AudioDoc, field: string, value: number, usage: string): number {
  const frame = Math.round(value * doc.sampleRate)
  if (frame > doc.length)
    throw new OpError(
      `${field}: ${value} s is past the end of the sound (${seconds(doc.length, doc.sampleRate)} s)`,
      'out_of_range',
      { valid_range: [0, seconds(doc.length, doc.sampleRate)], usage },
    )
  return frame
}

function labelOf(doc: AudioDoc, id: unknown, usage: string): Label {
  const found = doc.labels.find((l) => l.id === id)
  if (found) return found
  const ids = doc.labels.map((l) => l.id)
  const guess = didYouMean(String(id), ids)
  throw new OpError(
    `label: no label "${String(id)}"${guess ? ` (did you mean "${guess}"?)` : ''}`,
    'target_not_found',
    { available: ids, usage },
  )
}

const describe = (l: Label, rate: number) =>
  `"${l.text}" (${l.id}) at ${seconds(l.at, rate)}${l.end > l.at ? `–${seconds(l.end, rate)}` : ''} s`

/**
 * One label op on `doc`, the selection in frames giving `addLabel` its default place;
 * the summary line.
 */
export function applyLabelOp(
  doc: AudioDoc,
  op: { op: LabelOpName } & Record<string, unknown>,
  selection: { start: number; end: number },
  usage: string,
): string {
  const rate = doc.sampleRate
  const at = (field: 'at' | 'to') =>
    op[field] === undefined ? undefined : frameOf(doc, field, op[field] as number, usage)
  const ordered = (a: number, b: number) => {
    if (b < a)
      throw new OpError(`to: must not be before at (${seconds(a, rate)} s)`, 'out_of_range', {
        usage,
      })
  }
  if (op.op === 'addLabel') {
    const start = at('at') ?? Math.min(selection.start, doc.length)
    const end = at('to') ?? (op.at === undefined ? Math.min(selection.end, doc.length) : start)
    ordered(start, end)
    const added: Label = { id: doc.nextLabelId(), at: start, end, text: op.text as string }
    doc.setLabels([...doc.labels, added])
    return `added label ${describe(added, rate)}`
  }
  const old = labelOf(doc, op.label, usage)
  if (op.op === 'removeLabel') {
    doc.setLabels(doc.labels.filter((l) => l !== old))
    return `removed label ${describe(old, rate)}`
  }
  const start = at('at') ?? old.at
  const end = at('to') ?? (op.at === undefined ? old.end : start + old.end - old.at)
  if (op.to === undefined && end > doc.length)
    throw new OpError(
      `at: the label's range would end past the sound (${seconds(doc.length, rate)} s)`,
      'out_of_range',
      { usage },
    )
  ordered(start, end)
  const changed: Label = {
    ...old,
    at: start,
    end,
    text: (op.text as string | undefined) ?? old.text,
  }
  doc.setLabels(doc.labels.map((l) => (l === old ? changed : l)))
  return `set label ${describe(changed, rate)}`
}
