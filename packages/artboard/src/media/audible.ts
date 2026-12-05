// SPDX-License-Identifier: Apache-2.0
/**
 * Whether the editor makes sound now, for the shell's tab (docs/spec/shell.md, Tabs ›
 * Playing): a video or audio clip playing unmuted, the video timeline playing, or a
 * transition or effect sound. One editor is mounted at a time, so one watcher at a time.
 * What the tab's playback control pauses, plays on, stops and seeks (shell.md, Playback
 * control on the tab): the video timeline while it plays or is paused, which drives the
 * clips under it; else the heard clips. An effect sound alone is reported plainly, as
 * nothing the tab can control.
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

/** A transport that plays the document itself (the video timeline), seconds. */
export interface SoundTransport {
  /** null while it neither plays nor is paused part-way */
  state(): { playing: boolean; paused: boolean; position: number; length: number } | null
  control(command: PlaybackCommand): void
}

let transport: SoundTransport | null = null

/** The video timeline's transport, while its module is loaded (components/video/state). */
export function setSoundTransport(next: SoundTransport | null): void {
  transport = next
  changed?.()
}

/** The transport's state changed: the watcher reads it again. */
export function soundChanged(): void {
  changed?.()
}

const heard = (media: HTMLMediaElement) =>
  !media.paused && !media.ended && !media.muted && media.volume > 0

export interface SoundWatch {
  /** stop watching: a tab that heard the editor hears it stop */
  stop(): void
  /** the tab's command for the timeline or the heard clips */
  playback(command: PlaybackCommand): void
}

/** Report, on each change, whether a clip under `root` or an effect sound is heard. */
export function watchSound(root: HTMLElement, report: EditorContext['onPlaying']): SoundWatch {
  // clips that started under `root`: removed from the page, they pause outside it
  const clips = new Set<HTMLMediaElement>()
  // clips the tab paused: its Play goes on with them
  const held = new Set<HTMLMediaElement>()
  // when each clip became heard (it started, or was unmuted or turned up): the tab follows
  // the latest; a clip the tab paused keeps its place
  const order = new Map<HTMLMediaElement, number>()
  const loudness = new WeakMap<HTMLMediaElement, number>()
  let count = 0
  /** the clip the tab follows: the latest one heard or paused by the tab; never a muted one */
  const target = (): HTMLMediaElement | null => {
    let best: HTMLMediaElement | null = null
    for (const media of [...[...clips].filter(heard), ...held])
      if (!best || (order.get(media) ?? 0) > (order.get(best) ?? 0)) best = media
    return best
  }
  const own = () => {
    const state = transport?.state()
    return state && (state.playing || state.paused) ? state : null
  }
  const sound = playbackReporter(report, () => {
    const timeline = own()
    if (timeline)
      return {
        ...timeline,
        playing: timeline.playing || effects > 0,
        controls: true,
        seekable: true,
      }
    const playing = effects > 0 || [...clips].some(heard)
    const controls = [...clips].some(heard) || held.size > 0
    const clip = target()
    const timed = clip && Number.isFinite(clip.duration) ? clip : null
    return {
      playing,
      controls,
      paused: held.size > 0,
      ...(timed ? { position: timed.currentTime, length: timed.duration, seekable: true } : {}),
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
    for (const media of clips)
      if (!heard(media)) order.delete(media)
      else if (!order.has(media) || media.volume > (loudness.get(media) ?? 0))
        order.set(media, ++count)
    // a clip turned up counts as newly heard; one turned down keeps its place
    for (const media of clips) loudness.set(media, media.volume)
    for (const media of order.keys()) if (!clips.has(media) && !held.has(media)) order.delete(media)
    sound.update()
  }
  const started = (event: Event) => {
    const media = event.target
    if (!(media instanceof HTMLMediaElement) || clips.has(media)) return check()
    held.delete(media)
    // it plays on, or again: it counts as newly heard
    order.delete(media)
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
      order.clear()
      if (changed === check) changed = null
      sound.dispose()
    },
    playback(command) {
      // the timeline drives its clips: they follow it, never the other way round
      if (own()) {
        transport!.control(command)
        return check()
      }
      if (command.action === 'pause') {
        for (const media of [...clips])
          if (heard(media)) {
            held.add(media)
            media.pause()
          }
      } else if (command.action === 'play') {
        // held until each plays on (its `play` event): the tab stays paused meanwhile, and a
        // play the browser refuses can be tried again; a clip no longer on the page never plays
        for (const media of [...held])
          if (!media.isConnected) held.delete(media)
          else void media.play().catch(check)
      } else if (command.action === 'stop') {
        const audible = [...[...clips].filter(heard), ...held]
        held.clear()
        for (const media of audible) {
          media.pause()
          media.currentTime = 0
        }
      } else if (command.action === 'seek') {
        const clip = target()
        if (clip && Number.isFinite(clip.duration))
          clip.currentTime = Math.max(0, Math.min(command.position, clip.duration))
      }
      check()
    },
  }
}

const EVENTS = ['pause', 'ended', 'emptied', 'volumechange'] as const
