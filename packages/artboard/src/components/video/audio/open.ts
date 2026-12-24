// SPDX-License-Identifier: Apache-2.0
// The `+` on a video's audio lane (docs/spec/video.md, 3. Audio rows). The timeline loads
// this module on the first press (`await import('./audio/open')`); the menu, the music
// picker and the recorder load with it, never in another kind's first open.
import { mount, unmount } from 'svelte'
import type { AudioClip } from '../../../types'
import type { AudioLane } from '../../../video/clips'
import AddClipMenu from './AddClipMenu.svelte'

interface AddClipOptions {
  /** the playhead, ms on the video's clock: where the new clip starts */
  at: number
  /** adds the clip to the document as one undo step (`addClip` of video/clips.ts) */
  add: (clip: AudioClip) => void
  /** the lane's `+` button: the popover opens next to it and focus returns to it */
  anchor?: HTMLElement
  /** Voice: the recording started at `at` (after the count-in); play the video muted from there */
  onRecordStart?: (at: number) => void
  /** Voice: the recording stopped (or was abandoned) */
  onRecordStop?: () => void
  /** a recording the video cannot take, offered as a file (the host's save) */
  onRefused?: (take: Blob, name: string) => Promise<boolean>
  /** a recording runs, in words, until the function given back (the host's) */
  onBusy?: (message: string) => () => void
  /** Sound effects: open the sound effects library to insert (the host's; absent without it) */
  onLibrary?: () => void
  /** the menu closed */
  onClose?: () => void
}

let current: (() => void) | null = null

/**
 * Opens what the `+` on `lane` offers: Music the background music picker adding a clip,
 * Sound effects the built-in sounds and an upload, Voice a recording and an upload. One
 * at a time: opening another closes the first. Returns a function that closes it.
 */
export function openAddClip(lane: AudioLane, options: AddClipOptions): () => void {
  current?.()
  // inside the editor, so the menu takes the kind's accent and the editor's focus rings
  const target =
    options.anchor?.closest<HTMLElement>('.artboard-root') ??
    document.querySelector<HTMLElement>('.artboard-root') ??
    document.body
  let open = true
  const close = () => {
    if (!open) return
    open = false
    if (current === close) current = null
    void unmount(app)
    options.onClose?.()
  }
  const app = mount(AddClipMenu, {
    target,
    props: {
      lane,
      at: options.at,
      add: options.add,
      anchor: options.anchor,
      onRecordStart: options.onRecordStart,
      onRecordStop: options.onRecordStop,
      onRefused: options.onRefused,
      onBusy: options.onBusy,
      onlibrary: options.onLibrary,
      onclose: close,
    },
  })
  current = close
  return close
}
