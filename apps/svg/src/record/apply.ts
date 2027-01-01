// SPDX-License-Identifier: Apache-2.0
// A recording of the drawing's own scripts as layers and tracks (docs/spec/svg-record.md).
import { formatColor } from '@gladoffice/ui/color'
import { arePathDataCompatible } from '../engine/interpolate'
import { parsePathData } from '../engine/path'
import { importSvg } from '../io/svg-import'
import { withoutKeptStroke } from '../io/svg-serialization'
import {
  applyMatrix,
  compensateTransformForAnchor,
  decomposeMatrix,
  invertMatrix,
  type Matrix,
  matrixForTransform,
  multiplyMatrices,
} from '../model/geometry'
import type {
  AnimatableProperty,
  AnimTrack,
  KeyframeValue,
  NodeId,
  Project,
  SceneNode,
  Stroke,
  Transform,
  Vec2,
} from '../model/types'
import { baseFieldsOf } from '../store/path-commands'
import { fitKeys, jumpsAfter, type Series, type Span, spanOf } from './fit'
import {
  type Added,
  AT,
  frameMs,
  LAYER_KEY,
  type Loss,
  MAX_VALUES,
  NO_COLOR,
  type Recording,
  RECORD_FPS,
  type Sample,
  unseen,
} from './protocol'

const MOVES = ['x', 'y', 'rotation', 'scaleX', 'scaleY'] as const
/** how far a kept key may be off, for each of MOVES */
const MOVE_TOLERANCE = [0.25, 0.25, 0.25, 0.004, 0.004]
const COLOR_TOLERANCE = [2, 2, 2, 0.01]
/** how far apart each of a sample's numbers may be in two samples of the same moment */
const SAME_MOMENT = [
  ...[0.005, 0.005, 0.005, 0.005, 0.5, 0.5, 0.01, 0.1, 0.5],
  ...COLOR_TOLERANCE,
  ...COLOR_TOLERANCE,
]
const PLAIN_STROKE: Stroke = {
  paint: { kind: 'none' },
  width: 1,
  cap: 'butt',
  join: 'miter',
  dash: [],
  dashOffset: 0,
}

/** A layer the script changed, with a sample for every frame. */
interface Moving {
  node: SceneNode
  /** before the script ran; null: the script added it */
  base: Sample | null
  samples: Sample[]
}

const round = (value: number) => Math.round(value * 1e4) / 1e4
const matrixOf = ({ n: [a, b, c, d, e, f] }: Sample) => ({ a, b, c, d, e, f }) as Matrix

/** Outlines as numbers where all have the same commands, so they can turn into each other. */
function outlineRows(samples: Sample[]): number[][] | null {
  const names = [...new Set(samples.map(({ d }) => d))]
  if (!arePathDataCompatible(names)) return null
  const rows = new Map(names.map((d) => [d, parsePathData(d)!.flatMap(({ values }) => values)]))
  return samples.map(({ d }) => rows.get(d)!)
}

/** What of a layer changes at all, at every frame; `room` is how many numbers that may be. */
function momentsOf({ samples }: Moving, room: number): Series {
  const names = [...new Set(samples.map(({ d }) => d))]
  const outlines =
    names.length > 1 ? (outlineRows(samples) ?? samples.map(({ d }) => [names.indexOf(d)])) : null
  const changing = (rows: number[][]) =>
    rows[0]!.flatMap((value, c) => (rows.some((row) => row[c] !== value) ? [c] : []))
  const numbers = changing(samples.map(({ n }) => n))
  const points = outlines ? changing(outlines) : []
  if ((numbers.length + points.length) * samples.length > room) throw new Error('too much motion')
  return {
    rows: samples.map(({ n }, k) => [
      ...numbers.map((c) => n[c]!),
      ...points.map((c) => outlines![k]![c]!),
    ]),
    tolerance: [...numbers.map((c) => SAME_MOMENT[c]!), ...points.map(() => 0.5)],
  }
}

/** The point of a turning layer that stays where it is, if one does. */
function pivotOf(matrices: Matrix[]): Vec2 | null {
  const first = matrices[0]!
  const turned = (m: Matrix) =>
    Math.hypot(m.a - first.a, m.b - first.b, m.c - first.c, m.d - first.d)
  const far = matrices.reduce((best, m) => (turned(m) > turned(best) ? m : best))
  const back = invertMatrix({
    a: far.a - first.a,
    b: far.b - first.b,
    c: far.c - first.c,
    d: far.d - first.d,
    e: far.e - first.e,
    f: far.f - first.f,
  })
  // a layer that only moves and grows has such a point too, but far from where it is
  if (!back || !matrices.some((m) => Math.hypot(m.b - first.b, m.c - first.c) > 0.01)) return null
  const at = { x: back.e, y: back.f }
  const home = applyMatrix(first, at)
  const stays = matrices.every((m) => {
    const now = applyMatrix(m, at)
    return Math.hypot(now.x - home.x, now.y - home.y) < MOVE_TOLERANCE[0]!
  })
  return stays ? at : null
}

/** Matrices as the model's transforms, each turned on from the one before. */
function transformsOf(matrices: Matrix[], anchor: Vec2): Transform[] {
  let before = 0
  return matrices.map((matrix) => {
    const { transform } = decomposeMatrix(matrix)
    const near = (rotation: number) => rotation + 360 * Math.round((before - rotation) / 360)
    const [straight, flipped] = [near(transform.rotation), near(transform.rotation + 180)]
    // turned half round and drawn from the other side is the same picture
    if (Math.abs(flipped - before) < Math.abs(straight - before) - 1e-6) {
      transform.rotation = flipped
      transform.scaleX = -transform.scaleX
      transform.scaleY = -transform.scaleY
    } else transform.rotation = straight
    before = transform.rotation
    return compensateTransformForAnchor(transform, anchor.x, anchor.y)
  })
}

/** The layer as it is at the start, its tracks, and whether it did what no track holds. */
function recordLayer({ node: layer, base, samples }: Moving, span: Span) {
  let node = layer
  let lost = false
  const tracks: AnimTrack[] = []
  const end = Math.ceil(span.frames)
  const times = Array.from({ length: end }, (_, frame) => frameMs(frame))
  times.push(Math.round((span.frames * 1000) / RECORD_FPS))

  /** The rows up to the span's end, the last where the loop closes. */
  const cut = ({ rows, tolerance }: Series): Series => {
    if (end === 0) return { rows: rows.slice(0, 1), tolerance }
    const part = span.frames - (end - 1)
    const [before, last, next] = [rows[end - 2], rows[end - 1]!, rows[end]!]
    // a loop's jump back to its start is the loop itself: the motion before it goes on to the end
    const wraps = span.kind === 'loop' && jumpsAfter({ rows, tolerance }, end - 1)
    const closing = last.map((value, c) =>
      wraps ? value + (before ? value - before[c]! : 0) * part : value + (next[c]! - value) * part,
    )
    return { rows: [...rows.slice(0, end), closing], tolerance }
  }
  const track = (
    property: AnimatableProperty,
    keys: Array<Omit<AnimTrack['keyframes'][0], 'id'>>,
  ) => {
    if (keys.length === 0) return
    const keyframes = keys.map((key) => ({ id: crypto.randomUUID(), ...key }))
    tracks.push({ id: crypto.randomUUID(), nodeId: node.id, property, keyframes })
  }
  /** Keys one property and returns its value at the start. */
  const key = <Value extends KeyframeValue>(
    property: AnimatableProperty,
    whole: number[][],
    tolerance: number[],
    write: (row: number[]) => Value,
  ): Value => {
    const series = cut({ rows: whole, tolerance })
    const keys = fitKeys(series, times)
    track(
      property,
      keys.map(({ row, easing }) => ({
        time: times[row]!,
        value: write(series.rows[row]!),
        easing,
      })),
    )
    return write(series.rows[0]!)
  }
  const number = (property: AnimatableProperty, values: number[], tolerance: number) =>
    key(
      property,
      values.map((value) => [value]),
      [tolerance],
      ([value]) => round(value!),
    )
  const changes = (at: number) => !base || samples.some(({ n }) => n[at] !== base.n[at])

  const outlined = samples.some(({ d }) => d !== (base ?? samples[0]!).d)
  const shape = !['group', 'text', 'image', 'foreign'].includes(node.type)
  if (outlined && shape) {
    const rows = outlineRows(samples)
    const { d } = samples[0]!
    const commands = rows && parsePathData(d)!
    const write = (row: number[]) => {
      let at = 0
      const own = (count: number) =>
        row
          .slice(at, (at += count))
          .map(round)
          .join(' ')
      return commands!.map(({ command, values }) => command + own(values.length)).join(' ')
    }
    if (rows)
      key(
        'pathD',
        rows,
        rows[0]!.map(() => 0.25),
        write,
      )
    else if (samples.every((sample) => parsePathData(sample.d)))
      track(
        'pathD',
        // the end of a loop is its start again; any other ends on what was drawn last
        (span.kind === 'loop' ? times.slice(0, -1) : times).flatMap((time, k) =>
          k > 0 && samples[k]!.d === samples[k - 1]!.d
            ? []
            : [{ time, value: samples[k]!.d, easing: { kind: 'hold' as const } }],
        ),
      )
    else lost = true
    node = {
      ...baseFieldsOf(node),
      type: 'path',
      d: rows ? write(rows[0]!) : parsePathData(d) ? d : '',
    }
  } else if (outlined) lost = true

  const own = matrixForTransform(node.transform)
  // the element's matrix is the layer's, but for a kept layer, whose markup holds its own
  const rest = base ?? (node.type === 'foreign' ? samples[0]! : null)
  const back = rest && !(outlined && shape) ? invertMatrix(matrixOf(rest)) : null
  const inner = back && multiplyMatrices(back, own)
  const matrices = samples.map((sample) =>
    inner ? multiplyMatrices(matrixOf(sample), inner) : matrixOf(sample),
  )
  const still = (m: Matrix) =>
    (['a', 'b', 'c', 'd', 'e', 'f'] as const).every((at) => Math.abs(m[at] - own[at]) < 1e-3)
  if (!matrices.every(still)) {
    const { anchorX: x, anchorY: y } = node.transform
    const transforms = transformsOf(matrices, pivotOf(matrices) ?? { x, y })
    const skew = transforms[0]!.skewX ?? 0
    if (transforms.some(({ skewX = 0 }) => Math.abs(skewX - skew) > 0.5)) lost = true
    const transform = { ...transforms[0]! }
    for (const [i, property] of MOVES.entries())
      transform[property] = number(
        property,
        transforms.map((at) => at[property]),
        MOVE_TOLERANCE[i]!,
      )
    node = { ...node, transform }
  }

  /** Keys a paint that is a plain colour; its first colour, or null where it is as it was. */
  const color = (target: 'fill' | 'stroke'): string | null => {
    const at = AT[target]
    if (!COLOR_TOLERANCE.some((_, c) => changes(at + c))) return null
    const rows = samples.map(({ n }) => n.slice(at, at + 4))
    const kept = [...rows, ...(base ? [base.n.slice(at, at + 4)] : [])].filter(
      ([, , , alpha]) => alpha === NO_COLOR,
    ).length
    if (kept > 0 || node.type === 'foreign') {
      // an added layer's gradient that stays is in its markup
      if (base || kept < rows.length) lost = true
      return null
    }
    return key(`${target}Color`, rows, COLOR_TOLERANCE, ([r, g, b, a]) =>
      formatColor({ r: r!, g: g!, b: b!, a: a! }),
    )
  }
  // a group's paint is its layers', each sampled with what it inherits
  if (node.type !== 'group') {
    const fill = color('fill')
    if (fill !== null) {
      const { fill: _fill, 'fill-opacity': _opacity, ...attrs } = node.attrs ?? {}
      node = { ...node, attrs, fill: { kind: 'solid', color: fill } }
    }
    const paint = color('stroke')
    if (paint !== null || node.stroke) {
      const stroke = { ...(node.stroke ?? PLAIN_STROKE) }
      if (paint !== null) stroke.paint = { kind: 'solid', color: paint }
      const widths = samples.map(({ n }) => n[AT.strokeWidth]!)
      const offsets = samples.map(({ n }) => n[AT.dashOffset]!)
      if (paint !== null || changes(AT.strokeWidth))
        stroke.width = number('strokeWidth', widths, 0.05)
      if (paint !== null || changes(AT.dashOffset))
        stroke.dashOffset = number('dashOffset', offsets, 0.25)
      const { dash } = samples[0]!
      if (samples.some((sample) => sample.dash !== dash)) lost = true
      if (dash !== base?.dash)
        stroke.dash = dash
          .split(/[\s,]+/)
          .map(parseFloat)
          .filter(Number.isFinite)
      node = { ...node, stroke }
      if (paint !== null && node.attrs) node.attrs = withoutKeptStroke(node.attrs)
    }
  }
  if (changes(AT.opacity)) {
    const values = samples.map(({ n }) => n[AT.opacity]!)
    node = { ...node, opacity: number('opacity', values, 0.005), visible: true }
    // the track says when it is seen; a hidden group would hide it all the same
    if (node.type === 'foreign') node.markup = shownMarkup(node.markup)
    else if (node.type !== 'group' && (base?.n[AT.opacity] === 0 || node.attrs?.visibility))
      node.attrs = { ...node.attrs, visibility: 'visible' }
  }
  return { node, tracks, lost }
}

/** A kept layer's markup without the opacity and hiding that the group around it now has. */
const shownMarkup = (markup: string) =>
  markup.replace(/^<([\w:-]+)((?:\s+[\w:.-]+="[^"]*")*)/, (_, name: string, attributes: string) => {
    const kept = attributes
      .replace(/\s(?:opacity|visibility|display)="[^"]*"/g, '')
      .replace(/(\sstyle="|;)\s*(?:(?:opacity|visibility|display)\s*:[^;"]*;?\s*)+/g, '$1')
    return `<${name}${kept} visibility="visible"`
  })

const KEY_IN_MARKUP = new RegExp(` ${LAYER_KEY}="([^"]*)"`, 'g')

/** The drawing with the elements a script added, and every layer by its key. */
function withAdded(project: Project, added: Added[]) {
  const nodes: Record<NodeId, SceneNode> = { ...project.nodes }
  const layers = new Map<string, NodeId>(Object.keys(nodes).map((id) => [id, id]))
  let rootIds = [...project.rootIds]
  const { width, height } = project
  for (const { markup, parent, before } of added) {
    const read = importSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${markup}</svg>`,
    ).project
    const fresh = new Map(Object.keys(read.nodes).map((id) => [id, crypto.randomUUID()]))
    for (const [id, node] of Object.entries(read.nodes)) {
      const { [LAYER_KEY]: own, xmlns: _, ...attrs } = node.attrs ?? {}
      const copy = { ...node, id: fresh.get(id)!, attrs }
      if (copy.type === 'group') copy.children = copy.children.map((child) => fresh.get(child)!)
      let key: string | undefined = own
      if (copy.type === 'foreign') {
        key = new RegExp(KEY_IN_MARKUP).exec(copy.markup)?.[1]
        copy.markup = copy.markup.replace(KEY_IN_MARKUP, '')
      }
      nodes[copy.id] = copy
      if (key) layers.set(key, copy.id)
    }
    const roots = read.rootIds.map((id) => fresh.get(id)!)
    const place = (siblings: NodeId[]) => {
      const at = before === null ? -1 : siblings.indexOf(layers.get(before) ?? '')
      return at < 0
        ? [...siblings, ...roots]
        : [...siblings.slice(0, at), ...roots, ...siblings.slice(at)]
    }
    const group = parent === null ? null : nodes[layers.get(parent) ?? '']
    if (group?.type === 'group') nodes[group.id] = { ...group, children: place(group.children) }
    else rootIds = place(rootIds)
  }
  return { nodes, rootIds, layers }
}

export interface AppliedRecording {
  project: Project
  span: Span
  losses: Loss[]
}

/** `project` moving as its script moved it, without the script; null: the script did nothing. */
export function withRecording(project: Project, recording: Recording): AppliedRecording | null {
  if (recording.elements.length === 0) return null
  const { nodes, rootIds, layers } = withAdded(project, recording.added)
  const losses = new Set(recording.losses)
  const moving = recording.elements.flatMap(({ key, base, samples }): Moving[] => {
    const node = nodes[layers.get(key) ?? '']
    if (!node) return []
    let last = samples[0] as Sample
    const whole = samples.map((sample): Sample => {
      if (sample) last = { ...sample, d: sample.d ?? last.d }
      return last
    })
    // an empty outline has no shape to turn into the next: it is one that is not seen
    let d = whole.find((sample) => sample.d)?.d
    if (d && whole.some((sample) => !sample.d))
      return [
        {
          node,
          base,
          samples: whole.map((sample) =>
            sample.d ? ((d = sample.d), sample) : { ...unseen(sample), d: d! },
          ),
        },
      ]
    return [{ node, base, samples: whole }]
  })
  let room = MAX_VALUES
  const moments = moving.map((layer) => {
    const series = momentsOf(layer, room)
    room -= series.tolerance.length * series.rows.length
    return series
  })
  const span = spanOf(moments)
  const recorded: AnimTrack[] = []
  for (const layer of moving) {
    const { node, tracks, lost } = recordLayer(layer, span)
    nodes[node.id] = node
    recorded.push(...tracks)
    if (lost) losses.add('other')
  }
  // a layer's position, turn and scale are replaced together
  const moves: ReadonlySet<string> = new Set(MOVES)
  const part = ({ nodeId, property }: AnimTrack) =>
    `${nodeId}:${moves.has(property) ? 'move' : property}`
  const taken = new Set(recorded.map(part))
  const kept = project.tracks.filter((track) => track.boneId || !taken.has(part(track)))
  const { loop, preserved, ...rest } = project
  const own = kept.length > 0 || recorded.length === 0
  const duration = Math.round((span.frames * 1000) / RECORD_FPS)
  const head = preserved?.head.filter((entry) => !/^\s*<script[\s>/]/i.test(entry))
  return {
    project: {
      ...rest,
      nodes,
      rootIds,
      tracks: [...kept, ...recorded],
      duration: own ? Math.max(duration, project.duration) : duration,
      ...((own ? loop === false : span.kind === 'still') ? { loop: false } : {}),
      ...(preserved && head ? { preserved: { ...preserved, head } } : {}),
    },
    span,
    losses: [...losses],
  }
}
