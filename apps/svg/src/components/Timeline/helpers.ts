// SPDX-License-Identifier: Apache-2.0
import type { AnimTrack, Keyframe, Project } from '../../model/types'
import type { KeyframeClipboardItem } from '../../store/timeline-commands'

interface TickSpacing {
  minorMs: number
  majorMs: number
}

const TICK_CANDIDATES_MS = [
  10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 30000, 60000, 120000, 300000, 600000,
]

export function getTimelineTickSpacing(pixelsPerSecond: number): TickSpacing {
  const safePixelsPerSecond = Math.max(1, pixelsPerSecond)
  const idealMajorMs = (180 / safePixelsPerSecond) * 1000
  const majorMs =
    TICK_CANDIDATES_MS.find((candidate) => candidate >= idealMajorMs) ?? TICK_CANDIDATES_MS.at(-1)!
  const quarter = majorMs / 4
  const minorMs = (quarter / 1000) * safePixelsPerSecond >= 10 ? quarter : majorMs / 2
  return { minorMs, majorMs }
}

export function snapKeyframeDelta(
  selectedTimes: number[],
  rawDelta: number,
  fps: number,
  otherTimes: number[],
  otherSnapThresholdMs: number,
): number {
  if (selectedTimes.length === 0 || !Number.isFinite(rawDelta)) return 0
  const frameDuration = 1000 / Math.max(1, fps)
  let result = rawDelta
  let bestDistance = Number.POSITIVE_INFINITY

  for (const originalTime of selectedTimes) {
    const targetTime = originalTime + rawDelta
    const frameTime = Math.round(targetTime / frameDuration) * frameDuration
    const frameCorrection = frameTime - targetTime
    if (Math.abs(frameCorrection) < bestDistance) {
      bestDistance = Math.abs(frameCorrection)
      result = rawDelta + frameCorrection
    }

    for (const otherTime of otherTimes) {
      const correction = otherTime - targetTime
      const distance = Math.abs(correction)
      if (distance <= otherSnapThresholdMs && distance < bestDistance) {
        bestDistance = distance
        result = rawDelta + correction
      }
    }
  }
  return result
}

/** A ruler label: minutes, then seconds with two digits and only the decimals needed (0:00.5). */
export function formatRulerTime(timeMs: number): string {
  const totalSeconds = Math.round(timeMs) / 1000
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = Number((totalSeconds - minutes * 60).toFixed(3))
  const [whole, fraction] = String(seconds).split('.')
  return `${minutes}:${whole!.padStart(2, '0')}${fraction ? `.${fraction}` : ''}`
}

/** The time of the frame nearest `timeMs`, within the animation (the ruler's seek). */
export function nearestFrame(timeMs: number, fps: number, duration: number): number {
  const frame = 1000 / Math.max(1, fps)
  return Math.min(duration, Math.max(0, Math.round(timeMs / frame) * frame))
}

export function formatTimecode(timeMs: number, fps: number): string {
  void fps
  const totalMilliseconds = Math.max(0, Math.floor(timeMs + 1e-7))
  const minutes = Math.floor(totalMilliseconds / 60000)
  const seconds = Math.floor(totalMilliseconds / 1000) % 60
  const milliseconds = totalMilliseconds % 1000
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`
}

export function findKeyframe(
  project: Project,
  id: string,
): { track: AnimTrack; keyframe: Keyframe } | null {
  for (const track of project.tracks) {
    const keyframe = track.keyframes.find((candidate) => candidate.id === id)
    if (keyframe) return { track, keyframe }
  }
  return null
}

/** Keys as Copy takes them, each with the layer or bone and the property it is of. */
export const copiedKeyframes = (project: Project, ids: string[]): KeyframeClipboardItem[] =>
  ids.flatMap((id) => {
    const match = findKeyframe(project, id)
    if (!match) return []
    const { nodeId, boneId, property } = match.track
    const { time, value, easing } = match.keyframe
    return [{ nodeId, ...(boneId !== undefined ? { boneId } : {}), property, time, value, easing }]
  })

/** A bend holds each key to the next, whatever its easing (docs/spec/svg-bones.md, Model). */
export const takesEasing = (track: AnimTrack): boolean => track.property !== 'ikBend'

export const easedKeyframes = (project: Project, ids: string[]): string[] =>
  ids.filter((id) => {
    const match = findKeyframe(project, id)
    return match && takesEasing(match.track)
  })

/** The timeline is never shorter (docs/spec/svg-editor.md, Editing and animation). */
export const TIMELINE_MIN_HEIGHT = 120
/** A dragged timeline leaves the editor at least this much for the rest. */
const TIMELINE_ROOM_LEFT = 240

/**
 * The timeline dock's height: as tall as its rows (`natural`), at most a third of the
 * editor; a height the user dragged to wins, up to the editor's height less 240 px.
 * Never below 120 px.
 */
export function timelineHeight(
  natural: number,
  editorHeight: number,
  userHeight: number | null,
): number {
  const max = userHeight === null ? editorHeight / 3 : editorHeight - TIMELINE_ROOM_LEFT
  const wanted = userHeight ?? natural
  return Math.round(Math.max(TIMELINE_MIN_HEIGHT, Math.min(wanted, max)))
}
