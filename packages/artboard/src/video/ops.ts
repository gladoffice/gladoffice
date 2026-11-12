// SPDX-License-Identifier: Apache-2.0
// The timeline's edits (docs/spec/video.md, 3), each an undoable change of the editor's
// document; a drag wraps its changes in `editor.beginGesture()` / `endGesture()` so the
// whole drag is one undo step. Loaded with the timeline only.
import { editor, findElement } from '../store/editorStore.svelte'
import type { AudioClip, ElementTime } from '../types'
import { MAX_CLIPS, clampSceneLength, clampTime, sceneLength } from './model'
import { retime, type StepRef } from './retime'

/** a scene's length, ms (500 ms to 10 minutes) */
export function setSceneLength(index: number, ms: number): void {
  editor.mapDocument((d) => {
    const page = d.pages[index]
    if (page) page.advanceAfter = clampSceneLength(ms)
  })
}

/** move a scene to another place in the video (the editor's own page move) */
export function moveScene(from: number, to: number): void {
  editor.movePage(from, to)
}

/**
 * Element times on the selected scene, fitted to it (`clampTime`): a time that covers the
 * whole scene is removed. Several elements move together in one change.
 */
export function setElementTimes(times: { id: string; time: ElementTime | undefined }[]): void {
  const index = editor.pageIndex
  editor.mapDocument((d) => {
    const page = d.pages[index]
    if (!page) return
    const scene = sceneLength(page)
    for (const { id, time } of times) {
      const el = findElement(page, id)
      if (!el) continue
      const fitted = clampTime(time, scene)
      if (fitted) el.time = fitted
      else delete el.time
    }
  })
}

/** a new start (ms on the scene's clock) or duration for one automatic step (retime.ts) */
export function retimeStep(ref: StepRef, change: { start?: number; duration?: number }): void {
  const index = editor.pageIndex
  editor.mapDocument((d) => {
    const page = d.pages[index]
    if (page) retime(page, ref, change)
  })
}

/** add a clip to the document's audio lanes (at most 64); false when it is full */
export function addAudioClip(clip: AudioClip): boolean {
  if ((editor.doc.audio?.length ?? 0) >= MAX_CLIPS) return false
  editor.mapDocument((d) => {
    d.audio = [...(d.audio ?? []), clip]
  })
  return true
}

/** the fields a clip's handles and popover change */
export type ClipPatch = Partial<
  Pick<AudioClip, 'start' | 'duration' | 'offset' | 'volume' | 'fadeIn' | 'fadeOut' | 'loop'>
>

/** change a clip: times stay whole ms and in range; a field set to undefined is removed */
export function setAudioClip(id: string, patch: ClipPatch): void {
  editor.mapDocument((d) => {
    const clip = d.audio?.find((c) => c.id === id)
    if (!clip) return
    const whole = (v: number, min = 0) => Math.max(min, Math.round(v))
    for (const [key, value] of Object.entries(patch) as [keyof ClipPatch, unknown][]) {
      if (value === undefined) {
        if (key !== 'start' && key !== 'duration') delete clip[key]
        continue
      }
      if (key === 'loop') clip.loop = !!value
      else if (key === 'volume') clip.volume = Math.min(1, Math.max(0, Number(value)))
      else if (key === 'duration') clip.duration = whole(Number(value), 1)
      else clip[key] = whole(Number(value))
    }
    if (clip.loop === false) delete clip.loop
    if (clip.volume === 1) delete clip.volume
    for (const key of ['offset', 'fadeIn', 'fadeOut'] as const)
      if (clip[key] === 0) delete clip[key]
    // fades fit in the clip
    for (const key of ['fadeIn', 'fadeOut'] as const)
      if (clip[key] !== undefined) clip[key] = Math.min(clip[key]!, clip.duration)
  })
}

/** remove a clip */
export function removeAudioClip(id: string): void {
  editor.mapDocument((d) => {
    if (!d.audio) return
    d.audio = d.audio.filter((c) => c.id !== id)
    if (!d.audio.length) delete d.audio
  })
}
