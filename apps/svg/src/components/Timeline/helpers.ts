import type { AnimTrack, Keyframe, Project } from '../../model/types'

export interface TickSpacing {
  minorMs: number
  majorMs: number
}

const TICK_CANDIDATES_MS = [
  10, 20, 50, 100, 200, 500,
  1000, 2000, 5000, 10000, 20000, 30000,
  60000, 120000, 300000, 600000,
]

export function getTimelineTickSpacing(pixelsPerSecond: number): TickSpacing {
  const safePixelsPerSecond = Math.max(1, pixelsPerSecond)
  const idealMajorMs = (72 / safePixelsPerSecond) * 1000
  const majorMs = TICK_CANDIDATES_MS.find((candidate) => candidate >= idealMajorMs)
    ?? TICK_CANDIDATES_MS.at(-1)!
  const fifth = majorMs / 5
  const minorMs = (fifth / 1000) * safePixelsPerSecond >= 10 ? fifth : majorMs / 2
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

export function formatTimecode(timeMs: number, fps: number): string {
  const safeFps = Math.max(1, Math.round(fps))
  const totalFrames = Math.max(0, Math.floor((timeMs / 1000) * safeFps + 1e-7))
  const seconds = Math.floor(totalFrames / safeFps)
  const frames = totalFrames % safeFps
  return `${seconds}.${String(frames).padStart(2, '0')}`
}

export function findKeyframe(project: Project, id: string): { track: AnimTrack; keyframe: Keyframe } | null {
  for (const track of project.tracks) {
    const keyframe = track.keyframes.find((candidate) => candidate.id === id)
    if (keyframe) return { track, keyframe }
  }
  return null
}
