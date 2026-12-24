// SPDX-License-Identifier: Apache-2.0
// What an op takes from the ops before it without naming it (docs/spec/agent-editors.md, Op
// batches): in best-effort, an op that would take it from a refused one does not run.

type Op = Record<string, unknown>
type OpFields = { op: string; group: string; fields: Op }

export interface Carried {
  /** for the refusal: "acts on <what>" */
  what: string
  /** the op leaves a new one behind; so may an op whose name is unknown */
  sets(op: Op): boolean
  /** the op acts on the one the ops before it left (an op of an unknown name does not run) */
  uses(op: Op): boolean
}

const NO_SELECTION_GROUPS = new Set(['size', 'frames', 'document'])
/** the ops of the other groups that work the same whatever is selected */
const NO_SELECTION = new Set(
  (
    'addLayer duplicateLayer deleteLayer renameLayer moveLayer setLayer groupLayer ungroupLayer ' +
    'mergeDown activeLayer deleteMask layerStyle rasterizeLayer ' +
    'text editText shapeLayer editShape pickColor pixelArt insertPicture upscale'
  ).split(' '),
)
const LEAVES_LAYER = new Set(
  'addLayer duplicateLayer deleteLayer groupLayer ungroupLayer mergeDown layerViaCopy text shapeLayer insertPicture'.split(
    ' ',
  ),
)

export function imageCarried(ops: readonly OpFields[]): Carried[] {
  const defs = new Map(ops.map((d) => [d.op, d]))
  const def = (op: Op) => defs.get(op.op as string)
  const selects = (op: Op) => def(op)?.group === 'select'
  return [
    {
      what: 'the selection',
      sets: (op) => !def(op) || selects(op),
      uses: (op) =>
        selects(op)
          ? op.op === 'feather' || op.op === 'selectInvert' || (op.mode ?? 'replace') !== 'replace'
          : !!def(op) &&
            !NO_SELECTION_GROUPS.has(def(op)!.group) &&
            !NO_SELECTION.has(op.op as string),
    },
    {
      what: 'the active layer',
      // an op with `layer` makes that layer the active one
      sets: (op) =>
        !def(op) || op.layer !== undefined || !!op.asLayer || LEAVES_LAYER.has(op.op as string),
      uses: (op) =>
        op.layer === undefined &&
        ('layer' in (def(op)?.fields ?? {}) || op.op === 'selectColor' || op.op === 'quickSelect'),
    },
  ]
}

export function audioCarried(
  ops: readonly { op: string; schema?: { properties?: Op } }[],
): Carried[] {
  const fields = new Map(ops.map((e) => [e.op, e.schema?.properties ?? {}]))
  const known = (op: Op) => fields.has(op.op as string)
  const open = (op: Op, field: string) =>
    field in (fields.get(op.op as string) ?? {}) && op[field] === undefined
  const tracks = (op: Op) => !known(op) || op.op === 'addTrack' || op.op === 'removeTrack'
  return [
    {
      what: 'the selected track',
      sets: (op) => tracks(op) || (op.op === 'select' && op.track !== undefined),
      uses: (op) => open(op, 'track'),
    },
    {
      what: 'the selected range',
      sets: (op) => tracks(op) || op.op === 'select',
      // addTrack's `at` is 0 without one, and a label that exists keeps its place
      uses: (op) =>
        op.op !== 'addTrack' &&
        op.label === undefined &&
        (open(op, 'from') ? open(op, 'to') : open(op, 'at')),
    },
    {
      what: 'the clipboard',
      sets: (op) => !known(op) || op.op === 'copy' || op.op === 'cut',
      uses: (op) => op.op === 'paste',
    },
  ]
}
