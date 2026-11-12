// SPDX-License-Identifier: Apache-2.0
import type {
  AnimatableProperty,
  AnimTrack,
  BoneId,
  Easing,
  Keyframe,
  KeyframeValue,
  NodeId,
  Project,
} from '../model/types'
import type { Command } from './commands'

function sameEasing(a: Easing, b: Easing): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'preset' && b.kind === 'preset') return a.name === b.name
  if (a.kind === 'bezier' && b.kind === 'bezier') {
    return a.p1.x === b.p1.x && a.p1.y === b.p1.y && a.p2.x === b.p2.x && a.p2.y === b.p2.y
  }
  return true
}

/** What a track animates: a node, or a bone (`{ boneId }`). */
export type TrackTarget = NodeId | { boneId: BoneId }

export function isTrackOf(track: AnimTrack, target: TrackTarget, property: AnimatableProperty) {
  if (track.property !== property) return false
  return typeof target === 'string'
    ? track.boneId === undefined && track.nodeId === target
    : track.boneId === target.boneId
}

/** A new, empty track for `target`. */
export function newTrack(id: string, target: TrackTarget, property: AnimatableProperty): AnimTrack {
  return typeof target === 'string'
    ? { id, nodeId: target, property, keyframes: [] }
    : { id, nodeId: '', boneId: target.boneId, property, keyframes: [] }
}

function withTracks(project: Project, tracks: AnimTrack[]): Project {
  return tracks === project.tracks ? project : { ...project, tracks }
}

export function SetKeyframeCommand(
  target: TrackTarget,
  property: AnimatableProperty,
  time: number,
  value: KeyframeValue,
): Command {
  const trackId = crypto.randomUUID()
  const keyframeId = crypto.randomUUID()
  const keyframeTime = time
  return {
    label: 'Set keyframe',
    apply(project) {
      const trackIndex = project.tracks.findIndex((track) => isTrackOf(track, target, property))
      if (trackIndex < 0) {
        const track: AnimTrack = {
          ...newTrack(trackId, target, property),
          keyframes: [
            {
              id: keyframeId,
              time: keyframeTime,
              value,
              easing: { kind: 'linear' },
            },
          ],
        }
        return { ...project, tracks: [...project.tracks, track] }
      }

      const track = project.tracks[trackIndex]
      const existingIndex = track.keyframes.findIndex((keyframe) => keyframe.time === keyframeTime)
      let keyframes: Keyframe[]
      if (existingIndex >= 0) {
        const existing = track.keyframes[existingIndex]
        if (existing.value === value) return project
        keyframes = track.keyframes.map((keyframe, index) =>
          index === existingIndex ? { ...keyframe, value } : keyframe,
        )
      } else {
        const keyframe: Keyframe = {
          id: keyframeId,
          time: keyframeTime,
          value,
          easing: { kind: 'linear' },
        }
        keyframes = [...track.keyframes, keyframe].sort((a, b) => a.time - b.time)
      }
      const tracks = project.tracks.map((candidate, index) =>
        index === trackIndex ? { ...candidate, keyframes } : candidate,
      )
      return withTracks(project, tracks)
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

export function RemoveKeyframesCommand(keyframeIds: string[]): Command {
  const ids = new Set(keyframeIds)
  return {
    label: keyframeIds.length === 1 ? 'Remove keyframe' : 'Remove keyframes',
    apply(project) {
      if (ids.size === 0) return project
      let changed = false
      const tracks = project.tracks.flatMap((track) => {
        const keyframes = track.keyframes.filter((keyframe) => !ids.has(keyframe.id))
        if (keyframes.length === track.keyframes.length) return [track]
        changed = true
        return keyframes.length > 0 ? [{ ...track, keyframes }] : []
      })
      return changed ? withTracks(project, tracks) : project
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

export function MoveKeyframesCommand(ids: string[], deltaTime: number): Command {
  const selected = new Set(ids)
  const safeDelta = Number.isFinite(deltaTime) ? deltaTime : 0
  return {
    label: ids.length === 1 ? 'Move keyframe' : 'Move keyframes',
    apply(project) {
      if (selected.size === 0 || safeDelta === 0) return project
      let changed = false
      const tracks = project.tracks.map((track) => {
        const moving = track.keyframes.filter((keyframe) => selected.has(keyframe.id))
        if (moving.length === 0) return track
        const byTime = new Map<number, Keyframe>()
        for (const keyframe of track.keyframes) {
          if (!selected.has(keyframe.id)) byTime.set(keyframe.time, keyframe)
        }
        for (const keyframe of moving) {
          const time = Math.max(0, keyframe.time + safeDelta)
          byTime.set(time, { ...keyframe, time })
        }
        const keyframes = [...byTime.values()].sort((a, b) => a.time - b.time)
        changed = true
        return { ...track, keyframes }
      })
      return changed ? withTracks(project, tracks) : project
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

export function SetKeyframeEasingCommand(ids: string[], easing: Easing): Command {
  const selected = new Set(ids)
  return {
    label: 'Set keyframe easing',
    apply(project) {
      if (selected.size === 0) return project
      let changed = false
      const tracks = project.tracks.map((track) => {
        let trackChanged = false
        const keyframes = track.keyframes.map((keyframe) => {
          if (!selected.has(keyframe.id) || sameEasing(keyframe.easing, easing)) return keyframe
          changed = true
          trackChanged = true
          return { ...keyframe, easing }
        })
        return trackChanged ? { ...track, keyframes } : track
      })
      return changed ? withTracks(project, tracks) : project
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}
