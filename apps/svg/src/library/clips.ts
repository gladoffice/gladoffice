// SPDX-License-Identifier: Apache-2.0
// A pixel `frames` asset's clips (docs/spec/svg-asset-library.md, 15 Hosts): a clip written
// as hold opacity keyframes on the frame groups, each slot's frame at 1 and the others at 0,
// at the asset's fps, repeated to the document's end. Pure: project in, project out.
import type { Keyframe, Project } from '../model/types'
import { isTrackOf, newTrack } from '../store/track-commands'

/** The frame groups by frame name: the groups whose `data-gladoffice-skin` names a frame. */
function frameGroups(project: Project): Map<string, string[]> {
  const groups = new Map<string, string[]>()
  for (const node of Object.values(project.nodes)) {
    const frame = node.type === 'group' ? node.attrs?.['data-gladoffice-skin'] : undefined
    if (frame) groups.set(frame, [...(groups.get(frame) ?? []), node.id])
  }
  return groups
}

/** The asset's clips in its own order, when it is a `frames` asset with frame groups. */
export function clipsFor(project: Project): string[] {
  const clips = project.asset?.frames?.clips
  return clips && frameGroups(project).size ? Object.keys(clips) : []
}

/**
 * Writes the clip `clipId` at `atMs`: the clip repeated to the document's end, at least once
 * (the document grows to fit), as a standard rig's looping motion is. Every frame group gets hold opacity keys, 1 in its own slots
 * and 0 in the others; keys of those tracks inside the span are replaced. `newId` names new
 * tracks and keys.
 */
export function applyClip(
  project: Project,
  clipId: string,
  atMs: number,
  newId: () => string,
): Project {
  const frames = project.asset?.frames
  const slots = frames?.clips[clipId]
  const groups = frameGroups(project)
  if (!frames || !slots?.length || !groups.size) return project
  const start = Math.max(0, atMs)
  const slotMs = 1000 / frames.fps
  const cycle = slots.length * slotMs
  const end = Math.max(start + cycle, project.duration)
  const count = Math.ceil((end - start) / slotMs - 1e-9)
  const round = (ms: number) => Math.round(ms * 1000) / 1000
  let tracks = project.tracks
  for (const [frame, ids] of groups) {
    const keys: Omit<Keyframe, 'id'>[] = []
    for (let slot = 0; slot < count; slot += 1) {
      const value = slots[slot % slots.length] === frame ? 1 : 0
      if (keys.at(-1)?.value !== value)
        keys.push({ time: round(start + slot * slotMs), value, easing: { kind: 'hold' } })
    }
    for (const nodeId of ids) {
      const index = tracks.findIndex((track) => isTrackOf(track, nodeId, 'opacity'))
      const old =
        index >= 0 ? tracks[index].keyframes.filter((k) => k.time < start || k.time > end) : []
      const track = {
        ...(index >= 0 ? tracks[index] : newTrack(newId(), nodeId, 'opacity')),
        keyframes: [...old, ...keys.map((k) => ({ ...k, id: newId() }))].sort(
          (a, b) => a.time - b.time,
        ),
      }
      tracks = index >= 0 ? tracks.map((t, j) => (j === index ? track : t)) : [...tracks, track]
    }
  }
  return { ...project, tracks, duration: Math.max(project.duration, round(end)) }
}
