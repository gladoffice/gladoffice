// SPDX-License-Identifier: Apache-2.0
/**
 * Whether the editor makes sound now, for the shell's tab (docs/spec/shell.md, Tabs ›
 * Playing): a video or audio clip playing unmuted, or a transition or effect sound.
 * One editor is mounted at a time, so one watcher at a time. The clips are what the tab's
 * playback control pauses, plays on, stops and seeks (shell.md, Playback control on the
 * tab); an effect sound alone is reported plainly, as nothing the tab can control.
 */
import type { EditorContext, PlaybackCommand } from '@gladoffice/platform'
import { playbackReporter } from '@gladoffice/platform/playback'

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

export interface SoundWatch {
  /** stop watching: a tab that heard the editor hears it stop */
  stop(): void
  /** the tab's command for the heard clips */
  playback(command: PlaybackCommand): void
}

/** Report, on each change, whether a clip under `root` or an effect sound is heard. */
export function watchSound(root: HTMLElement, report: EditorContext['onPlaying']): SoundWatch {
  // clips that started under `root`: removed from the page, they pause outside it
  const clips = new Set<HTMLMediaElement>()
  // clips the tab paused: its Play goes on with them
  const held = new Set<HTMLMediaElement>()
  // the latest clip that started: the one the tab's position and seek follow
  let latest: HTMLMediaElement | null = null
  const timed = (media: HTMLMediaElement | null) =>
    media && (clips.has(media) || held.has(media)) && Number.isFinite(media.duration) ? media : null
  const sound = playbackReporter(report, () => {
    const playing = effects > 0 || [...clips].some(heard)
    const controls = [...clips].some(heard) || held.size > 0
    const clip = timed(latest)
    return {
      playing,
      controls,
      paused: held.size > 0,
      ...(clip ? { position: clip.currentTime, length: clip.duration, seekable: true } : {}),
    }
  })
  const check = () => {
    for (const media of clips)
      if (media.paused || media.ended) {
        clips.delete(media)
        for (const type of EVENTS) media.removeEventListener(type, check)
      }
    // a paused clip whose slide or page went away cannot play on
    for (const media of held) if (!media.isConnected) held.delete(media)
    sound.update()
  }
  const started = (event: Event) => {
    const media = event.target
    if (!(media instanceof HTMLMediaElement) || clips.has(media)) return check()
    held.delete(media)
    latest = media
    clips.add(media)
    for (const type of EVENTS) media.addEventListener(type, check)
    check()
  }
  // media events do not bubble; the capture phase still passes the root
  root.addEventListener('play', started, true)
  root.addEventListener('playing', started, true)
  changed = check
  return {
    stop() {
      root.removeEventListener('play', started, true)
      root.removeEventListener('playing', started, true)
      for (const media of clips) for (const type of EVENTS) media.removeEventListener(type, check)
      clips.clear()
      held.clear()
      if (changed === check) changed = null
      sound.dispose()
    },
    playback(command) {
      if (command.action === 'pause') {
        for (const media of [...clips])
          if (heard(media)) {
            held.add(media)
            media.pause()
          }
      } else if (command.action === 'play') {
        const resume = [...held]
        held.clear()
        // a clip the browser will not play on stays paused, and the tab hears that
        for (const media of resume) void media.play().catch(check)
      } else if (command.action === 'stop') {
        const all = [...clips, ...held]
        held.clear()
        for (const media of all) {
          media.pause()
          media.currentTime = 0
        }
      } else if (command.action === 'seek') {
        const clip = timed(latest)
        if (clip) clip.currentTime = Math.max(0, Math.min(command.position, clip.duration))
      }
      check()
    },
  }
}

const EVENTS = ['pause', 'ended', 'emptied', 'volumechange'] as const
