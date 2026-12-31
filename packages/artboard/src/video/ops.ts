// SPDX-License-Identifier: Apache-2.0
// The timeline's edits (docs/spec/video.md, 3), each an undoable change of the editor's
// document; a drag wraps its changes in `editor.beginGesture()` / `endGesture()` so the
// whole drag is one undo step. Loaded with the timeline only.
import { editor, findElement } from '../store/editorStore.svelte'
import type {
  ArtboardDocument,
  AudioClip,
  CanvasElement,
  CaptionCue,
  CaptionStyle,
  ElementTime,
  MediaClip,
  MediaElement,
  Page,
} from '../types'
import { uid } from '../utils/id'
import { splitClip, trimStart, withClip } from './media-clip'
import { addClip, refusal, removeClip, updateClip } from './clips'
import { clampSceneLength, clampTime, sceneLength } from './model'
import { withLength } from '../animation/slide-timeline'
import { retime, type StepRef } from './retime'
import {
  addKeyframeAt,
  moveKeyframe,
  removeKeyframe,
  setKeyframe,
  type KeyframePatch,
  type KeyframeRef,
} from './keyframe-lane'
import {
  addCue,
  cueSlot,
  clearCaptions,
  removeCue,
  replaceCues,
  setCaptionStyle,
  setCue,
  type CueInput,
  type CueRefusal,
} from './captions'

/** a scene's length, ms (500 ms to 10 minutes), its elements' times fitted to it */
export function setSceneLength(index: number, ms: number, from?: Page): void {
  // the element times are fitted from `from` (the scene when a drag of its edge began), so
  // a drag that shortens the scene and lengthens it again gives them back
  const before = from ?? editor.doc.pages[index]
  if (!before) return
  const times = new Map<string, ElementTime | undefined>()
  const collect = (els: CanvasElement[]) =>
    els.forEach((el) => {
      times.set(el.id, el.time)
      if (el.type === 'group') collect(el.children)
    })
  collect(before.elements)
  editor.mapDocument((d) => {
    const page = d.pages[index]
    if (!page) return
    const scene = clampSceneLength(ms)
    if (page.timeline) page.timeline = withLength(page.timeline, scene)
    else page.advanceAfter = scene
    // each element's time fitted to the new length, in the same step (an element past the
    // end would never show)
    const fit = (els: CanvasElement[]) =>
      els.forEach((el) => {
        const time = times.has(el.id) ? clampTime(times.get(el.id), scene) : el.time
        if (!time) delete el.time
        else if (time.start !== el.time?.start || time.end !== el.time?.end) el.time = time
        if (el.type === 'group') fit(el.children)
      })
    fit(page.elements)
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

/**
 * The keyframe lane's edits (docs/spec/video.md, 3, Keyframe lane; keyframe-lane.ts) on the
 * current scene, each one undo step (a drag: inside `beginGesture`/`endGesture`).
 */
function mapScene(fn: (page: Page) => Page): void {
  const index = editor.pageIndex
  const page = editor.doc.pages[index]
  if (!page) return
  const next = fn(page)
  if (next !== page) editor.mapDocument((d) => void (d.pages[index] = next))
}

/** a keyframe at `t` (ms on the scene's clock) on the element `id`; the keyframe added */
export function addKeyframe(id: string, t: number): KeyframeRef | null {
  let ref: KeyframeRef | null = null
  mapScene((page) => {
    const added = addKeyframeAt(page, id, t)
    if (added.ref.index >= 0) ref = added.ref
    return added.page
  })
  return ref
}

/**
 * the keyframe `ref` of `from` (the scene when the drag began; the current scene without
 * it) moved to `t`, so a drag that grows the step and comes back gives it back; where the
 * keyframe now is
 */
export function moveKeyframeTo(ref: KeyframeRef, t: number, from?: Page): KeyframeRef {
  let now = ref
  mapScene((page) => {
    const moved = moveKeyframe(from ?? page, ref, t)
    now = moved.ref
    return moved.page
  })
  return now
}

/** the keyframe `ref`'s values and easing changed (null: the property left out) */
export function editKeyframe(ref: KeyframeRef, patch: KeyframePatch): void {
  mapScene((page) => setKeyframe(page, ref, patch))
}

/** the keyframe `ref` removed (its step with it when it was the last) */
export function deleteKeyframe(ref: KeyframeRef): void {
  mapScene((page) => removeKeyframe(page, ref))
}

/** the document's clips as `next` holds them (none: no `audio`) */
function setAudio(d: ArtboardDocument, next: Pick<ArtboardDocument, 'audio'>): void {
  if (next.audio) d.audio = next.audio
  else delete d.audio
}

/**
 * add a clip to the document's audio lanes, fitted to the limits (clips.ts `addClip`);
 * false when the clip starts at the 30-minute end
 */
export function addAudioClip(clip: AudioClip): boolean {
  if (refusal(clip.start)) return false
  editor.mapDocument((d) => setAudio(d, addClip(d, clip)))
  return true
}

/** the fields a clip's handles and popover change */
type ClipPatch = Partial<
  Pick<
    AudioClip,
    'start' | 'duration' | 'offset' | 'volume' | 'fadeIn' | 'fadeOut' | 'loop' | 'duck' | 'rate'
  >
>

/**
 * change a clip, fitted to the limits (clips.ts `updateClip`: whole ms, at least 100 ms,
 * never past 30 minutes, fades within the clip); a field set to undefined is removed
 */
export function setAudioClip(id: string, patch: ClipPatch): void {
  editor.mapDocument((d) => setAudio(d, updateClip(d, id, patch)))
}

export function removeAudioClip(id: string): void {
  editor.mapDocument((d) => setAudio(d, removeClip(d, id)))
}

/** change several clips in one undo step (a multi-selection's move or volume) */
export function setAudioClips(patches: readonly (readonly [string, ClipPatch])[]): void {
  editor.mapDocument((d) =>
    setAudio(
      d,
      patches.reduce<ArtboardDocument>((doc, [id, patch]) => updateClip(doc, id, patch), d),
    ),
  )
}

/** remove several clips in one undo step */
export function removeAudioClips(ids: Iterable<string>): void {
  const drop = [...ids]
  editor.mapDocument((d) =>
    setAudio(
      d,
      drop.reduce<ArtboardDocument>((doc, id) => removeClip(doc, id), d),
    ),
  )
}

// ── captions (docs/spec/video.md, 10): each change one undo step, through captions.ts

/** the document's captions as `next` holds them (none: no `captions`) */
function setCaptions(d: ArtboardDocument, next: Pick<ArtboardDocument, 'captions'>): void {
  if (next.captions) d.captions = next.captions
  else delete d.captions
}

/** a cue at `at` (ms on the video's clock), two seconds or up to the next; where `at` is
 *  taken, in the next gap of at least 200 ms (cueSlot `onward`); its id, or why not */
export function addCaption(at: number, text = ''): { id: string } | { refusal: CueRefusal } {
  const slot = cueSlot(editor.doc, at, undefined, true)
  if (typeof slot === 'string') return { refusal: slot }
  const made = addCue(editor.doc, slot.start, text)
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
export function replaceCaptions(cues: CueInput[], within?: { start: number; end: number }): void {
  editor.mapDocument((d) => setCaptions(d, replaceCues(d, cues, within)))
}

/** change the caption style; a field set to undefined goes back to its default */
export function setCaptionsStyle(patch: Partial<CaptionStyle>): void {
  editor.mapDocument((d) => setCaptions(d, setCaptionStyle(d, patch)))
}

/** remove every cue and the style */
export function removeAllCaptions(): void {
  editor.mapDocument((d) => setCaptions(d, clearCaptions(d)))
}

// ── media elements as clips (docs/spec/video.md, 11): each change one undo step

/** a media element on the selected scene and the list that holds it */
function mediaIn(
  els: CanvasElement[],
  id: string,
): { el: MediaElement; list: CanvasElement[] } | null {
  for (const el of els) {
    if (el.id === id) return el.type === 'media' ? { el, list: els } : null
    if (el.type === 'group') {
      const found = mediaIn(el.children, id)
      if (found) return found
    }
  }
  return null
}

/** what the bar's menu and the toolbar change of a clip */
type MediaClipPatch = Partial<MediaClip> & { volume?: number; loop?: boolean }

/** change a clip's speed, mute, fades, volume or loop; a field set to undefined is removed */
export function setMediaClip(id: string, patch: MediaClipPatch): void {
  const index = editor.pageIndex
  editor.mapDocument((d) => {
    const found = d.pages[index] && mediaIn(d.pages[index].elements, id)
    if (!found) return
    const { volume, loop, ...clip } = patch
    const el = found.el
    if ('volume' in patch) {
      if (volume === undefined || volume >= 1) delete el.volume
      else el.volume = Math.max(0, volume)
    }
    if ('loop' in patch) {
      if (loop) el.loop = true
      else delete el.loop
    }
    const next = withClip(el.clip, clip)
    if (next) el.clip = next
    else delete el.clip
  })
}

/** drag a clip's left edge to `start` (scene ms): a trim moves the offset too, a slip not */
export function trimMedia(id: string, start: number, slip: boolean): void {
  const index = editor.pageIndex
  editor.mapDocument((d) => {
    const page = d.pages[index]
    const found = page && mediaIn(page.elements, id)
    if (found) trimStart(found.el, start, sceneLength(page), slip)
  })
}

/**
 * split a clip at `at` (ms on the scene's clock) into two elements, the second right after
 * the first in its list and selected; its id, or null when `at` is too near an edge
 */
export function splitMedia(id: string, at: number): string | null {
  const index = editor.pageIndex
  const page = editor.doc.pages[index]
  const was = page && mediaIn(page.elements, id)
  if (!was) return null
  // the document is immutable: try the split on a copy first
  if (!splitClip(JSON.parse(JSON.stringify(was.el)), at, sceneLength(page), 'probe')) return null
  const next = uid()
  editor.mapDocument((d) => {
    const p = d.pages[index]
    const found = p && mediaIn(p.elements, id)
    if (!found) return
    const second = splitClip(found.el, at, sceneLength(p), next)
    if (second) found.list.splice(found.list.indexOf(found.el) + 1, 0, second)
  })
  editor.select([next])
  return next
}
