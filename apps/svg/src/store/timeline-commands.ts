// SPDX-License-Identifier: Apache-2.0
import type {
  AnimatableProperty,
  AnimTrack,
  Easing,
  KeyframeValue,
  NodeId,
  Project,
} from '../model/types'
import type { Command } from './commands'

export interface KeyframeClipboardItem {
  nodeId: NodeId
  property: AnimatableProperty
  time: number
  value: KeyframeValue
  easing: Easing
}

export interface PasteKeyframesResult extends Command {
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
  const trackKey = (nodeId: NodeId, property: AnimatableProperty) => `${nodeId}\u0000${property}`
  for (const record of records)
    trackIds.set(trackKey(record.nodeId, record.property), crypto.randomUUID())

  return {
    label: records.length === 1 ? 'Paste keyframe' : 'Paste keyframes',
    pastedIds: records.map((record) => record.id),
    apply(project) {
      if (records.length === 0) return project
      let changed = false
      let tracks = project.tracks

      for (const record of records) {
        if (!project.nodes[record.nodeId]) continue
        const index = tracks.findIndex(
          (track) => track.nodeId === record.nodeId && track.property === record.property,
        )
        if (index < 0) {
          const track: AnimTrack = {
            id: trackIds.get(trackKey(record.nodeId, record.property))!,
            nodeId: record.nodeId,
            property: record.property,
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
