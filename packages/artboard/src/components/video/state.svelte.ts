// SPDX-License-Identifier: Apache-2.0
// The timeline's view state (docs/spec/video.md, 3): the playhead on the video's clock,
// playing, the preview stage, zoom, snapping, the beat grid, the panel's fold, the selected
// clips. None of it is saved in the document; the fold, the zoom, snapping and the beat
// grid's toggle are kept in this browser.
import { beatGrid, beatTargets } from '../../video/beats'
import type { PaneSize } from '../panels/paneSize'
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import { setSoundTransport, soundChanged } from '../../media/audible'
import { ui } from '../uiState.svelte'

/** ms between the playhead's steps while the tab is behind */
const BEHIND_STEP = 100

/** the panel's height, transport bar included (Splitter keeps it per document kind); by
 *  default it shows a scene's one element row, the Captions row and the three audio lanes */
export const TIMELINE: PaneSize = {
  name: 'timeline-height',
  min: 120,
  max: 640,
  default: 304,
  step: 16,
}

/** px a second of the video takes: the zoom's range and default (half a pixel a second
 *  shows a 30-minute video in 900 px) */
const ZOOM_MIN = 0.5
const ZOOM_MAX = 640
const ZOOM_DEFAULT = 80

const FOLD_KEY = 'gladoffice.video.timelineCollapsed'
const ZOOM_KEY = 'gladoffice.video.timelineZoom'
const BEATS_KEY = 'gladoffice.video.timelineBeats'
const SNAP_KEY = 'gladoffice.video.timelineSnap'

const clampZoom = (z: number) =>
  Number.isFinite(z) ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) : ZOOM_DEFAULT

/** the least the canvas keeps above the timeline, px: a frame still worth editing */
export const VIDEO_CANVAS_MIN = 240

/** the most the timeline panel (now `panel` px high) may grow above a canvas `canvas` px
 *  high; no limit before both are measured */
export const timelineRoom = (canvas: number, panel: number): number =>
  canvas && panel ? canvas + panel - VIDEO_CANVAS_MIN : Infinity

/** a ruler tick's label: tenths with steps under a second, seconds under a minute, `m:ss`
 *  from a minute on */
export function rulerLabel(ms: number, major: number): string {
  if (ms >= 60_000) {
    const s = Math.round(ms / 1000)
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  }
  return major < 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 1000)}s`
}

/** `m:ss.d`, the transport bar's clock */
export function clock(ms: number): string {
  const tenths = Math.max(0, Math.round(ms / 100))
  const m = Math.floor(tenths / 600)
  const s = Math.floor((tenths % 600) / 10)
  return `${m}:${String(s).padStart(2, '0')}.${tenths % 10}`
}

class TimelineState {
  /** ms on the video's clock */
  playhead = $state(0)
  playing = $state(false)
  /** playing without sound (a Voice recording plays the video muted from its start) */
  muted = $state(false)
  /** the preview stage shows the frame at the playhead over the editing canvas */
  previewing = $state(false)
  /** Play full screen shows the preview stage over the whole window (docs/spec/video.md, 2) */
  fullscreen = $state(false)
  /** px a second */
  zoom = $state(clampZoom(Number(readLocalPref(ZOOM_KEY) ?? ZOOM_DEFAULT)))
  /** snapping: on by default */
  snap = $state(readLocalPref(SNAP_KEY) !== '0')
  /** the Beat grid toggle (docs/spec/video.md, 3, Beat grid): on by default */
  beats = $state(readLocalPref(BEATS_KEY) !== '0')
  /** the video's beat grid, with the tempos looked up for it (the panel keeps it current) */
  grid = $state.raw<ReturnType<typeof beatGrid>>(null)
  /** ms on the video's clock the tracks reach (the panel keeps it current) */
  reach = $state(0)
  collapsed = $state(readLocalPref(FOLD_KEY) === '1')
  height = $state(TIMELINE.default)
  #clip = $state<string | null>(null)
  /** the audio clips selected (they move, delete and take a volume together) */
  picked = $state.raw<ReadonlySet<string>>(new Set())
  /** the audio clip whose popover shows, one of `picked`; setting it picks it alone */
  get clip(): string | null {
    return this.#clip
  }
  set clip(id: string | null) {
    this.pick(id ? [id] : [], id)
  }
  /** pick `ids`, the popover on `clip` (picked too) */
  pick(ids: Iterable<string>, clip: string | null) {
    const next = new Set(ids)
    if (clip) next.add(clip)
    this.picked = next
    this.#clip = clip
  }
  /** only the clips `have` (the document's) stay picked */
  keep(have: ReadonlySet<string>) {
    if (![...this.picked].some((id) => !have.has(id))) return
    const clip = this.#clip && have.has(this.#clip) ? this.#clip : null
    this.pick(
      [...this.picked].filter((id) => have.has(id)),
      clip,
    )
  }
  /** the video's length, ms, which playing stops at (the panel keeps it current) */
  length = $state(0)
  /**
   * the video has something to hear (`documentHasSound`; the panel keeps it current): a
   * text-only video plays without a speaker on the shell's tab
   */
  audible = $state(true)
  /** the time a drag sets (ms on the video's clock) and the pointer, while it goes (drag.ts) */
  dragTime = $state<{ ms: number; x: number; y: number } | null>(null)

  #cancel: (() => void) | null = null
  #origin = 0

  setZoom(z: number) {
    this.zoom = clampZoom(z)
    writeLocalPref(ZOOM_KEY, String(Math.round(this.zoom * 10) / 10))
  }
  toggleSnap() {
    this.snap = !this.snap
    writeLocalPref(SNAP_KEY, this.snap ? '1' : '0')
  }
  toggleBeats() {
    this.beats = !this.beats
    writeLocalPref(BEATS_KEY, this.beats ? '1' : '0')
  }
  /**
   * The beats every timeline drag snaps to beside its other targets, ms on the clock of a
   * scene starting at `sceneStart` (0: the video's clock): none unless snapping and the
   * beat grid are on and the video has a tempo.
   */
  beatSnaps(sceneStart = 0): number[] {
    if (!this.snap || !this.beats || !this.grid) return []
    return beatTargets(this.grid, -sceneStart, this.reach - sceneStart, sceneStart)
  }
  toggleCollapsed() {
    this.collapsed = !this.collapsed
    writeLocalPref(FOLD_KEY, this.collapsed ? '1' : '0')
  }
  /** move the playhead and show that frame */
  seek(ms: number) {
    if (this.playing) this.pause()
    this.playhead = Math.min(this.length, Math.max(0, Math.round(ms)))
    this.previewing = true
  }
  play(opts: { muted?: boolean } = {}) {
    if (this.playing) return
    this.muted = !!opts.muted
    if (this.playhead >= this.length) this.playhead = 0
    this.previewing = true
    this.playing = true
    this.#origin = performance.now() - this.playhead
    const tick = () => {
      const at = performance.now() - this.#origin
      if (at >= this.length) {
        this.playhead = this.length
        this.pause()
        return
      }
      this.playhead = at
      this.#next(tick, this.length - at)
    }
    this.#next(tick, this.length)
  }
  /**
   * Every frame in front. Behind, the playhead still moves, as the scene clips and effect
   * sounds follow it, but ten times a second (docs/spec/shell.md, Background tabs rest).
   */
  #next(tick: () => void, left: number) {
    if (ui.front) {
      const id = requestAnimationFrame(tick)
      this.#cancel = () => cancelAnimationFrame(id)
    } else {
      const id = setTimeout(tick, Math.min(BEHIND_STEP, left))
      this.#cancel = () => clearTimeout(id)
    }
  }
  pause() {
    this.#cancel?.()
    this.#cancel = null
    this.playing = false
    this.muted = false
  }
  /** back to the editing canvas */
  stopPreview() {
    this.pause()
    this.previewing = false
  }
  /** a new video in the editor (a template replaced it): the playhead back at its start */
  rewind() {
    this.stopPreview()
    this.playhead = 0
  }
}

export const timeline = new TimelineState()

// The timeline is the shell tab's transport while it plays or is paused part-way
// (docs/spec/shell.md, Playback control on the tab): the tab's commands drive it, and the
// clips under it follow. It counts as paused once it played with sound, until the preview ends.
let played = false
const atEnd = $derived(timeline.playhead >= timeline.length)
setSoundTransport({
  state() {
    if (!timeline.previewing) return null
    const sounding = timeline.playing && !timeline.muted && timeline.audible
    return {
      playing: sounding,
      // played to its end, it is over, not paused
      paused: !timeline.playing && played && timeline.playhead < timeline.length,
      position: timeline.playhead / 1000,
      length: timeline.length / 1000,
    }
  },
  control(command) {
    if (command.action === 'pause') timeline.pause()
    else if (command.action === 'play') timeline.play()
    else if (command.action === 'stop') timeline.rewind()
    else if (command.action === 'seek') {
      const playing = timeline.playing
      timeline.seek(command.position * 1000)
      // a seek to the end stops there: Play would start the video again from 0
      if (playing && timeline.playhead < timeline.length) timeline.play()
    }
  },
})
$effect.root(() => {
  $effect(() => {
    if (!timeline.previewing) played = false
    else if (timeline.playing && !timeline.muted && timeline.audible) played = true
    void [timeline.playing, timeline.previewing, timeline.muted, timeline.length, timeline.audible]
    void atEnd
    soundChanged()
  })
})
