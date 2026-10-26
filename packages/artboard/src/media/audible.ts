// SPDX-License-Identifier: Apache-2.0
/**
 * Whether the editor makes sound now, for the shell's tab (docs/spec/shell.md, Tabs ›
 * Playing): a video or audio clip playing unmuted, or a transition or effect sound.
 * One editor is mounted at a time, so one watcher at a time.
 */

let effects = 0
let changed: (() => void) | null = null

/** An effect sound started: call the returned function once it has ended. */
export function effectSounding(): () => void {
  effects += 1
  changed?.()
  let ended = false
  return () => {
    if (ended) return
    ended = true
    effects -= 1
    changed?.()
  }
}

const heard = (media: HTMLMediaElement) =>
  !media.paused && !media.ended && !media.muted && media.volume > 0

/** Report, on each change, whether a clip under `root` or an effect sound is heard. */
export function watchSound(root: HTMLElement, report: (playing: boolean) => void): () => void {
  // clips that started under `root`: removed from the page, they pause outside it
  const clips = new Set<HTMLMediaElement>()
  let last = false
  const check = () => {
    for (const media of clips)
      if (media.paused || media.ended) {
        clips.delete(media)
        for (const type of EVENTS) media.removeEventListener(type, check)
      }
    const playing = effects > 0 || [...clips].some(heard)
    if (playing !== last) report((last = playing))
  }
  const started = (event: Event) => {
    const media = event.target
    if (!(media instanceof HTMLMediaElement) || clips.has(media)) return check()
    clips.add(media)
    for (const type of EVENTS) media.addEventListener(type, check)
    check()
  }
  // media events do not bubble; the capture phase still passes the root
  root.addEventListener('play', started, true)
  root.addEventListener('playing', started, true)
  changed = check
  return () => {
    root.removeEventListener('play', started, true)
    root.removeEventListener('playing', started, true)
    for (const media of clips) for (const type of EVENTS) media.removeEventListener(type, check)
    clips.clear()
    if (changed === check) changed = null
    if (last) report((last = false))
  }
}

const EVENTS = ['pause', 'ended', 'emptied', 'volumechange'] as const
