// SPDX-License-Identifier: Apache-2.0
/**
 * Playing a document's animation (docs/spec/scene3d.md, Phase 2: animation, Playing): one
 * `AnimationMixer` on the document root plays the scene clip and the models' playing
 * clips together. `seek(time)` poses the scene exactly for that time, the same every time
 * (rendering frames uses it); `update(dt)` advances while playing. Nothing here waits for
 * the browser: the caller drives `update` (`animationFrames` does it with
 * requestAnimationFrame).
 */
import {
  AnimationClip,
  AnimationMixer,
  PropertyBinding,
  Quaternion,
  Vector3,
  type AnimationAction,
  type Object3D,
} from 'three'
import type { SpinData } from '../recipe/build'
import type { SceneDoc } from '../doc/doc'
import { dataOf } from '../doc/nodes'
import type { ClipEntry } from './model'
import { playTracks, refreshAfterPose } from './tracks'
import type { AnimProperty } from './types'

interface Playing {
  action: AnimationAction
  /** the clip's own time at the timeline's time */
  local(time: number): number
}

/** the clip time of a model clip at timeline time `time`: speed, trim and loop */
function clipTime(entry: ClipEntry, time: number): number {
  const length = entry.end - entry.start
  if (length <= 0) return entry.start
  const t = Math.max(0, time) * entry.speed
  return entry.start + (entry.loop ? t % length : Math.min(t, length))
}

const AXES = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) }

/**
 * A spinning recipe group's angle at timeline time `t` (docs/spec/scene3d.md, Spinning
 * groups): its rpm rounded to whole turns per loop of `duration` (at least one when it
 * turns), so the loop has no jump; 0 at time 0.
 */
export function spinAngle(rpm: number, duration: number, t: number): number {
  if (!rpm || !(duration > 0)) return 0
  const turns = Math.round((rpm * duration) / 60) || Math.sign(rpm)
  return (2 * Math.PI * turns * t) / duration
}

export class Player {
  private mixer: AnimationMixer
  private playing: Playing[] = []
  private refresh: [Object3D, AnimProperty][] = []
  /** the spinning recipe groups, posed from the time (no keys) */
  private spinning: Object3D[] = []
  private dirty = true
  private t = 0
  private running = false
  private readonly listeners = new Set<(time: number) => void>()
  private readonly stop: () => void
  /** at the end of the timeline: start again (true) or stop */
  loop = true

  constructor(private readonly doc: SceneDoc) {
    this.mixer = new AnimationMixer(doc.root)
    // any change may add keys or replace what a track drives (a material, a camera)
    this.stop = doc.onChange(() => (this.dirty = true))
  }

  /** the playhead, seconds */
  get time() {
    return this.t
  }
  /** the scene clip's length, seconds */
  get duration() {
    return this.doc.animation.scene.duration
  }
  get isPlaying() {
    return this.running
  }

  play() {
    if (this.t >= this.duration) this.t = 0
    this.running = true
  }

  pause() {
    this.running = false
  }

  /** poses the scene at `time` (clamped to the timeline) */
  seek(time: number) {
    const t = Number.isFinite(time) ? Math.min(Math.max(time, 0), this.duration) : 0
    this.t = t
    if (this.dirty) this.build()
    for (const p of this.playing) p.action.time = p.local(t)
    this.mixer.update(0)
    for (const [o, property] of this.refresh) refreshAfterPose(o, property)
    const duration = this.doc.animation.scene.duration
    for (const o of this.spinning) {
      const { axis, rpm, rest } = o.userData.gdSpin as SpinData
      o.quaternion
        .fromArray(rest)
        .multiply(new Quaternion().setFromAxisAngle(AXES[axis], spinAngle(rpm, duration, t)))
    }
    for (const listener of this.listeners) listener(t)
  }

  /** advances `dt` seconds while playing; at the end it loops or stops */
  update(dt: number) {
    if (!this.running) return
    let t = this.t + Math.max(0, dt)
    const d = this.duration
    if (t >= d) {
      if (this.loop) t = d > 0 ? t % d : 0
      else {
        t = d
        this.running = false
      }
    }
    this.seek(t)
  }

  /** called with the time after every pose; returns the unsubscribe */
  onTick(listener: (time: number) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** stops listening to the document; the scene keeps its present pose */
  dispose() {
    this.running = false
    this.stop()
    this.listeners.clear()
    this.playing = []
  }

  /** a fresh mixer on what the document has now */
  private build() {
    this.dirty = false
    // the old mixer is dropped, not stopped: stopping would put back the pose it found
    this.mixer = new AnimationMixer(this.doc.root)
    this.playing = []
    this.refresh = []
    this.spinning = []
    const anim = this.doc.animation
    const nodes = new Map<string, Object3D>()
    const uuids = new Set<string>()
    this.doc.root.traverse((o) => {
      uuids.add(o.uuid)
      if (o.userData.gdSpin) this.spinning.push(o)
      const id = dataOf(o)?.id
      if (id) nodes.set(id, o)
    })
    const tracks = anim.tracks.flatMap((track) => {
      const o = nodes.get(track.id)
      if (!o || !track.keys.length) return []
      if (track.property === 'fov' || track.property === 'opacity')
        this.refresh.push([o, track.property])
      return playTracks(track, o)
    })
    const duration = anim.scene.duration
    if (tracks.length)
      this.add(new AnimationClip(anim.scene.name, duration, tracks), (t) => Math.min(t, duration))
    for (const entry of anim.clips) {
      if (!entry.playing || (entry.model !== null && !nodes.has(entry.model))) continue
      const own = entry.clip.tracks.filter((t) =>
        uuids.has(PropertyBinding.parseTrackName(t.name).nodeName as string),
      )
      if (own.length)
        this.add(new AnimationClip(entry.clip.name, entry.clip.duration, own), (t) =>
          clipTime(entry, t),
        )
    }
  }

  private add(clip: AnimationClip, local: (time: number) => number) {
    const action = this.mixer.clipAction(clip)
    action.play()
    this.playing.push({ action, local })
  }
}

/**
 * Drives `player` from the browser's animation frames; returns the stop. The player only
 * moves while playing.
 */
export function animationFrames(player: Player): () => void {
  let last: number | null = null
  let id = requestAnimationFrame(function frame(now) {
    if (last !== null) player.update((now - last) / 1000)
    last = now
    id = requestAnimationFrame(frame)
  })
  return () => cancelAnimationFrame(id)
}
