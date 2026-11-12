// SPDX-License-Identifier: Apache-2.0
// The timeline's edits (docs/spec/video.md, 3), each an undoable change of the editor's
// document; a drag wraps its changes in `editor.beginGesture()` / `endGesture()` so the
// whole drag is one undo step. Loaded with the timeline only.
import { editor, findElement } from '../store/editorStore.svelte'
import type { ArtboardDocument, AudioClip, CaptionCue, CaptionStyle, ElementTime } from '../types'
import { addClip, refusal, removeClip, updateClip } from './clips'
import { clampSceneLength, clampTime, sceneLength } from './model'
import { retime, type StepRef } from './retime'
import {
  addCue,
  clearCaptions,
  removeCue,
  replaceCues,
  setCaptionStyle,
  setCue,
  type CueInput,
  type CueRefusal,
} from './captions'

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

/** the document's clips as `next` holds them (none: no `audio`) */
function setAudio(d: ArtboardDocument, next: Pick<ArtboardDocument, 'audio'>): void {
  if (next.audio) d.audio = next.audio
  else delete d.audio
}

/**
 * add a clip to the document's audio lanes, fitted to the limits (clips.ts `addClip`);
 * false when the video is full (64 clips) or the clip starts at the 30-minute end
 */
export function addAudioClip(clip: AudioClip): boolean {
  if (refusal(editor.doc, clip.start)) return false
  editor.mapDocument((d) => setAudio(d, addClip(d, clip)))
  return true
}

/** the fields a clip's handles and popover change */
export type ClipPatch = Partial<
  Pick<AudioClip, 'start' | 'duration' | 'offset' | 'volume' | 'fadeIn' | 'fadeOut' | 'loop'>
>

/**
 * change a clip, fitted to the limits (clips.ts `updateClip`: whole ms, at least 100 ms,
 * never past 30 minutes, fades within the clip); a field set to undefined is removed
 */
export function setAudioClip(id: string, patch: ClipPatch): void {
  editor.mapDocument((d) => setAudio(d, updateClip(d, id, patch)))
}

/** remove a clip */
export function removeAudioClip(id: string): void {
  editor.mapDocument((d) => setAudio(d, removeClip(d, id)))
}

// ── captions (docs/spec/video.md, 10): each change one undo step, through captions.ts

/** the document's captions as `next` holds them (none: no `captions`) */
function setCaptions(d: ArtboardDocument, next: Pick<ArtboardDocument, 'captions'>): void {
  if (next.captions) d.captions = next.captions
  else delete d.captions
}

/** a cue at `at` (ms on the video's clock), two seconds or up to the next; its id, or why not */
export function addCaption(at: number, text = ''): { id: string } | { refusal: CueRefusal } {
  const made = addCue(editor.doc, at, text)
  if ('refusal' in made) return made
  editor.mapDocument((d) => setCaptions(d, made.doc))
  return { id: made.id }
}

/** move, trim or edit a cue (it stops at its neighbours) */
export function setCaption(
  id: string,
  patch: Partial<Pick<CaptionCue, 'start' | 'end' | 'text'>>,
): void {
  editor.mapDocument((d) => setCaptions(d, setCue(d, id, patch)))
}

/** remove a cue */
export function removeCaption(id: string): void {
  editor.mapDocument((d) => setCaptions(d, removeCue(d, id)))
}

/** replace every cue (an imported subtitle file) */
export function replaceCaptions(cues: CueInput[]): void {
  editor.mapDocument((d) => setCaptions(d, replaceCues(d, cues)))
}

/** change the caption style; a field set to undefined goes back to its default */
export function setCaptionsStyle(patch: Partial<CaptionStyle>): void {
  editor.mapDocument((d) => setCaptions(d, setCaptionStyle(d, patch)))
}

/** remove every cue and the style */
export function removeAllCaptions(): void {
  editor.mapDocument((d) => setCaptions(d, clearCaptions(d)))
}
