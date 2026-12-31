// SPDX-License-Identifier: Apache-2.0
// Bending paths as path keys, so an export needs no runtime (docs/spec/svg-bones.md, Mesh
// skinning).
import { sampledProjectAt } from '../engine/apply'
import { type EditablePath, serializeEditablePath } from '../engine/path-edit'
import type { AnimTrack, Keyframe, NodeId, Project, SceneNode } from '../model/types'
import { frameTime, lastFrame, PART_ERROR } from './bake'
import { drawnMatrix, poseAt } from './pose'
import { bendingIds, bentPath, boneWorlds, jumps, sameShape } from './skin'

interface Sample {
  time: number
  path: EditablePath
  values: Float64Array
}

function sampleOf(time: number, path: EditablePath): Sample {
  const values: number[] = []
  for (const subpath of path.subpaths)
    for (const { point, handleIn, handleOut } of subpath.anchors)
      for (const at of [point, handleIn ?? point, handleOut ?? point]) values.push(at.x, at.y)
  return { time, path, values: Float64Array.from(values) }
}

/**
 * Keeps the frames whose points a line between kept ones does not give within the tolerance.
 * It holds two frames and the slopes still allowed, never the whole run (`thinSamples` does
 * the same for a bone's three values).
 */
class PathKeys {
  readonly keys: Keyframe[] = []
  #kept: Sample | null = null
  #last: Sample | null = null
  #low = new Float64Array()
  #high = new Float64Array()

  constructor(readonly thin: boolean) {}

  #keep(sample: Sample): void {
    if (this.#kept === sample) return
    this.keys.push({
      id: `bend-${this.keys.length}`,
      time: sample.time,
      value: serializeEditablePath(sample.path),
      easing: { kind: 'linear' },
    })
    this.#kept = sample
    this.#low = new Float64Array(sample.values.length).fill(-Infinity)
    this.#high = new Float64Array(sample.values.length).fill(Infinity)
  }

  /** `jump`: the outline changes at once, so the frame before is held until this one. */
  add(sample: Sample, tolerance: number, jump: boolean): void {
    if (jump && this.#last) {
      this.#keep(this.#last)
      this.keys.at(-1)!.easing = { kind: 'hold' }
    }
    if (!this.#kept || !this.thin || jump) this.#keep(sample)
    else if (this.#last && this.#last !== this.#kept) {
      const kept = this.#kept
      const span = sample.time - kept.time
      let fits = true
      this.#last.values.forEach((value, i) => {
        const run = this.#last!.time - kept.time
        const off = value - kept.values[i]!
        this.#low[i] = Math.max(this.#low[i]!, (off - tolerance) / run)
        this.#high[i] = Math.min(this.#high[i]!, (off + tolerance) / run)
        const slope = (sample.values[i]! - kept.values[i]!) / span
        fits &&= this.#low[i]! <= slope && slope <= this.#high[i]!
      })
      if (!fits) this.#keep(this.#last)
    }
    this.#last = sample
  }

  end(): Keyframe[] {
    if (this.#last) this.#keep(this.#last)
    return this.keys
  }
}

/** `project` with every bending path a plain one: its points keyed as its bones move them. */
export function withBakedBends(project: Project): Project {
  const ids = bendingIds(project)
  if (ids.length === 0) return project
  const { fps, duration } = project
  const last = project.tracks.length > 0 ? lastFrame(fps, duration) : 0
  const pathTrack = (id: NodeId) => (track: AnimTrack) =>
    track.boneId === undefined && track.nodeId === id && track.property === 'pathD'
  const baked = ids.map((id) => {
    const keys = project.tracks.filter(pathTrack(id)).flatMap((track) => track.keyframes)
    const values = keys.map((key) => String(key.value))
    return {
      id,
      moved: false,
      jumps: keys.slice(1).filter((key, index) => jumps(keys[index]!, key)),
      keys: new PathKeys(values.every((value) => sameShape(value, values[0]!))),
    }
  })
  let before = 0
  for (let frame = 0; frame <= last; frame += 1) {
    const time = frameTime(frame, last, fps, duration)
    const sampled = sampledProjectAt(project, time)
    const worlds = boneWorlds(project, poseAt(project, time))
    for (const item of baked) {
      const node = sampled.nodes[item.id]!
      if (node.type !== 'path') continue
      const bent = bentPath(project, item.id, sampled, worlds, node.d)
      if (!bent) continue
      item.moved ||= bent.moved
      const { a, b, c, d } = drawnMatrix(sampled, item.id, worlds)
      const scale = Math.hypot(a, b, c, d) || 1
      const jump = item.jumps.some((key) => before < key.time && key.time <= time)
      item.keys.add(sampleOf(time, bent.path), PART_ERROR / Math.SQRT2 / scale, jump)
    }
    before = time
  }
  const nodes = { ...project.nodes }
  let { tracks } = project
  for (const { id, moved, keys } of baked) {
    const {
      boneId: _bone,
      bendBoneIds: _bones,
      ...node
    } = nodes[id] as Extract<SceneNode, { type: 'path' }>
    const keyframes = moved ? keys.end() : []
    nodes[id] = keyframes.length ? { ...node, d: String(keyframes[0]!.value) } : node
    if (keyframes.length === 0) continue
    tracks = tracks.filter((track) => !pathTrack(id)(track))
    if (keyframes.some((key) => key.value !== keyframes[0]!.value))
      tracks = [...tracks, { id: `${id}-bend`, nodeId: id, property: 'pathD', keyframes }]
  }
  return { ...project, nodes, tracks }
}
