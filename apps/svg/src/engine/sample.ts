// SPDX-License-Identifier: Apache-2.0
import type { AnimatableProperty, AnimTrack, KeyframeValue, NodeId, Project } from '../model/types'
import { evalEasing } from './easing'
import { interpolateValue } from './interpolate'

export type Overrides = Partial<Record<AnimatableProperty, KeyframeValue>>

export function sampleTrack(track: AnimTrack, timeMs: number): KeyframeValue {
  const first = track.keyframes[0]
  if (!first) return ''
  if (track.keyframes.length === 1 || timeMs <= first.time) return first.value
  const last = track.keyframes.at(-1)!
  if (timeMs >= last.time) return last.value

  for (let index = 0; index < track.keyframes.length - 1; index += 1) {
    const left = track.keyframes[index]
    const right = track.keyframes[index + 1]
    if (timeMs > right.time) continue
    if (timeMs === right.time) return right.value
    const duration = right.time - left.time
    if (duration <= 0) return right.value
    const progress = (timeMs - left.time) / duration
    return interpolateValue(
      track.property,
      left.value,
      right.value,
      evalEasing(left.easing, progress),
    )
  }

  return last.value
}

export function sampleProject(project: Project, timeMs: number): Map<NodeId, Overrides> {
  const result = new Map<NodeId, Overrides>()
  for (const track of project.tracks) {
    // Bone tracks are sampled by `bones/pose.ts`.
    if (track.keyframes.length === 0 || track.boneId !== undefined) continue
    const overrides = result.get(track.nodeId) ?? {}
    overrides[track.property] = sampleTrack(track, timeMs)
    result.set(track.nodeId, overrides)
  }
  return result
}
