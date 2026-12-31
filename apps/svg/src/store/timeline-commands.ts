// SPDX-License-Identifier: Apache-2.0
import type {
  AnimatableProperty,
  AnimTrack,
  BoneId,
  Easing,
  KeyframeValue,
  NodeId,
  Project,
} from '../model/types'
import { IK_PROPERTIES, ikKeyBoneId } from '../bones/pose'
import type { Command } from './commands'
import { isTrackOf, newTrack } from './track-commands'
import type { TrackTarget } from './track-commands'

export interface KeyframeClipboardItem {
  /** '' for a key of a bone track */
  nodeId: NodeId
  /** set for a key of a bone track */
  boneId?: BoneId
  property: AnimatableProperty
  time: number
  value: KeyframeValue
  easing: Easing
}

interface PasteKeyframesResult extends Command {
  pastedIds: string[]
}

export function calculatePasteTimes(times: number[], playheadTime: number): number[] {
  if (times.length === 0) return []
  const firstTime = Math.min(...times)
  const safePlayhead = Number.isFinite(playheadTime) ? Math.max(0, playheadTime) : 0
  return times.map((time) => safePlayhead + time - firstTime)
}

export function PasteKeyframesCommand(
  items: KeyframeClipboardItem[],
  playheadTime: number,
): PasteKeyframesResult {
  const times = calculatePasteTimes(
    items.map((item) => item.time),
    playheadTime,
  )
  const records = items.map((item, index) => ({
    ...item,
    time: times[index],
    id: crypto.randomUUID(),
  }))
  const trackIds = new Map<string, string>()
  const targetOf = (item: KeyframeClipboardItem): TrackTarget =>
    item.boneId === undefined ? item.nodeId : { boneId: item.boneId }
  const trackKey = (item: KeyframeClipboardItem) =>
    `${item.boneId === undefined ? 'n' : 'b'}${item.boneId ?? item.nodeId}\u0000${item.property}`
  for (const record of records) trackIds.set(trackKey(record), crypto.randomUUID())

  return {
    label: records.length === 1 ? 'Paste keyframe' : 'Paste keyframes',
    pastedIds: records.map((record) => record.id),
    apply(project) {
      if (records.length === 0) return project
      let changed = false
      let tracks = project.tracks

      for (const record of records) {
        const target = targetOf(record)
        const exists =
          typeof target === 'string'
            ? project.nodes[target]
            : IK_PROPERTIES.has(record.property)
              ? project.ik?.some((constraint) => ikKeyBoneId(constraint) === target.boneId)
              : project.bones?.[target.boneId]
        if (!exists) continue
        const index = tracks.findIndex((track) => isTrackOf(track, target, record.property))
        if (index < 0) {
          const track: AnimTrack = {
            ...newTrack(trackIds.get(trackKey(record))!, target, record.property),
            keyframes: [
              {
                id: record.id,
                time: record.time,
                value: record.value,
                easing: record.easing,
              },
            ],
          }
          tracks = [...tracks, track]
          changed = true
          continue
        }

        const track = tracks[index]
        const keyframes = [
          ...track.keyframes.filter((keyframe) => keyframe.time !== record.time),
          {
            id: record.id,
            time: record.time,
            value: record.value,
            easing: record.easing,
          },
        ].sort((a, b) => a.time - b.time)
        tracks = tracks.map((candidate, trackIndex) =>
          trackIndex === index ? { ...track, keyframes } : candidate,
        )
        changed = true
      }
      return changed ? { ...project, tracks } : project
    },
    invert(preApplyProject: Project) {
      return preApplyProject
    },
  }
}
